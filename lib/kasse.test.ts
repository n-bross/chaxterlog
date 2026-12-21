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

test("kasse layout: boxes stay on the grid, layouts are kept per screen size", async () => {
  const { boxFromRect, clampBox, cleanLayout, ITEMS, KASSE_LAYOUTS_KEY, moveBox, readLayouts, resizeBox, sizeKey } = await import("./kasse-layout.ts");
  assert.equal(sizeKey(1280, 800), "1300x800");
  assert.equal(sizeKey(1276, 812), "1300x800");
  assert.deepEqual(clampBox({ x: 22, y: -3, w: 5, h: 0 }), { x: 19, y: 0, w: 5, h: 1 });
  assert.deepEqual(moveBox({ x: 2, y: 2, w: 4, h: 4 }, 30, -1), { x: 20, y: 1, w: 4, h: 4 });
  assert.deepEqual(resizeBox({ x: 20, y: 0, w: 2, h: 2 }, 10, -5), { x: 20, y: 0, w: 4, h: 1 });
  // A 1000 × 1000 px canvas with 8 px gaps: one step is (1000 + 8) / 24 = 42 px.
  assert.deepEqual(boxFromRect({ left: 42, top: 84, width: 118, height: 160 }, { left: 0, top: 0, width: 1000, height: 1000, gap: 8 }), { x: 1, y: 2, w: 3, h: 4 });
  const full = Object.fromEntries(ITEMS.map((item, i) => [item, { x: i, y: i, w: 2, h: 2 }]));
  assert.ok(cleanLayout(full));
  assert.equal(cleanLayout({ ...full, receipt: undefined }), null);
  const stored = JSON.stringify({ "1300x800": full, "800x1200": { u15: {} }, junk: full });
  assert.deepEqual(Object.keys(readLayouts({ getItem: (key: string) => (key === KASSE_LAYOUTS_KEY ? stored : null) })), ["1300x800"]);
  assert.deepEqual(readLayouts({ getItem: () => "{broken" }), {});
});

test("kasse layout: overlapping boxes are found", async () => {
  const { ITEMS, overlapping } = await import("./kasse-layout.ts");
  const layout = Object.fromEntries(ITEMS.map((item, i) => [item, { x: (i % 6) * 4, y: Math.floor(i / 6) * 4, w: 4, h: 4 }])) as never;
  assert.equal(overlapping(layout).size, 0);
  const moved = { ...(layout as Record<string, unknown>), water: { x: 1, y: 1, w: 2, h: 2 } } as never;
  assert.deepEqual([...overlapping(moved)].sort(), ["u15", "water"]);
});

test("kasse layout: with and without the till are separate layouts", async () => {
  const { itemsFor, layoutKey, readLayouts, KASSE_LAYOUTS_KEY } = await import("./kasse-layout.ts");
  assert.equal(layoutKey(true, 1280, 800), "1300x800");
  assert.equal(layoutKey(false, 1280, 800), "plain:1300x800");
  assert.deepEqual(itemsFor("plain:1300x800"), ["u15", "o15", "actions"]);
  const plain = { u15: { x: 0, y: 0, w: 12, h: 20 }, o15: { x: 12, y: 0, w: 12, h: 20 }, actions: { x: 0, y: 20, w: 24, h: 4 } };
  const stored = JSON.stringify({ "plain:1300x800": plain, "1300x800": plain });
  // The plain layout is complete; the same three boxes are not enough for the till layout.
  assert.deepEqual(Object.keys(readLayouts({ getItem: (key: string) => (key === KASSE_LAYOUTS_KEY ? stored : null) })), ["plain:1300x800"]);
});
