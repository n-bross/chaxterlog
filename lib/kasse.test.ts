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
