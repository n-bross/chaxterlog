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

async function signIn(t: ReturnType<typeof setup>, username: string, role: "admin" | "user" = "user") {
  const now = Date.now();
  const user = await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { name: username, username, email: `${username}@chaxter.invalid`, emailVerified: false, role, banned: false, createdAt: now, updatedAt: now } },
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
    // Loose coin amounts alone are a valid sale, without Pfand.
    await staff.mutation(api.kasse.book, { id: crypto.randomUUID(), all: 0, water: 0, extra: 70 });
    const day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day).toMatchObject({ kasse: 70, pfand: 0, drinks: 0 });
    expect(day.bookings[0].extra).toBe(70);
    await expect(t.mutation(api.kasse.book, { id: crypto.randomUUID(), all: 1, water: 0 })).rejects.toThrow("Anmeldung erforderlich.");
    await expect(t.query(api.kasse.day, { day: dayKey() })).rejects.toThrow("Anmeldung erforderlich.");
  });

  test("Pfand aus den Einstellungen, Tagessummen und Kassenabschluss", async () => {
    const t = setup();
    const admin = await signIn(t, "kasse-admin", "admin");
    const staff = await signIn(t, "kasse-team");
    expect(await staff.query(api.kasse.settings, {})).toEqual({ pfand: 50, float: 5000 });
    await expect(staff.mutation(api.kasse.saveSettings, { pfand: 25, float: 4000 })).rejects.toThrow("Admin erforderlich.");
    await admin.mutation(api.kasse.saveSettings, { pfand: 25, float: 4000 });

    const first = crypto.randomUUID();
    await staff.mutation(api.kasse.book, { id: first, all: 2, water: 0 });
    await staff.mutation(api.kasse.book, { id: crypto.randomUUID(), all: 0, water: 2 });
    let day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.kasse).toBe(300);
    expect(day.pfand).toBe(100);

    // 40 € change money + 3 € booked; 42,50 € counted is 50 ct short.
    await staff.mutation(api.kasse.close, { counted: 4250 });
    day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.closing).toMatchObject({ counted: 4250, float: 4000, difference: -50, username: "kasse-team" });

    // Deleting a booking afterwards moves the difference with it.
    await staff.mutation(api.kasse.remove, { id: first });
    const rows = await staff.query(api.kasse.range, { from: dayKey(), to: dayKey() });
    expect(rows).toEqual([{ day: dayKey(), kasse: 100, pfand: 50, drinks: 2, bookings: 1, counted: 4250, float: 4000, difference: 150 }]);

    // The 1,50 € surplus goes into the Pfandkasse; then the count matches, and it can be taken back.
    await staff.mutation(api.kasse.balance, {});
    day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.closing).toMatchObject({ toPfand: 150, difference: 0 });
    expect(day.pfand).toBe(200);
    await staff.mutation(api.kasse.balance, { undo: true });
    day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.closing).toMatchObject({ toPfand: 0, difference: 150 });
    expect(day.pfand).toBe(50);
  });

  test("Neu zählen nach dem Ausgleich behält die Pfandkassen-Umbuchung", async () => {
    const t = setup();
    const staff = await signIn(t, "kasse-recount");
    // 50 € change money, 10 € booked; 70 € counted is 10 € too much.
    await staff.mutation(api.kasse.book, { id: crypto.randomUUID(), all: 0, water: 0, extra: 1000 });
    await staff.mutation(api.kasse.close, { counted: 7000 });
    await staff.mutation(api.kasse.balance, {});
    let day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.closing).toMatchObject({ toPfand: 1000, adjust: 1000, difference: 0 });
    expect(day.pfand).toBe(1000);

    // The 10 € are now in the Pfandkasse; the recount (60 €) matches and the transfer stays.
    await staff.mutation(api.kasse.close, { counted: 6000 });
    day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.closing).toMatchObject({ counted: 6000, toPfand: 1000, adjust: 0, difference: 0 });
    expect(day.pfand).toBe(1000);
    expect(await staff.query(api.kasse.range, { from: dayKey(), to: dayKey() })).toMatchObject([{ pfand: 1000, difference: 0 }]);
    // Balancing again moves nothing more.
    await staff.mutation(api.kasse.balance, {});
    day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.closing).toMatchObject({ toPfand: 1000, difference: 0 });

    // Taking it back puts the 10 € into the till again on top of the 60 € counted: 10 € too much again.
    await staff.mutation(api.kasse.balance, { undo: true });
    day = await staff.query(api.kasse.day, { day: dayKey() });
    expect(day.closing).toMatchObject({ toPfand: 0, difference: 1000 });
    expect(day.pfand).toBe(0);
  });
});
