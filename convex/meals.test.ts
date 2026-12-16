/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { ConvexError } from "convex/values";
import { api, components } from "./_generated/api";
import schema from "./schema";
import authSchema from "./betterAuth/schema";
import { dayKey } from "../lib/tracking";
import { PUBLIC_SIGNUP_BURST_MAX, PUBLIC_SIGNUP_BURST_WINDOW_MS } from "../lib/meals";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./betterAuth/**"]);
const authModules = import.meta.glob("./betterAuth/**/*.ts");

function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, authModules);
  return t;
}
type T = ReturnType<typeof setup>;

async function signIn(t: T, username: string, role: "admin" | "user" = "user", banned = false) {
  const now = Date.now();
  const user = await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: "user",
      data: { name: username, username, email: `${username}@chaxter.invalid`, emailVerified: false, role, banned, createdAt: now, updatedAt: now },
    },
  });
  const session = await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: "session",
      data: { userId: user._id, token: crypto.randomUUID(), expiresAt: now + 86_400_000, createdAt: now, updatedAt: now },
    },
  });
  return { id: user._id as string, as: t.withIdentity({ subject: user._id, sessionId: session._id }) };
}

function offsetDay(days: number): string {
  const base = new Date(`${dayKey()}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

describe("Essensanmeldung: Zugriffsschutz", () => {
  test("Team-Funktionen verlangen Anmeldung und weisen gesperrte Benutzer ab", async () => {
    const t = setup();
    await expect(t.query(api.meals.listForStaff, {})).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.query(api.meals.listSignups, { mealId: "x" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.save, { date: offsetDay(1), title: "Pasta" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.setClosed, { id: "x", closed: true })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.addSignupForStaff, { mealId: "x", name: "Max" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.removeSignup, { mealId: "x", signupId: "s" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.clearSignups, { mealId: "x" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.remove, { id: "x" })).rejects.toThrow("Anmeldung erforderlich");

    const banned = await signIn(t, "gesperrt", "user", true);
    await expect(banned.as.query(api.meals.listForStaff, {})).rejects.toThrow("Anmeldung erforderlich");
  });
});

describe("Essensanmeldung: Öffentlicher Ablauf & Datenschutz", () => {
  test("Kinder sehen nur kommende Gerichte und Gesamtzahlen, keine fremden Namen", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    const today = offsetDay(0);
    const tomorrow = offsetDay(1);
    const yesterday = offsetDay(-1);

    await staff.as.mutation(api.meals.save, { date: yesterday, title: "Alte Suppe" });
    const { id: mealToday } = await staff.as.mutation(api.meals.save, {
      date: today,
      title: "Spaghetti Bolognese",
      description: "Auch vegetarisch",
    });
    const { id: mealTomorrow } = await staff.as.mutation(api.meals.save, {
      date: tomorrow,
      title: "Pfannkuchen",
    });

    // Public signup for two different kids on today's meal
    const first = await t.mutation(api.meals.signup, { mealId: mealToday, name: "  Lukas  " });
    expect(first.name).toBe("Lukas");
    const second = await t.mutation(api.meals.signup, { mealId: mealToday, name: "Mia" });
    expect(second.name).toBe("Mia");

    // Public list hides past meals, staff usernames, and children's names
    const pub = await t.query(api.meals.publicList, { fromDate: today });
    expect(pub).toEqual([
      { id: mealToday, date: today, title: "Spaghetti Bolognese", description: "Auch vegetarisch", closed: false, signupCount: 2 },
      { id: mealTomorrow, date: tomorrow, title: "Pfannkuchen", description: "", closed: false, signupCount: 0 },
    ]);
    expect("createdBy" in pub[0]).toBe(false);

    // Wrong cancel token cannot cancel someone else's signup
    expect(await t.mutation(api.meals.cancelSignup, { mealId: mealToday, cancelToken: "falscher-token" })).toEqual({ removed: false });

    // Correct cancel token removes only that child's signup
    expect(await t.mutation(api.meals.cancelSignup, { mealId: mealToday, cancelToken: first.cancelToken })).toEqual({ removed: true });
    const afterCancel = await t.query(api.meals.publicList, { fromDate: today });
    expect(afterCancel[0].signupCount).toBe(1);

    // Staff sees the remaining name
    const signups = await staff.as.query(api.meals.listSignups, { mealId: mealToday });
    expect(signups.map((s) => s.name)).toEqual(["Mia"]);
  });

  test("geschlossene oder vergangene Gerichte nehmen keine öffentlichen Anmeldungen an", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    const { id: pastMeal } = await staff.as.mutation(api.meals.save, { date: offsetDay(-2), title: "Gestern" });
    const { id: futureMeal } = await staff.as.mutation(api.meals.save, { date: offsetDay(2), title: "Pizza" });

    await expect(t.mutation(api.meals.signup, { mealId: pastMeal, name: "Ben" })).rejects.toThrow("vergangene Tage");
    const err = await t.mutation(api.meals.signup, { mealId: futureMeal, name: "   " }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConvexError);

    const entry = await t.mutation(api.meals.signup, { mealId: futureMeal, name: "Ben" });
    await staff.as.mutation(api.meals.setClosed, { id: futureMeal, closed: true });
    await expect(t.mutation(api.meals.signup, { mealId: futureMeal, name: "Clara" })).rejects.toThrow("geschlossen");
    await expect(t.mutation(api.meals.cancelSignup, { mealId: futureMeal, cancelToken: entry.cancelToken })).rejects.toThrow("geschlossen");
  });
});

describe("Essensanmeldung: Quittungen & Drosselung", () => {
  test("activeReceipts meldet nur noch aktive Anmeldungen (Entfernen, Leeren, Löschen, Vergangenheit)", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    const today = offsetDay(0);
    const { id: mealA } = await staff.as.mutation(api.meals.save, { date: offsetDay(1), title: "Pasta" });
    const { id: mealB } = await staff.as.mutation(api.meals.save, { date: offsetDay(2), title: "Suppe" });

    const a1 = await t.mutation(api.meals.signup, { mealId: mealA, name: "Lukas" });
    const a2 = await t.mutation(api.meals.signup, { mealId: mealA, name: "Mia" });
    const b1 = await t.mutation(api.meals.signup, { mealId: mealB, name: "Ben" });
    const receipts = [
      { mealId: mealA, cancelToken: a1.cancelToken },
      { mealId: mealA, cancelToken: a2.cancelToken },
      { mealId: mealB, cancelToken: b1.cancelToken },
      { mealId: mealA, cancelToken: "erfunden" },
    ];
    expect(await t.query(api.meals.activeReceipts, { fromDate: today, receipts })).toEqual([a1.signupId, a2.signupId, b1.signupId]);

    // Staff removes one child -> that receipt is no longer active
    await staff.as.mutation(api.meals.removeSignup, { mealId: mealA, signupId: a1.signupId });
    expect(await t.query(api.meals.activeReceipts, { fromDate: today, receipts })).toEqual([a2.signupId, b1.signupId]);

    // Staff clears the list
    await staff.as.mutation(api.meals.clearSignups, { mealId: mealA });
    expect(await t.query(api.meals.activeReceipts, { fromDate: today, receipts })).toEqual([b1.signupId]);

    // Meal in the past (relative to the client's day) -> receipt expires
    expect(await t.query(api.meals.activeReceipts, { fromDate: offsetDay(3), receipts })).toEqual([]);

    // Deleted meal
    await staff.as.mutation(api.meals.remove, { id: mealB });
    expect(await t.query(api.meals.activeReceipts, { fromDate: today, receipts })).toEqual([]);
  });

  test("öffentliche Anmeldungen werden pro Gericht gedrosselt, Team-Eintragungen nicht", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    const { id: mealId } = await staff.as.mutation(api.meals.save, { date: offsetDay(1), title: "Pizza" });
    const { id: otherMeal } = await staff.as.mutation(api.meals.save, { date: offsetDay(2), title: "Reis" });

    for (let i = 0; i < PUBLIC_SIGNUP_BURST_MAX; i++) {
      await t.mutation(api.meals.signup, { mealId, name: `Kind ${i}` });
    }
    await expect(t.mutation(api.meals.signup, { mealId, name: "Zu viel" })).rejects.toThrow("sehr viele");
    // Other meals and staff entries are unaffected
    await t.mutation(api.meals.signup, { mealId: otherMeal, name: "Lea" });
    await staff.as.mutation(api.meals.addSignupForStaff, { mealId, name: "Theke" });

    // After the window, public signups work again
    await t.run(async (ctx) => {
      for (const doc of await ctx.db.query("mealSignups").collect()) {
        await ctx.db.patch(doc._id, { createdAt: doc.createdAt - PUBLIC_SIGNUP_BURST_WINDOW_MS - 1 });
      }
    });
    await t.mutation(api.meals.signup, { mealId, name: "Später" });
  });
});

describe("Essensanmeldung: Team-Verwaltung", () => {
  test("manuelles Eintragen, Bearbeiten, Namensliste leeren und Gericht löschen", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    const admin = await signIn(t, "chef", "admin");
    const { id: mealId } = await staff.as.mutation(api.meals.save, { date: offsetDay(3), title: "Chili" });

    // Edit meal as admin
    await admin.as.mutation(api.meals.save, { id: mealId, date: offsetDay(3), title: "Chili sin Carne", description: "Vegan" });
    const [listed] = await staff.as.query(api.meals.listForStaff, {});
    expect(listed).toMatchObject({ id: mealId, title: "Chili sin Carne", description: "Vegan", signupCount: 0 });

    // Manual add + single remove
    const added1 = await staff.as.mutation(api.meals.addSignupForStaff, { mealId, name: "Jonas" });
    await staff.as.mutation(api.meals.addSignupForStaff, { mealId, name: "Emma" });
    expect((await staff.as.query(api.meals.listSignups, { mealId })).map((s) => s.name)).toEqual(["Jonas", "Emma"]);

    await staff.as.mutation(api.meals.removeSignup, { mealId, signupId: added1.id });
    expect((await staff.as.query(api.meals.listSignups, { mealId })).map((s) => s.name)).toEqual(["Emma"]);

    // Clear all names
    await staff.as.mutation(api.meals.clearSignups, { mealId });
    expect(await staff.as.query(api.meals.listSignups, { mealId })).toEqual([]);
    expect((await staff.as.query(api.meals.listForStaff, {}))[0].signupCount).toBe(0);

    // Delete meal cascades its signups
    await staff.as.mutation(api.meals.addSignupForStaff, { mealId, name: "Paul" });
    await staff.as.mutation(api.meals.remove, { id: mealId });
    expect(await staff.as.query(api.meals.listForStaff, {})).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("mealSignups").collect())).toEqual([]);
  });
});
