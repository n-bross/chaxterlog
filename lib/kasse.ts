// Getränkekasse on the counting screen: prices, Pfand split and change, all in cents.

export const DRINKS = {
  all: { label: "Getränk", price: 100 },
  water: { label: "Wasser", price: 50 },
} as const;
export type Drink = keyof typeof DRINKS;

/** Default Pfand per drink. It is handed back with the bottle, so it never counts as till money. Set in Konto. */
export const PFAND = 50;
export const MAX_PFAND = 5_00;
/** Default change money left in the till; the evening count subtracts it. */
export const FLOAT = 50_00;
export const MAX_FLOAT = 500_00;
/** Most money a closing count can report. */
export const MAX_COUNTED = 10_000_00;
export const DEFAULT_SETTINGS = { pfand: PFAND, float: FLOAT };
export type KasseSettings = typeof DEFAULT_SETTINGS;

/** Coin keys: loose amounts for the till (snacks and the like), and the pad for the customer's money. */
export const COINS = [5, 10, 20, 50, 100, 200] as const;
/** The Gegeben pad also takes notes. */
export const GIVEN_KEYS = [...COINS, 500, 1000, 2000, 5000] as const;
/** Notes and coins used to give change, largest first. */
const CHANGE_COINS = [2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

/** Most drinks of one kind in a single booking; guards against stuck keys. */
export const MAX_DRINKS = 50;
/** Most money a customer can hand over in one booking. */
export const MAX_GIVEN = 100_00;
/** Most loose coin amounts (no Pfand) in one booking. */
export const MAX_EXTRA = 100_00;

/** Device setting: show the Kasse below the counting buttons. Kept apart from the visit storage prefix. */
export const KASSE_VISIBLE_KEY = "chaxterlog-setting:kasse-visible";
export const KASSE_SETTING_EVENT = "chaxterlog:kasse-setting";

/** extras: each tapped coin amount, so the last one can be taken back. */
export type Cart = { all: number; water: number; extras: number[]; given: number };
export const extraTotal = (cart: Pick<Cart, "extras">) => cart.extras.reduce((sum, cents) => sum + cents, 0);
export type Split = { total: number; kasse: number; pfand: number };

export function split({ all, water, extra = 0 }: { all: number; water: number; extra?: number }, pfandEach: number = PFAND): Split {
  const kasse = all * DRINKS.all.price + water * DRINKS.water.price + extra;
  const pfand = (all + water) * pfandEach;
  return { total: kasse + pfand, kasse, pfand };
}

export function validCounts(all: number, water: number, given?: number, extra = 0) {
  const count = (n: number) => Number.isInteger(n) && n >= 0 && n <= MAX_DRINKS;
  const cents = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
  return count(all) && count(water) && cents(extra, MAX_EXTRA) && all + water + extra > 0 && (given === undefined || cents(given, MAX_GIVEN));
}

/** Coins to hand back, largest first, e.g. [200, 50, 20] for 2,70 €. */
export function changeCoins(cents: number): number[] {
  const out: number[] = [];
  let rest = Math.max(0, Math.round(cents));
  for (const coin of CHANGE_COINS) while (rest >= coin) { out.push(coin); rest -= coin; }
  return out;
}

export function coinLabel(cents: number) {
  return cents >= 100 ? `${cents / 100} €` : `${cents} ct`;
}

/** "2 × 1 €, 50 ct" */
export function coinList(coins: number[]) {
  const groups: [number, number][] = [];
  for (const coin of coins) {
    const last = groups[groups.length - 1];
    if (last && last[0] === coin) last[1]++;
    else groups.push([coin, 1]);
  }
  return groups.map(([coin, n]) => (n > 1 ? `${n} × ${coinLabel(coin)}` : coinLabel(coin))).join(", ");
}

const euroFormat = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export function euro(cents: number) {
  return euroFormat.format(cents / 100);
}

export type ChangeState =
  | { kind: "none" }
  | { kind: "missing"; cents: number }
  | { kind: "exact" }
  | { kind: "change"; cents: number; coins: number[] };

export function changeFor(total: number, given: number): ChangeState {
  if (!given) return { kind: "none" };
  if (given < total) return { kind: "missing", cents: total - given };
  if (given === total) return { kind: "exact" };
  return { kind: "change", cents: given - total, coins: changeCoins(given - total) };
}

export function readKasseVisible(storage: Pick<Storage, "getItem">) {
  try { return storage.getItem(KASSE_VISIBLE_KEY) === "1"; } catch { return false; }
}

/** Device setting: the small "Gegeben" key for entering the customer's money. On unless switched off. */
export const KASSE_GIVEN_KEY = "chaxterlog-setting:kasse-given-off";
export function readGivenEnabled(storage: Pick<Storage, "getItem">) {
  try { return storage.getItem(KASSE_GIVEN_KEY) !== "1"; } catch { return true; }
}

/** "12,50", "12.5", "12 €" → 1250 cents; null for anything else. */
export function parseEuro(input: string): number | null {
  const text = input.replace(/€/g, "").replace(/\s/g, "");
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(/[.,]/);
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/** Evening count: what is in the till minus the change money, compared with what was booked. */
/** `toPfand`: money moved from the Kasse into the Pfandkasse to settle the count (negative: taken out of it). */
export function closingDifference(counted: number, float: number, booked: number, toPfand = 0) {
  const takings = counted - float - toPfand;
  return { takings, difference: takings - booked };
}

export function validSettings({ pfand, float }: KasseSettings) {
  return Number.isInteger(pfand) && pfand >= 0 && pfand <= MAX_PFAND && Number.isInteger(float) && float >= 0 && float <= MAX_FLOAT;
}
