export const MEAL_TITLE_MAX = 120;
export const MEAL_DESC_MAX = 400;
export const MEAL_NAME_MAX = 60;
export const MAX_SIGNUPS_PER_MEAL = 300;
/** Server-side throttle for anonymous signups: at most this many entries per meal within the window. */
export const PUBLIC_SIGNUP_BURST_MAX = 30;
export const PUBLIC_SIGNUP_BURST_WINDOW_MS = 10 * 60_000;
/** Upper bound for receipts one device may ask the server to verify at once. */
export const MAX_RECEIPT_CHECKS = 100;

export const MEAL_SIGNUPS_STORAGE_KEY = "chaxterlog:meal-signups:v1";
export const MEAL_NAME_STORAGE_KEY = "chaxterlog:meal-name:v1";

export type PublicMeal = {
  id: string;
  date: string; // YYYY-MM-DD (Europe/Berlin)
  title: string;
  description: string;
  closed: boolean;
  signupCount: number;
};

export type StaffMeal = PublicMeal & {
  createdAt: string;
  createdBy: string;
};

export type MealSignup = {
  id: string;
  name: string;
  createdAt: number;
};

export type LocalMealSignup = {
  signupId: string;
  name: string;
  cancelToken: string;
};

/** Collapses whitespace and strips ASCII control characters from a child's entered name. */
export function normalizeMealName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

export function normalizeMealText(raw: string): string {
  return raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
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
