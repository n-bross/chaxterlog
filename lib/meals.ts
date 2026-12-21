export const MEAL_TITLE_MAX = 120;
export const MEAL_DESC_MAX = 400;
export const MEAL_ALLERGENS_MAX = 600;
export const MEAL_TIME_MAX = 30;
export const MEAL_PRICE_MAX = 40;
export const MEAL_NAME_MAX = 60;
export const MEAL_EMAIL_MAX = 120;
export const MEAL_PHONE_MAX = 30;
export const MEAL_RECIPE_MAX_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_SIGNUPS_PER_MEAL = 300;
/** Server-side throttle for anonymous signups: at most this many entries per meal within the window. */
export const PUBLIC_SIGNUP_BURST_MAX = 30;
export const PUBLIC_SIGNUP_BURST_WINDOW_MS = 10 * 60_000;
/** Upper bound for receipts one device may ask the server to verify at once. */
export const MAX_RECEIPT_CHECKS = 100;

export const ALLOWED_RECIPE_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const MEAL_SIGNUPS_STORAGE_KEY = "chaxterlog:meal-signups:v1";
export const MEAL_NAME_STORAGE_KEY = "chaxterlog:meal-name:v1";

export type PublicMeal = {
  id: string;
  date: string; // YYYY-MM-DD (Europe/Berlin)
  time: string;
  price: string;
  title: string;
  description: string;
  allergens: string;
  recipeUrl: string | null;
  recipeFileName: string | null;
  recipeContentType: string | null;
  seasonal: boolean;
  confirmed: boolean;
  closed: boolean;
  signupCount: number;
};

export type StaffMeal = PublicMeal & {
  notifiedAt: number | null;
  createdAt: string;
  createdBy: string;
};

export type MealSignup = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notifiedAt: number | null;
  createdAt: number;
};

export type LocalMealSignup = {
  signupId: string;
  name: string;
  cancelToken: string;
  hasContact?: boolean;
};

/** Collapses whitespace and strips ASCII control characters from a child's entered name. */
export function normalizeMealName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

export function normalizeMealText(raw: string): string {
  return raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
}

/**
 * Conservative single-mailbox pattern: no URI delimiters (?, &, %, #), recipient separators (, ;),
 * quotes, angle brackets, whitespace or control characters, so an address can never smuggle extra
 * mailto parameters or recipients.
 */
const SINGLE_MAILBOX_RE = /^[a-z0-9._+-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/;

/** Validates and normalizes an optional email address; returns null when empty or invalid. */
export function normalizeOptionalEmail(raw: string | undefined): { value: string | undefined; invalid: boolean } {
  const cleaned = (raw ?? "").trim().toLowerCase();
  if (!cleaned) return { value: undefined, invalid: false };
  if (cleaned.length > MEAL_EMAIL_MAX || !SINGLE_MAILBOX_RE.test(cleaned)) {
    return { value: undefined, invalid: true };
  }
  return { value: cleaned, invalid: false };
}

/** Validates and normalizes an optional phone number; allows digits, spaces, +, -, /, (). */
export function normalizeOptionalPhone(raw: string | undefined): { value: string | undefined; invalid: boolean } {
  const cleaned = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return { value: undefined, invalid: false };
  const digits = cleaned.replace(/\D/g, "");
  if (cleaned.length > MEAL_PHONE_MAX || digits.length < 6 || !/^[+\d][\d\s/()-]*$/.test(cleaned)) {
    return { value: undefined, invalid: true };
  }
  return { value: cleaned, invalid: false };
}

export function isAllowedRecipeType(contentType: string | undefined | null): boolean {
  return !!contentType && (ALLOWED_RECIPE_TYPES as readonly string[]).includes(contentType);
}

/** Formats YYYY-MM-DD as a German weekday + date, e.g. "Di., 15.12.2026". */
export function formatMealDate(dateStr: string): string {
  try {
    const d = new Date(`${dateStr}T12:00:00Z`);
    if (!Number.isFinite(d.getTime())) return dateStr;
    return d.toLocaleDateString("de-DE", {
      timeZone: "UTC",
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

/** Returns "Heute", "Morgen" or null relative to a Berlin YYYY-MM-DD today string. */
export function relativeDayBadge(dateStr: string, todayStr: string): "Heute" | "Morgen" | null {
  if (dateStr === todayStr) return "Heute";
  try {
    const base = new Date(`${todayStr}T12:00:00Z`);
    base.setUTCDate(base.getUTCDate() + 1);
    if (dateStr === base.toISOString().slice(0, 10)) return "Morgen";
  } catch { /* ignore */ }
  return null;
}

/** Returns the Monday (YYYY-MM-DD) of the ISO week containing `dateStr`. */
export function weekStart(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return dateStr;
  const offset = (d.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
  d.setUTCDate(d.getUTCDate() - offset);
  return d.toISOString().slice(0, 10);
}

/** Shifts a YYYY-MM-DD date by `deltaDays` days. */
export function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/** Returns the 7 days (Monday through Sunday) starting at `mondayStr`. */
export function weekDays(mondayStr: string): Array<{ date: string; weekday: string; dayNum: string; monthShort: string }> {
  const start = weekStart(mondayStr);
  return Array.from({ length: 7 }, (_, i) => {
    const date = shiftIsoDate(start, i);
    const d = new Date(`${date}T12:00:00Z`);
    return {
      date,
      weekday: d.toLocaleDateString("de-DE", { timeZone: "UTC", weekday: "short" }).replace(/\.$/, ""),
      dayNum: String(d.getUTCDate()).padStart(2, "0"),
      monthShort: d.toLocaleDateString("de-DE", { timeZone: "UTC", month: "short" }).replace(/\.$/, ""),
    };
  });
}

/** Formats a Monday–Sunday week range concisely, e.g. "14.12. – 20.12.2026". */
export function formatWeekRange(mondayStr: string): string {
  const start = weekStart(mondayStr);
  const end = shiftIsoDate(start, 6);
  const a = new Date(`${start}T12:00:00Z`);
  const b = new Date(`${end}T12:00:00Z`);
  if (!Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime())) return `${start} – ${end}`;
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  const fromText = a.toLocaleDateString("de-DE", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  const toText = b.toLocaleDateString("de-DE", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return `${fromText} – ${toText}`;
}

/** ISO-8601 calendar week number (1–53) for a YYYY-MM-DD date string. */
export function isoWeekNumber(dateStr: string): number {
  const d = new Date(`${dateStr}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return 1;
  const dayNum = (d.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  d.setUTCDate(d.getUTCDate() - dayNum + 3); // Thursday of the same ISO week
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  return 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

export type MealWeekGroup<T extends { date: string }> = {
  weekMonday: string;
  heading: string;
  range: string;
  kw: string;
  isCurrentWeek: boolean;
  items: T[];
};

/** Groups already-ordered meals into calendar weeks (Mo–So) with clear German labels ("Diese Woche", "Nächste Woche", ...). */
export function groupMealsByWeek<T extends { date: string }>(
  meals: readonly T[],
  todayStr: string
): MealWeekGroup<T>[] {
  const currentMonday = weekStart(todayStr);
  const nextMonday = shiftIsoDate(currentMonday, 7);
  const afterNextMonday = shiftIsoDate(currentMonday, 14);
  const prevMonday = shiftIsoDate(currentMonday, -7);

  const groups: MealWeekGroup<T>[] = [];
  const byMonday = new Map<string, MealWeekGroup<T>>();

  for (const meal of meals) {
    const monday = weekStart(meal.date);
    let group = byMonday.get(monday);
    if (!group) {
      let heading: string;
      if (monday === currentMonday) heading = "Diese Woche";
      else if (monday === nextMonday) heading = "Nächste Woche";
      else if (monday === afterNextMonday) heading = "Übernächste Woche";
      else if (monday === prevMonday) heading = "Letzte Woche";
      else {
        const d = new Date(`${monday}T12:00:00Z`);
        heading = `Woche ab ${d.toLocaleDateString("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit" })}`;
      }
      group = {
        weekMonday: monday,
        heading,
        range: formatWeekRange(monday),
        kw: `KW ${isoWeekNumber(monday)}`,
        isCurrentWeek: monday === currentMonday,
        items: [],
      };
      byMonday.set(monday, group);
      groups.push(group);
    }
    group.items.push(meal);
  }
  return groups;
}

/** Builds a clear, friendly German notification message when the team confirms cooking a dish. */
export function buildCookNotification(
  meal: Pick<PublicMeal, "date" | "time" | "price" | "title" | "description">,
  extraNote?: string
): { subject: string; body: string } {
  const when = meal.time ? `${formatMealDate(meal.date)}, ${meal.time}` : formatMealDate(meal.date);
  const subject = `Wir kochen! ${meal.title} (${formatMealDate(meal.date)})`;
  const lines = [
    "Hallo!",
    "",
    `Gute Nachrichten aus dem Chaxter: Wir kochen am ${when} „${meal.title}“ und du bist dafür eingetragen.`,
  ];
  if (meal.price) lines.push(`Preis: ${meal.price}`);
  if (meal.description) lines.push(`Hinweis: ${meal.description}`);
  const note = normalizeMealText(extraNote ?? "");
  if (note) lines.push("", note);
  lines.push("", "Bis dann im Schülercafé Grafing!", "Dein Chaxter-Team");
  return { subject, body: lines.join("\n") };
}

/** Creates a privacy-safe BCC mailto link for all provided emails. */
export function buildBccMailtoHref(emails: string[], subject: string, body: string): string {
  const unique = [...new Set(emails.filter(Boolean))];
  const params = new URLSearchParams({ subject, body });
  if (unique.length > 0) params.set("bcc", unique.join(","));
  return `mailto:?${params.toString().replace(/\+/g, "%20")}`;
}

/**
 * Returns window.localStorage, or null when storage is unavailable.
 * The getter itself throws a SecurityError when storage is blocked (e.g. cookies disabled, sandboxed iframes).
 */
export function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Removes every meal detail this device remembers (receipts and name) without touching server-side signups. */
export function forgetLocalMealData(storage: Storage | null): void {
  if (!storage) return;
  try {
    storage.removeItem(MEAL_SIGNUPS_STORAGE_KEY);
    storage.removeItem(MEAL_NAME_STORAGE_KEY);
  } catch {
    // Ignore private-mode storage restrictions.
  }
}

export function readLocalMealSignups(storage: Storage | null): Record<string, LocalMealSignup[]> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(MEAL_SIGNUPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: Record<string, LocalMealSignup[]> = {};
    for (const [mealId, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      const valid = list.filter(
        (item): item is LocalMealSignup =>
          !!item &&
          typeof item === "object" &&
          typeof (item as LocalMealSignup).signupId === "string" &&
          typeof (item as LocalMealSignup).name === "string" &&
          typeof (item as LocalMealSignup).cancelToken === "string"
      );
      if (valid.length > 0) result[mealId] = valid;
    }
    return result;
  } catch {
    return {};
  }
}

export function writeLocalMealSignups(storage: Storage | null, map: Record<string, LocalMealSignup[]>): void {
  if (!storage) return;
  try {
    if (Object.keys(map).length === 0) storage.removeItem(MEAL_SIGNUPS_STORAGE_KEY);
    else storage.setItem(MEAL_SIGNUPS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private-mode restrictions; signup already succeeded on server.
  }
}

export function readRememberedMealName(storage: Storage | null): string {
  if (!storage) return "";
  try {
    const raw = storage.getItem(MEAL_NAME_STORAGE_KEY);
    return typeof raw === "string" ? normalizeMealName(raw).slice(0, MEAL_NAME_MAX) : "";
  } catch {
    return "";
  }
}

export function writeRememberedMealName(storage: Storage | null, name: string): void {
  if (!storage) return;
  try {
    const cleaned = normalizeMealName(name).slice(0, MEAL_NAME_MAX);
    if (cleaned) storage.setItem(MEAL_NAME_STORAGE_KEY, cleaned);
  } catch {
    // Ignore private-mode storage restrictions.
  }
}

/**
 * Keeps only receipts the server confirmed as still active (staff removal, clearing, deleted or past meals prune them).
 * Receipts that were not part of the check (e.g. created after it) are kept untouched.
 */
export function pruneLocalMealSignups(
  map: Record<string, LocalMealSignup[]>,
  checkedSignupIds: ReadonlySet<string>,
  activeSignupIds: ReadonlySet<string>
): Record<string, LocalMealSignup[]> {
  const result: Record<string, LocalMealSignup[]> = {};
  for (const [mealId, list] of Object.entries(map)) {
    const kept = list.filter((item) => !checkedSignupIds.has(item.signupId) || activeSignupIds.has(item.signupId));
    if (kept.length > 0) result[mealId] = kept;
  }
  return result;
}
