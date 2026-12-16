import test from "node:test";
import assert from "node:assert/strict";
import {
  forgetLocalMealData,
  formatMealDate,
  MEAL_NAME_STORAGE_KEY,
  MEAL_SIGNUPS_STORAGE_KEY,
  normalizeMealName,
  pruneLocalMealSignups,
  readLocalMealSignups,
  readRememberedMealName,
  relativeDayBadge,
  safeLocalStorage,
  writeLocalMealSignups,
  writeRememberedMealName,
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

test("blockierter Speicher: Getter wirft SecurityError, Seite arbeitet ohne Speicher weiter", () => {
  const g = globalThis as { window?: unknown };
  const previous = g.window;
  g.window = Object.defineProperty({}, "localStorage", {
    get() { throw new DOMException("blocked", "SecurityError"); },
  });
  try {
    const storage = safeLocalStorage();
    assert.equal(storage, null);
    assert.deepEqual(readLocalMealSignups(storage), {});
    assert.equal(readRememberedMealName(storage), "");
    assert.doesNotThrow(() => writeLocalMealSignups(storage, { m: [{ signupId: "s", name: "A", cancelToken: "t" }] }));
    assert.doesNotThrow(() => writeRememberedMealName(storage, "A"));
    assert.doesNotThrow(() => forgetLocalMealData(storage));
  } finally {
    g.window = previous;
  }
});

test("Vergessen löscht Quittungen und Namen, leere Liste entfernt den Schlüssel", () => {
  const storage = memoryStorage();
  writeLocalMealSignups(storage, { m: [{ signupId: "s", name: "Lea", cancelToken: "t" }] });
  writeRememberedMealName(storage, "Lea");
  forgetLocalMealData(storage);
  assert.equal(storage.getItem(MEAL_SIGNUPS_STORAGE_KEY), null);
  assert.equal(storage.getItem(MEAL_NAME_STORAGE_KEY), null);

  writeLocalMealSignups(storage, { m: [{ signupId: "s", name: "Lea", cancelToken: "t" }] });
  writeLocalMealSignups(storage, {});
  assert.equal(storage.getItem(MEAL_SIGNUPS_STORAGE_KEY), null);
});

test("pruneLocalMealSignups entfernt nur geprüfte, nicht mehr aktive Quittungen", () => {
  const map = {
    m1: [{ signupId: "a", name: "A", cancelToken: "ta" }, { signupId: "b", name: "B", cancelToken: "tb" }],
    m2: [{ signupId: "c", name: "C", cancelToken: "tc" }],
    m3: [{ signupId: "new", name: "N", cancelToken: "tn" }],
  };
  const pruned = pruneLocalMealSignups(map, new Set(["a", "b", "c"]), new Set(["a"]));
  assert.deepEqual(pruned, {
    m1: [{ signupId: "a", name: "A", cancelToken: "ta" }],
    m3: [{ signupId: "new", name: "N", cancelToken: "tn" }],
  });
});
