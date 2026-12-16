/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, components } from "./_generated/api";
import schema from "./schema";
import authSchema from "./betterAuth/schema";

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

afterEach(() => {
  delete process.env.PRICEWATCH_API_URL;
  delete process.env.PRICEWATCH_API_KEY;
  vi.restoreAllMocks();
});

describe("PriceWatch / GSA Integration", () => {
  test("verlangt Anmeldung und meldet unkonfigurierten Zustand sauber", async () => {
    const t = setup();
    await expect(t.query(api.priceWatch.status, {})).rejects.toThrow("Anmeldung erforderlich");
    await expect(t.action(api.priceWatch.offers, {})).rejects.toThrow("Anmeldung erforderlich");

    const staff = await signIn(t, "anna");
    expect(await staff.as.query(api.priceWatch.status, {})).toEqual({
      configured: false,
      defaultZip: "85567",
      defaultRadiusKm: 10,
      webUrl: null,
    });
    await expect(staff.as.action(api.priceWatch.offers, {})).rejects.toThrow("PRICEWATCH_API_URL");
  });

  test("lädt GSA-Angebote, prüft Saisonalität und sortiert Hauptsaison zuerst", async () => {
    process.env.PRICEWATCH_API_URL = "https://gsa.example.test";
    process.env.PRICEWATCH_API_KEY = "gsa_test_secret";

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          place: { place: "Grafing bei München" },
          items: [
            {
              id: 1,
              chain: "rewe",
              chain_name: "REWE",
              title: "Deutsche Speisekartoffeln 2,5 kg",
              price_cents: 199,
              regular_price_cents: 299,
              discount_percent: 33.4,
              unit_price: { cents: 80, per: "kg" },
              valid_to: "2026-12-19",
              location: { distance_km: 0.8, store: { name: "REWE Grafing", city: "Grafing" } },
            },
            {
              id: 2,
              chain: "lidl",
              chain_name: "Lidl",
              title: "Frischer Grünkohl 500 g",
              price_cents: 149,
              discount_percent: 25,
              valid_to: "2026-12-19",
            },
            {
              id: 3,
              chain: "aldi-sued",
              chain_name: "ALDI SÜD",
              title: "Erdbeeren aus Spanien 500 g",
              price_cents: 249,
              discount_percent: 40,
            },
            {
              id: 4,
              chain: "edeka",
              chain_name: "EDEKA",
              title: "Kartoffelchips Paprika",
              price_cents: 129,
              discount_percent: 45,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const t = setup();
    const staff = await signIn(t, "anna");
    expect(await staff.as.query(api.priceWatch.status, {})).toMatchObject({
      configured: true,
      defaultZip: "85567",
      webUrl: "https://gsa.example.test/suche",
    });

    const result = await staff.as.action(api.priceWatch.offers, { seasonalOnly: true, month: 12 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain("https://gsa.example.test/v1/offers?");
    expect(result.placeName).toBe("Grafing bei München");
    // Only Grünkohl (peak) and Speisekartoffeln (storage) match December; Erdbeeren & Chips are filtered out; peak comes first.
    expect(result.items.map((i) => i.id)).toEqual([2, 1]);
    expect(result.items[0].seasonMatch).toEqual({ itemName: "Grünkohl", itemId: "gruenkohl", availability: "peak" });
    expect(result.items[1].seasonMatch).toEqual({ itemName: "Kartoffeln", itemId: "kartoffeln", availability: "storage" });
    expect(result.items[1].unitPriceLabel).toBe("0,80 € / kg");
  });

  test("akzeptiert nur HTTPS-Endpunkte und folgt keinen Weiterleitungen mit dem API-Key", async () => {
    const t = setup();
    const staff = await signIn(t, "anna");
    process.env.PRICEWATCH_API_URL = "http://gsa.example.test";
    process.env.PRICEWATCH_API_KEY = "gsa_test_secret";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ items: [], place: null }), { status: 200 })
    );
    expect((await staff.as.query(api.priceWatch.status, {})).configured).toBe(false);
    await expect(staff.as.action(api.priceWatch.offers, {})).rejects.toThrow("https://");
    expect(fetchMock).not.toHaveBeenCalled();

    process.env.PRICEWATCH_API_URL = "https://gsa.example.test";
    await staff.as.action(api.priceWatch.offers, {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: "error" });
  });
});
