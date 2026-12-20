import assert from "node:assert/strict";
import test from "node:test";
import { changeCoins, changeFor, coinList, euro, readKasseVisible, split, validCounts, KASSE_VISIBLE_KEY } from "./kasse.ts";

test("Pfand is split off: 0,50 € per drink, never till money", () => {
  assert.deepEqual(split({ all: 2, water: 1 }), { total: 400, kasse: 250, pfand: 150 });
  assert.deepEqual(split({ all: 0, water: 1 }), { total: 100, kasse: 50, pfand: 50 });
  assert.deepEqual(split({ all: 0, water: 0 }), { total: 0, kasse: 0, pfand: 0 });
});

test("change is paid out with the fewest coins", () => {
  assert.deepEqual(changeCoins(385), [200, 100, 50, 20, 10, 5]);
  assert.deepEqual(changeCoins(40), [20, 20]);
  assert.deepEqual(changeCoins(0), []);
  assert.deepEqual(changeCoins(1630), [1000, 500, 100, 20, 10]);
  assert.equal(coinList(changeCoins(470)), "2 × 2 €, 50 ct, 20 ct");
});

test("change state covers nothing given, missing, exact and change", () => {
  assert.deepEqual(changeFor(150, 0), { kind: "none" });
  assert.deepEqual(changeFor(150, 100), { kind: "missing", cents: 50 });
  assert.deepEqual(changeFor(150, 150), { kind: "exact" });
  assert.deepEqual(changeFor(150, 200), { kind: "change", cents: 50, coins: [50] });
});

test("bookings need at least one drink and sane numbers", () => {
  assert.equal(validCounts(1, 0), true);
  assert.equal(validCounts(0, 0), false);
  assert.equal(validCounts(-1, 2), false);
  assert.equal(validCounts(1.5, 0), false);
  assert.equal(validCounts(51, 0), false);
  assert.equal(validCounts(1, 0, 200), true);
  assert.equal(validCounts(1, 0, -5), false);
});

test("euro formatting and the device setting", () => {
  assert.equal(euro(385).replace(/\s/g, " "), "3,85 €");
  assert.equal(readKasseVisible({ getItem: (key) => (key === KASSE_VISIBLE_KEY ? "1" : null) }), true);
  assert.equal(readKasseVisible({ getItem: () => null }), false);
  assert.equal(readKasseVisible({ getItem: () => { throw new Error("blocked"); } }), false);
});

test("custom Pfand, euro input and the evening count", async () => {
  const { closingDifference, parseEuro, validSettings } = await import("./kasse.ts");
  assert.deepEqual(split({ all: 1, water: 1 }, 25), { total: 200, kasse: 150, pfand: 50 });
  assert.deepEqual(split({ all: 2, water: 0 }, 0), { total: 200, kasse: 200, pfand: 0 });
  assert.equal(parseEuro("87,50"), 8750);
  assert.equal(parseEuro("87.5"), 8750);
  assert.equal(parseEuro(" 50 € "), 5000);
  assert.equal(parseEuro("0,05"), 5);
  for (const bad of ["", "abc", "1,234", "-5", "1,2,3"]) assert.equal(parseEuro(bad), null);
  // 50 € change money, 37,50 € booked: 87,50 € in the till is exact, 85 € is 2,50 € short.
  assert.deepEqual(closingDifference(8750, 5000, 3750), { takings: 3750, difference: 0 });
  assert.deepEqual(closingDifference(8500, 5000, 3750), { takings: 3500, difference: -250 });
  // 2,50 € surplus moved into the Pfandkasse settles the count.
  assert.deepEqual(closingDifference(9000, 5000, 3750, 250), { takings: 3750, difference: 0 });
  assert.equal(validSettings({ pfand: 50, float: 5000 }), true);
  assert.equal(validSettings({ pfand: 501, float: 5000 }), false);
  assert.equal(validSettings({ pfand: 50, float: -1 }), false);
});

test("loose coin amounts go into the till without Pfand", () => {
  assert.deepEqual(split({ all: 1, water: 0, extra: 70 }), { total: 220, kasse: 170, pfand: 50 });
  assert.equal(validCounts(0, 0, undefined, 70), true);
  assert.equal(validCounts(0, 0, undefined, 0), false);
  assert.equal(validCounts(0, 0, undefined, 10_001), false);
});

test("kasse layout: stored values are cleaned and kept in range", async () => {
  const { cleanLayout, DEFAULT_LAYOUT, percentAt, readLayout, KASSE_LAYOUT_KEY } = await import("./kasse-layout.ts");
  assert.deepEqual(cleanLayout(null), DEFAULT_LAYOUT);
  assert.deepEqual(cleanLayout({ split: 99, keys: 10, coins: "x", kasseTop: true, receiptLeft: "yes" }), { ...DEFAULT_LAYOUT, split: 60, keys: 30, kasseTop: true });
  assert.equal(cleanLayout({ split: 0 }).split, 0);
  assert.equal(percentAt(150, 300, [15, 60]), 50);
  assert.equal(percentAt(10, 300, [15, 60]), 15);
  assert.equal(percentAt(10, 0, [15, 60]), 15);
  assert.deepEqual(readLayout({ getItem: (key: string) => (key === KASSE_LAYOUT_KEY ? "{broken" : null) }), DEFAULT_LAYOUT);
  assert.deepEqual(readLayout({ getItem: () => JSON.stringify({ keys: 40 }) }).keys, 40);
});
