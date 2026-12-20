/**
 * Per-device arrangement of the count screen with the Getränkekasse: which part sits where
 * and how much room each one gets. Stored in localStorage; nothing here touches the server.
 */
export type KasseLayout = {
  /** Share of the height for the U15/Ü15 buttons in percent; 0 = automatic (screen-size rules). */
  split: number;
  /** Width of the key column (coins and drinks) in percent of the till. */
  keys: number;
  /** Height of the coin keys in percent of the key column; the drinks get the rest. */
  coins: number;
  kasseTop: boolean;
  receiptLeft: boolean;
  drinksTop: boolean;
};

export const DEFAULT_LAYOUT: KasseLayout = { split: 0, keys: 55, coins: 62, kasseTop: false, receiptLeft: false, drinksTop: false };
export const LIMITS = { split: [15, 60], keys: [30, 75], coins: [25, 80] } as const;

export const KASSE_LAYOUT_KEY = "chaxterlog-setting:kasse-layout";
export const KASSE_LAYOUT_EVENT = "chaxterlog:kasse-layout";
/** Set by the account page so the count screen opens straight into arranging. */
export const KASSE_ARRANGE_FLAG = "chaxterlog:kasse-arrange";
export const KASSE_ARRANGE_EVENT = "chaxterlog:kasse-arrange";

const clamp = (value: number, [min, max]: readonly [number, number]) => Math.round(Math.min(max, Math.max(min, value)));

/** Brings any stored or dragged value back into range; unknown input falls back to the defaults. */
export function cleanLayout(raw: unknown): KasseLayout {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const number = (key: "split" | "keys" | "coins") => {
    const value = input[key];
    if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LAYOUT[key];
    if (key === "split" && value === 0) return 0;
    return clamp(value, LIMITS[key]);
  };
  const flag = (key: "kasseTop" | "receiptLeft" | "drinksTop") => input[key] === true;
  return { split: number("split"), keys: number("keys"), coins: number("coins"), kasseTop: flag("kasseTop"), receiptLeft: flag("receiptLeft"), drinksTop: flag("drinksTop") };
}

export function readLayout(storage: Pick<Storage, "getItem">): KasseLayout {
  try {
    const text = storage.getItem(KASSE_LAYOUT_KEY);
    return text ? cleanLayout(JSON.parse(text)) : DEFAULT_LAYOUT;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

/** Percent of `size` that `offset` covers, kept inside the limits. */
export function percentAt(offset: number, size: number, limits: readonly [number, number]) {
  if (!(size > 0)) return limits[0];
  return clamp((offset / size) * 100, limits);
}
