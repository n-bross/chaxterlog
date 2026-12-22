/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ConvexError } from "convex/values";
import { api, components, internal } from "./_generated/api";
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
    await expect(t.query(api.meals.notificationStatus, {})).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.query(api.meals.listSignups, { mealId: "x" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.generateRecipeUploadUrl, {})).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.save, { date: offsetDay(1), title: "Pasta" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.setClosed, { id: "x", closed: true })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.setConfirmed, { id: "x", confirmed: true })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.addSignupForStaff, { mealId: "x", name: "Max" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.removeSignup, { mealId: "x", signupId: "s" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.clearSignups, { mealId: "x" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.mutation(api.meals.remove, { id: "x" })).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.action(api.meals.sendCookNotifications, { mealId: "x" })).rejects.toThrow("Anmeldung erforderlich");

    const banned = await signIn(t, "gesperrt", "user", true);
    await expect(banned.as.query(api.meals.listForStaff, {})).rejects.toThrow("Anmeldung erforderlich");
  });
});

describe("Essensanmeldung: Öffentlicher Ablauf, Preis, Uhrzeit & Datenschutz", () => {
  test("Kinder sehen kommende Gerichte inkl. Uhrzeit, Preis und Allergenen, aber keine fremden Namen oder Kontakte", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    const today = offsetDay(0);
    const tomorrow = offsetDay(1);
    const yesterday = offsetDay(-1);

    await staff.as.mutation(api.meals.save, { date: yesterday, title: "Alte Suppe" });
    const { id: mealToday } = await staff.as.mutation(api.meals.save, {
      date: today,
      time: "15:00 Uhr",
      price: "2,50 €",
      title: "Spaghetti Bolognese",
      description: "Auch vegetarisch",
      allergens: "Weizen, Sellerie",
    });
    const { id: mealTomorrow } = await staff.as.mutation(api.meals.save, {
      date: tomorrow,
      title: "Pfannkuchen",
    });

    // Public signup with optional email & phone
    const first = await t.mutation(api.meals.signup, {
      mealId: mealToday,
      name: "  Lukas  ",
      email: "Lukas@Example.DE",
      phone: "+49 170 1234567",
    });
    expect(first.name).toBe("Lukas");
    expect(first.hasContact).toBe(true);

    // Invalid email/phone rejected cleanly
    await expect(t.mutation(api.meals.signup, { mealId: mealToday, name: "Mia", email: "falsch" })).rejects.toThrow("E-Mail");
    await expect(t.mutation(api.meals.signup, { mealId: mealToday, name: "Mia", phone: "12" })).rejects.toThrow("Telefonnummer");

    const second = await t.mutation(api.meals.signup, { mealId: mealToday, name: "Mia" });
    expect(second.hasContact).toBe(false);

    // Staff confirms cooking
    await staff.as.mutation(api.meals.setConfirmed, { id: mealToday, confirmed: true });

    // Public list hides past meals, staff usernames, children's names, and contacts
    const pub = await t.query(api.meals.publicList, { fromDate: today });
    expect(pub).toEqual([
      {
        id: mealToday,
        date: today,
        time: "15:00 Uhr",
        price: "2,50 €",
        title: "Spaghetti Bolognese",
        description: "Auch vegetarisch",
        allergens: "Weizen, Sellerie",
        recipeUrl: null,
        recipeFileName: null,
        recipeContentType: null,
        seasonal: false,
        confirmed: true,
        closed: false,
        signupCount: 2,
      },
      {
        id: mealTomorrow,
        date: tomorrow,
        time: "",
        price: "",
        title: "Pfannkuchen",
        description: "",
        allergens: "",
        recipeUrl: null,
        recipeFileName: null,
        recipeContentType: null,
        seasonal: false,
        confirmed: false,
        closed: false,
        signupCount: 0,
      },
    ]);
    expect("createdBy" in pub[0]).toBe(false);

    // Staff sees contacts in listSignups
    const staffList = await staff.as.query(api.meals.listSignups, { mealId: mealToday });
    expect(staffList).toMatchObject([
      { name: "Lukas", email: "lukas@example.de", phone: "+49 170 1234567" },
      { name: "Mia", email: null, phone: null },
    ]);

    // Wrong cancel token cannot cancel someone else's signup
    expect(await t.mutation(api.meals.cancelSignup, { mealId: mealToday, cancelToken: "falscher-token" })).toEqual({ removed: false });

    // Correct cancel token removes only that child's signup
    expect(await t.mutation(api.meals.cancelSignup, { mealId: mealToday, cancelToken: first.cancelToken })).toEqual({ removed: true });
    const afterCancel = await t.query(api.meals.publicList, { fromDate: today });
    expect(afterCancel[0].signupCount).toBe(1);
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

describe("Essensanmeldung: Rezept-Upload & Team-Verwaltung", () => {
  test("akzeptiert PDF-Rezept, lehnt unerlaubte Dateitypen ab und räumt beim Löschen auf", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    const today = offsetDay(1);

    const badStorageId = await t.run((ctx) => ctx.storage.store(new Blob(["<script>x</script>"], { type: "text/html" })));
    await expect(
      staff.as.mutation(api.meals.save, {
        date: today,
        title: "Test",
        recipeStorageId: badStorageId,
        recipeFileName: "bad.html",
        recipeContentType: "text/html",
      })
    ).rejects.toThrow("PDF, JPG, PNG oder WebP");
    expect(await staff.as.query(api.meals.listForStaff, {})).toEqual([]);

    const pdfId = await t.run((ctx) => ctx.storage.store(new Blob(["%PDF-1.4"], { type: "application/pdf" })));
    const { id: mealId } = await staff.as.mutation(api.meals.save, {
      date: today,
      title: "Pfannkuchen",
      recipeStorageId: pdfId,
      recipeFileName: "pfannkuchen.pdf",
      recipeContentType: "application/pdf",
    });

    const pub = await t.query(api.meals.publicList, { fromDate: today });
    expect(pub[0].recipeUrl).toBeTruthy();
    expect(pub[0].recipeFileName).toBe("pfannkuchen.pdf");
    expect(pub[0].recipeContentType).toBe("application/pdf");

    // Removing the meal also deletes its recipe blob
    await staff.as.mutation(api.meals.remove, { id: mealId });
    expect(await t.run((ctx) => ctx.db.system.get("_storage", pdfId))).toBeNull();
  });

  test("manuelles Eintragen, Bearbeiten, Namensliste leeren, Benachrichtigungsstatus und Löschen", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    const admin = await signIn(t, "chef", "admin");
    const { id: mealId } = await staff.as.mutation(api.meals.save, { date: offsetDay(3), title: "Chili" });

    // Edit meal as admin
    await admin.as.mutation(api.meals.save, {
      id: mealId,
      date: offsetDay(3),
      time: "16:00 Uhr",
      price: "kostenlos",
      title: "Chili sin Carne",
      description: "Vegan",
      allergens: "Mais, Bohnen",
    });
    const [listed] = await staff.as.query(api.meals.listForStaff, {});
    expect(listed).toMatchObject({
      id: mealId,
      title: "Chili sin Carne",
      time: "16:00 Uhr",
      price: "kostenlos",
      description: "Vegan",
      allergens: "Mais, Bohnen",
      signupCount: 0,
    });

    // Without RESEND_API_KEY, status reports false and action throws clear ConvexError
    expect(await staff.as.query(api.meals.notificationStatus, {})).toEqual({ autoEmailEnabled: false });
    await expect(staff.as.action(api.meals.sendCookNotifications, { mealId })).rejects.toThrow("RESEND_API_KEY");

    // Manual add + single remove
    const added1 = await staff.as.mutation(api.meals.addSignupForStaff, { mealId, name: "Jonas", email: "jonas@example.de" });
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

describe("Essensanmeldung: automatischer E-Mail-Versand", () => {
  afterEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.MEAL_NOTIFY_FROM;
    vi.restoreAllMocks();
  });

  function enableResend() {
    process.env.RESEND_API_KEY = "re_test";
    process.env.MEAL_NOTIFY_FROM = "Chaxter <essen@chaxter.invalid>";
  }

  function recipientsOf(fetchMock: { mock: { calls: unknown[][] } }): string[] {
    return fetchMock.mock.calls.map((call) => JSON.parse((call[1] as RequestInit).body as string).to[0]);
  }

  test("Geschwister mit gleicher Adresse bekommen nur eine E-Mail, alle werden als benachrichtigt markiert", async () => {
    enableResend();
    const t = setup();
    const staff = await signIn(t, "anna");
    const { id: mealId } = await staff.as.mutation(api.meals.save, { date: offsetDay(2), title: "Pizza" });
    for (const name of ["Mia", "Ben", "Lea"]) {
      await t.mutation(api.meals.signup, { mealId, name, email: "Familie@Example.de" });
    }
    await t.mutation(api.meals.signup, { mealId, name: "Tom", email: "tom@example.de" });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 200 }));

    expect(await staff.as.action(api.meals.sendCookNotifications, { mealId })).toEqual({ sent: 2, failed: 0 });
    expect(recipientsOf(fetchMock).sort()).toEqual(["familie@example.de", "tom@example.de"]);
    const signups = await staff.as.query(api.meals.listSignups, { mealId });
    expect(signups.every((s) => s.notifiedAt !== null)).toBe(true);

    // Nothing pending anymore: a second click sends nothing.
    await expect(staff.as.action(api.meals.sendCookNotifications, { mealId })).rejects.toThrow("Keine offenen");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("überlappende Läufe beanspruchen disjunkte Empfänger; Wiederholung nach Teilerfolg nutzt stabilen Idempotency-Key", async () => {
    enableResend();
    const t = setup();
    const staff = await signIn(t, "anna");
    const { id: mealId } = await staff.as.mutation(api.meals.save, { date: offsetDay(2), title: "Suppe" });
    await t.mutation(api.meals.signup, { mealId, name: "Ida", email: "ida@example.de" });
    await t.mutation(api.meals.signup, { mealId, name: "Max", email: "max@example.de" });

    // Another run has already claimed every pending recipient: this run must not touch them.
    const claimArgs = { mealId, runStartedAt: Date.now(), includeAlreadyNotified: false, skipDocIds: [] };
    const claimed = await t.mutation(internal.meals.claimNotificationBatch, claimArgs);
    expect(claimed?.groups).toHaveLength(2);
    expect((await t.mutation(internal.meals.claimNotificationBatch, claimArgs))?.groups).toEqual([]);

    // First run crashed after delivering one: progress for it is recorded, the other one is released.
    const [first, second] = claimed!.groups;
    await t.mutation(internal.meals.finishNotificationBatch, {
      mealDocId: claimed!.mealDocId,
      sentDocIds: first.signupDocIds,
      failedDocIds: second.signupDocIds,
      sentAt: Date.now(),
    });

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 500 }));
    await expect(staff.as.action(api.meals.sendCookNotifications, { mealId })).rejects.toThrow("Resend");
    expect(recipientsOf(fetchMock)).toEqual([second.email]);
    fetchMock.mockImplementation(async () => new Response("{}", { status: 200 }));
    expect(await staff.as.action(api.meals.sendCookNotifications, { mealId })).toEqual({ sent: 1, failed: 0 });
    expect(recipientsOf(fetchMock)).toEqual([second.email, second.email]);
    const keys = fetchMock.mock.calls.map((call) => ((call[1] as RequestInit).headers as Record<string, string>)["Idempotency-Key"]);
    expect(keys[0]).toMatch(/^chaxter-meal\/[0-9a-f]{64}$/);
    expect(keys[1]).toBe(keys[0]);
  });

  test("bricht ab, wenn das Gericht während des Versands gelöscht wird, und schreibt keine Abgemeldeten an", async () => {
    enableResend();
    const t = setup();
    const staff = await signIn(t, "anna");
    const { id: mealId } = await staff.as.mutation(api.meals.save, { date: offsetDay(2), title: "Curry" });
    for (let i = 0; i < 12; i++) {
      await t.mutation(api.meals.signup, { mealId, name: `Kind ${i}`, email: `kind${i}@example.de` });
    }
    let calls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls++;
      if (calls === 1) await staff.as.mutation(api.meals.remove, { id: mealId });
      return new Response("{}", { status: 200 });
    });
    const result = await staff.as.action(api.meals.sendCookNotifications, { mealId });
    // Only the already-claimed first batch (10 addresses) goes out; the remaining 2 are never contacted.
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(result.sent).toBe(10);
  });
});
