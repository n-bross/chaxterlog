// Getränkekasse on the counting screen: prices, Pfand split and change, all in cents.

export const DRINKS = {
  all: { label: "Getränk", price: 100 },
  water: { label: "Wasser", price: 50 },
} as const;
export type Drink = keyof typeof DRINKS;

/** Pfand per drink. It is handed back with the bottle, so it never counts as till money. */
export const PFAND = 50;

/** Coin keys for the amount the customer handed over. */
export const COINS = [5, 10, 20, 50, 100, 200] as const;
/** Coins used to give change, largest first. */
const CHANGE_COINS = [200, 100, 50, 20, 10, 5, 2, 1] as const;

/** Most drinks of one kind in a single booking; guards against stuck keys. */
export const MAX_DRINKS = 50;
/** Most money a customer can hand over in one booking. */
export const MAX_GIVEN = 100_00;

/** Device setting: show the Kasse below the counting buttons. Kept apart from the visit storage prefix. */
export const KASSE_VISIBLE_KEY = "chaxterlog-setting:kasse-visible";
export const KASSE_SETTING_EVENT = "chaxterlog:kasse-setting";

export type Cart = { all: number; water: number; given: number };
export type Split = { total: number; kasse: number; pfand: number };

export function split({ all, water }: { all: number; water: number }): Split {
  const kasse = all * DRINKS.all.price + water * DRINKS.water.price;
  const pfand = (all + water) * PFAND;
  return { total: kasse + pfand, kasse, pfand };
}

export function validCounts(all: number, water: number, given?: number) {
  const count = (n: number) => Number.isInteger(n) && n >= 0 && n <= MAX_DRINKS;
  return count(all) && count(water) && all + water > 0 && (given === undefined || (Number.isInteger(given) && given >= 0 && given <= MAX_GIVEN));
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
