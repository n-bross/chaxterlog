import test from "node:test";
import assert from "node:assert/strict";
import { matchSeasonalOffer, monthFromDay, monthNameDe, seasonalItemsForMonth } from "./season.ts";

test("seasonalItemsForMonth unterscheidet Winter- und Sommer-Saison korrekt", () => {
  const dec = seasonalItemsForMonth(12);
  const decMap = new Map(dec.map((i) => [i.id, i.availability]));
  assert.equal(decMap.get("gruenkohl"), "peak");
  assert.equal(decMap.get("feldsalat"), "peak");
  assert.equal(decMap.get("kartoffeln"), "storage");
  assert.equal(decMap.get("aepfel"), "storage");
  assert.equal(decMap.has("erdbeeren"), false);
  assert.equal(decMap.has("tomaten"), false);

  const jul = seasonalItemsForMonth(7);
  const julMap = new Map(jul.map((i) => [i.id, i.availability]));
  assert.equal(julMap.get("erdbeeren"), "peak");
  assert.equal(julMap.get("tomaten"), "peak");
  assert.equal(julMap.has("gruenkohl"), false);
});

test("matchSeasonalOffer erkennt passende Angebote und filtert Snacks/Getränke heraus", () => {
  // December: Grünkohl (peak), Äpfel (storage), Erdbeeren (out of season)
  assert.deepEqual(matchSeasonalOffer("Bio Grünkohl frisch 500g", 12), {
    itemName: "Grünkohl",
    itemId: "gruenkohl",
    availability: "peak",
  });
  assert.deepEqual(matchSeasonalOffer("Deutsche Elstar Äpfel 2 kg", 12), {
    itemName: "Äpfel",
    itemId: "aepfel",
    availability: "storage",
  });
  assert.equal(matchSeasonalOffer("Erdbeeren 500g Schale", 12), null);
  assert.equal(matchSeasonalOffer("Funny-Frisch Kartoffelchips Ungarisch", 12), null);
  assert.equal(matchSeasonalOffer("Bio Apfelschorle 1L", 12), null);
  assert.equal(matchSeasonalOffer("Tomaten Ketchup 500ml", 8), null);
});

test("monthFromDay und monthNameDe funktionieren für alle Monate", () => {
  assert.equal(monthFromDay("2026-12-13"), 12);
  assert.equal(monthFromDay("2026-05-01"), 5);
  assert.equal(monthNameDe(12), "Dezember");
  assert.equal(monthNameDe(5), "Mai");
});
