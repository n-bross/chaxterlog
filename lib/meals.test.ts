import test from "node:test";
import assert from "node:assert/strict";
import {
  forgetLocalMealData,
  buildBccMailtoHref,
  buildCookNotification,
  formatMealDate,
  MEAL_NAME_STORAGE_KEY,
  formatWeekRange,
  groupMealsByWeek,
  isAllowedRecipeType,
  isoWeekNumber,
  MEAL_SIGNUPS_STORAGE_KEY,
  normalizeMealName,
  pruneLocalMealSignups,
  normalizeOptionalEmail,
  normalizeOptionalPhone,
  readLocalMealSignups,
  readRememberedMealName,
  relativeDayBadge,
  safeLocalStorage,
  weekDays,
  weekStart,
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

test("optionale E-Mail und Telefonnummer werden validiert und normalisiert", () => {
  assert.deepEqual(normalizeOptionalEmail(""), { value: undefined, invalid: false });
  assert.deepEqual(normalizeOptionalEmail("  Max@Example.DE "), { value: "max@example.de", invalid: false });
  assert.deepEqual(normalizeOptionalEmail("kein-at"), { value: undefined, invalid: true });
  assert.deepEqual(normalizeOptionalEmail("max.mustermann+essen@schule-grafing.de"), { value: "max.mustermann+essen@schule-grafing.de", invalid: false });
  for (const bad of [
    "a@b.de?cc=evil@x.de",
    "a@b.de&bcc=evil@x.de",
    "a@b.de,evil@x.de",
    "a@b.de;evil@x.de",
    "a%40b@x.de",
    "a@b.de#x",
    "<a@b.de>",
    "a\u0000@b.de",
    "\"a\"@b.de",
  ]) {
    assert.equal(normalizeOptionalEmail(bad).invalid, true, bad);
  }

  assert.deepEqual(normalizeOptionalPhone(""), { value: undefined, invalid: false });
  assert.deepEqual(normalizeOptionalPhone(" +49 170 1234567 "), { value: "+49 170 1234567", invalid: false });
  assert.deepEqual(normalizeOptionalPhone("123"), { value: undefined, invalid: true });
  assert.deepEqual(normalizeOptionalPhone("abc-123456"), { value: undefined, invalid: true });
});

test("isAllowedRecipeType akzeptiert nur PDF und erlaubte Bildformate", () => {
  assert.equal(isAllowedRecipeType("application/pdf"), true);
  assert.equal(isAllowedRecipeType("image/jpeg"), true);
  assert.equal(isAllowedRecipeType("image/png"), true);
  assert.equal(isAllowedRecipeType("image/webp"), true);
  assert.equal(isAllowedRecipeType("text/html"), false);
  assert.equal(isAllowedRecipeType("image/svg+xml"), false);
  assert.equal(isAllowedRecipeType(undefined), false);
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

test("Wochenkalender berechnet Montag bis Sonntag korrekt inkl. Jahreswechsel", () => {
  // 2026-12-13 is a Sunday -> Monday of that ISO week is 2026-12-07
  assert.equal(weekStart("2026-12-13"), "2026-12-07");
  assert.equal(weekStart("2026-12-14"), "2026-12-14");
  const days = weekDays("2026-12-16");
  assert.equal(days.length, 7);
  assert.equal(days[0].date, "2026-12-14");
  assert.equal(days[6].date, "2026-12-20");
  assert.equal(formatWeekRange("2026-12-14"), "14.12. – 20.12.2026");
  assert.equal(formatWeekRange("2026-12-28"), "28.12.2026 – 03.01.2027");
  assert.equal(isoWeekNumber("2026-12-14"), 51);
  assert.equal(isoWeekNumber("2026-12-21"), 52);

  const grouped = groupMealsByWeek(
    [
      { date: "2026-12-15", title: "Pasta" },
      { date: "2026-12-17", title: "Suppe" },
      { date: "2026-12-22", title: "Pizza" },
      { date: "2027-01-05", title: "Chili" },
    ],
    "2026-12-14"
  );
  assert.equal(grouped.length, 3);
  assert.equal(grouped[0].heading, "Diese Woche");
  assert.equal(grouped[0].kw, "KW 51");
  assert.equal(grouped[0].items.length, 2);
  assert.equal(grouped[1].heading, "Nächste Woche");
  assert.equal(grouped[1].kw, "KW 52");
  assert.equal(grouped[2].heading, "Woche ab 04.01.");
});

test("Benachrichtigungstext und BCC-Mailto-Link enthalten Uhrzeit, Preis und alle Empfänger", () => {
  const msg = buildCookNotification(
    { date: "2026-12-15", time: "15:00 Uhr", price: "2,50 €", title: "Spaghetti", description: "Vegetarisch" },
    "Bitte pünktlich kommen!"
  );
  assert.match(msg.subject, /Spaghetti/);
  assert.match(msg.body, /15:00 Uhr/);
  assert.match(msg.body, /2,50 €/);
  assert.match(msg.body, /Bitte pünktlich kommen!/);

  const href = buildBccMailtoHref(["a@example.de", "b@example.de", "a@example.de"], msg.subject, msg.body);
  assert.ok(href.startsWith("mailto:?"));
  assert.match(href, /bcc=a%40example\.de%2Cb%40example\.de/);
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
