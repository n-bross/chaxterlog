import test from "node:test";
import assert from "node:assert/strict";
import {
  formatMealDate,
  MEAL_SIGNUPS_STORAGE_KEY,
  normalizeMealName,
  readLocalMealSignups,
  relativeDayBadge,
  writeLocalMealSignups,
} from "./meals.ts";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear() { data.clear(); },
    getItem(key: string) { return data.get(key) ?? null; },
    key(index: number) { return [...data.keys()][index] ?? null; },
    removeItem(key: string) { data.delete(key); },
    setItem(key: string, value: string) { data.set(key, value); },
  };
}

test("normalizeMealName bereinigt Leerzeichen und Steuerzeichen", () => {
  assert.equal(normalizeMealName("  Max\t\nMustermann  "), "Max Mustermann");
  assert.equal(normalizeMealName("   "), "");
  assert.equal(normalizeMealName("Mia\u0000-Lena"), "Mia -Lena");
});

test("formatMealDate formatiert deutsches Datum mit Wochentag", () => {
  const formatted = formatMealDate("2026-12-15");
  assert.match(formatted, /15\.12\.2026/);
});

test("relativeDayBadge erkennt Heute, Morgen und andere Tage", () => {
  assert.equal(relativeDayBadge("2026-12-13", "2026-12-13"), "Heute");
  assert.equal(relativeDayBadge("2026-12-14", "2026-12-13"), "Morgen");
  assert.equal(relativeDayBadge("2026-12-15", "2026-12-13"), null);
  assert.equal(relativeDayBadge("2026-12-12", "2026-12-13"), null);
});

test("lokale Anmeldungen werden sauber gespeichert und kaputte Einträge ignoriert", () => {
  const storage = memoryStorage();
  writeLocalMealSignups(storage, {
    "meal-1": [{ signupId: "s1", name: "Lukas", cancelToken: "tok-1" }],
  });
  assert.deepEqual(readLocalMealSignups(storage), {
    "meal-1": [{ signupId: "s1", name: "Lukas", cancelToken: "tok-1" }],
  });

  storage.setItem(MEAL_SIGNUPS_STORAGE_KEY, "{broken json");
  assert.deepEqual(readLocalMealSignups(storage), {});

  storage.setItem(
    MEAL_SIGNUPS_STORAGE_KEY,
    JSON.stringify({ "meal-1": [{ signupId: "ok", name: "Lea", cancelToken: "t" }, { bad: true }], "meal-2": "nope" })
  );
  assert.deepEqual(readLocalMealSignups(storage), {
    "meal-1": [{ signupId: "ok", name: "Lea", cancelToken: "t" }],
  });
});
