/**
 * Free arrangement of the count screen with the Getränkekasse: every key and the receipt
 * get their own cell range on a COLS × ROWS grid. Saved per device and per screen size
 * (rounded to 50 px), so a tablet in portrait and in landscape each keep their own layout.
 */
export const COLS = 24;
export const ROWS = 24;
/** With the Getränkekasse shown: every key and the receipt. */
export const ITEMS = ["u15", "o15", "coin-5", "coin-10", "coin-20", "coin-50", "coin-100", "coin-200", "all", "water", "receipt"] as const;
/** Without it: the two counting buttons and the Undo/Redo bar. */
export const PLAIN_ITEMS = ["u15", "o15", "actions"] as const;
export type ItemKey = (typeof ITEMS)[number] | (typeof PLAIN_ITEMS)[number];
export type Box = { x: number; y: number; w: number; h: number };
export type FreeLayout = Partial<Record<ItemKey, Box>>;

/** Layouts with and without the till are kept apart: "1300x800" and "plain:1300x800". */
export function layoutKey(kasse: boolean, width: number, height: number) {
  return `${kasse ? "" : "plain:"}${sizeKey(width, height)}`;
}
export function itemsFor(key: string): readonly ItemKey[] {
  return key.startsWith("plain:") ? PLAIN_ITEMS : ITEMS;
}

export const ITEM_LABELS: Record<ItemKey, string> = {
  u15: "U15", o15: "Ü15", "coin-5": "5 ct", "coin-10": "10 ct", "coin-20": "20 ct", "coin-50": "50 ct", "coin-100": "1 €", "coin-200": "2 €",
  all: "Getränk", water: "Wasser", receipt: "Bon", actions: "Undo/Redo",
};

export const KASSE_LAYOUTS_KEY = "chaxterlog-setting:kasse-layouts";
export const KASSE_LAYOUT_EVENT = "chaxterlog:kasse-layout";
/** Set by the account page so the count screen opens straight into arranging. */
export const KASSE_ARRANGE_FLAG = "chaxterlog:kasse-arrange";
export const KASSE_ARRANGE_EVENT = "chaxterlog:kasse-arrange";

const int = (value: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, value)));

/** "1280x800" for the screen size, rounded so small browser-bar changes keep the same layout. */
export function sizeKey(width: number, height: number) {
  return `${Math.round(width / 50) * 50}x${Math.round(height / 50) * 50}`;
}

/** Keeps a box on the grid: at least one cell, never past the edges. */
export function clampBox({ x, y, w, h }: Box): Box {
  const cw = int(w, 1, COLS);
  const ch = int(h, 1, ROWS);
  return { x: int(x, 0, COLS - cw), y: int(y, 0, ROWS - ch), w: cw, h: ch };
}

export function moveBox(box: Box, dx: number, dy: number): Box {
  return clampBox({ ...box, x: box.x + dx, y: box.y + dy });
}

export function resizeBox(box: Box, dw: number, dh: number): Box {
  return clampBox({ ...box, w: Math.min(box.w + dw, COLS - box.x), h: Math.min(box.h + dh, ROWS - box.y) });
}

function cleanBox(raw: unknown): Box | null {
  if (!raw || typeof raw !== "object") return null;
  const { x, y, w, h } = raw as Record<string, unknown>;
  if (![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  return clampBox({ x: x as number, y: y as number, w: w as number, h: h as number });
}

/** A stored layout is used only if every item has a valid box. */
export function cleanLayout(raw: unknown, items: readonly ItemKey[] = ITEMS): FreeLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const out: FreeLayout = {};
  for (const item of items) {
    const box = cleanBox((raw as Record<string, unknown>)[item]);
    if (!box) return null;
    out[item] = box;
  }
  return out;
}

export function readLayouts(storage: Pick<Storage, "getItem">): Record<string, FreeLayout> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KASSE_LAYOUTS_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, FreeLayout> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const layout = cleanLayout(value, itemsFor(key));
      if (/^(plain:)?\d+x\d+$/.test(key) && layout) out[key] = layout;
    }
    return out;
  } catch {
    return {};
  }
}

/** Items whose boxes cover a shared cell (one would hide the other). */
export function overlapping(layout: FreeLayout): Set<ItemKey> {
  const out = new Set<ItemKey>();
  const items = Object.keys(layout) as ItemKey[];
  items.forEach((a, i) => items.slice(i + 1).forEach((b) => {
    const p = layout[a]!;
    const q = layout[b]!;
    if (p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) { out.add(a); out.add(b); }
  }));
  return out;
}

export type Canvas = { left: number; top: number; width: number; height: number; gap: number };

/** Grid step in px: one cell plus one gap. */
export function pitch(canvas: Canvas) {
  return { x: (canvas.width + canvas.gap) / COLS, y: (canvas.height + canvas.gap) / ROWS };
}

/** Snaps an element's on-screen rectangle to the grid, to start from the current automatic layout. */
export function boxFromRect(rect: { left: number; top: number; width: number; height: number }, canvas: Canvas): Box {
  const step = pitch(canvas);
  // Both edges snap to grid lines, so neighbours that touch now still touch afterwards.
  const x = Math.round((rect.left - canvas.left) / step.x);
  const y = Math.round((rect.top - canvas.top) / step.y);
  const right = Math.round((rect.left + rect.width - canvas.left + canvas.gap) / step.x);
  const bottom = Math.round((rect.top + rect.height - canvas.top + canvas.gap) / step.y);
  return clampBox({ x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) });
}
