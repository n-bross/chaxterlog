/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, components } from "./_generated/api";
import schema from "./schema";
import authSchema from "./betterAuth/schema";
import { dayKey } from "../lib/tracking";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./betterAuth/**"]);
const authModules = import.meta.glob("./betterAuth/**/*.ts");

function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, authModules);
  return t;
}

async function signIn(t: ReturnType<typeof setup>, username: string) {
  const now = Date.now();
  const user = await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: username, username, email: `${username}@chaxter.invalid`, emailVerified: false, role: "user", banned: false, createdAt: now, updatedAt: now } },
  });
  const session = await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "session", data: { userId: user._id, token: crypto.randomUUID(), expiresAt: now + 86_400_000, createdAt: now, updatedAt: now } },
  });
  return t.withIdentity({ subject: user._id, sessionId: session._id });
}

describe("Getränkekasse", () => {
  test("bucht mit getrenntem Pfand, ist idempotent und löscht weich", async () => {
    const t = setup();
    const staff = await signIn(t, "kasse-test");
    const id = crypto.randomUUID();
    await staff.mutation(api.kasse.book, { id, all: 2, water: 1, given: 500 });
    // A retried send with the same id books nothing new.
    await staff.mutation(api.kasse.book, { id, all: 2, water: 1, given: 500 });
    await staff.mutation(api.kasse.book, { id: crypto.randomUUID(), all: 0, water: 1 });

    let day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.bookings).toHaveLength(2);
    expect(day.kasse).toBe(250 + 50);
    expect(day.pfand).toBe(150 + 50);
    expect(day.drinks).toBe(4);
    expect(day.bookings.find((row) => row.id === id)).toMatchObject({ kasse: 250, pfand: 150, given: 500, username: "kasse-test" });

    await staff.mutation(api.kasse.remove, { id });
    day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.bookings).toHaveLength(1);
    expect(day.kasse).toBe(50);
    const stored = await t.run((ctx) => ctx.db.query("kasseBookings").withIndex("by_uuid", (q) => q.eq("id", id)).unique());
    expect(stored?.deletedBy).toBe("kasse-test");
  });

  test("weist leere Buchungen und Gäste ab", async () => {
    const t = setup();
    const staff = await signIn(t, "kasse-test-2");
    await expect(staff.mutation(api.kasse.book, { id: crypto.randomUUID(), all: 0, water: 0 })).rejects.toThrow("Ungültige Buchung.");
    await expect(t.mutation(api.kasse.book, { id: crypto.randomUUID(), all: 1, water: 0 })).rejects.toThrow("Anmeldung erforderlich.");
    await expect(t.query(api.kasse.day, { day: dayKey() })).rejects.toThrow("Anmeldung erforderlich.");
  });
});
