"use client";
import { useEffect, useRef, useState } from "react";
import {
  boxFromRect, ITEM_LABELS, itemsFor, KASSE_ARRANGE_EVENT, KASSE_ARRANGE_FLAG, KASSE_LAYOUT_EVENT, KASSE_LAYOUTS_KEY,
  layoutKey, moveBox, overlapping, pitch, readLayouts, resizeBox, type Box, type Canvas, type FreeLayout, type ItemKey,
} from "@/lib/kasse-layout";

/** The saved layout for the current screen size (with or without the till), or null for the automatic layout. */
export function useFreeLayout(kasse: boolean) {
  const [state, setState] = useState<{ key: string; layout: FreeLayout | null }>({ key: "", layout: null });
  useEffect(() => {
    const read = () => {
      const key = layoutKey(kasse, window.innerWidth, window.innerHeight);
      setState({ key, layout: readLayouts(localStorage)[key] ?? null });
    };
    read();
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === KASSE_LAYOUTS_KEY) read(); };
    window.addEventListener("resize", read);
    window.addEventListener("storage", onStorage);
    window.addEventListener(KASSE_LAYOUT_EVENT, read);
    return () => { window.removeEventListener("resize", read); window.removeEventListener("storage", onStorage); window.removeEventListener(KASSE_LAYOUT_EVENT, read); };
  }, [kasse]);
  return state;
}

export function saveFreeLayout(key: string, layout: FreeLayout | null) {
  try {
    const all = readLayouts(localStorage);
    if (layout) all[key] = layout;
    else delete all[key];
    localStorage.setItem(KASSE_LAYOUTS_KEY, JSON.stringify(all));
  } catch { /* storage blocked: the layout just doesn't persist */ }
  window.dispatchEvent(new Event(KASSE_LAYOUT_EVENT));
}

/** Grid placement for one item (row 1 is the header). */
export function placeStyle(box: Box): React.CSSProperties {
  return { gridColumn: `${box.x + 1} / span ${box.w}`, gridRow: `${box.y + 2} / span ${box.h}` };
}

/** CSS variables on the count screen that place every item (read by the [data-fl] rules in globals.css). */
export function layoutVars(layout: FreeLayout): React.CSSProperties {
  const vars: Record<string, string> = {};
  for (const [item, box] of Object.entries(layout) as [ItemKey, Box][]) {
    vars[`--fl-${item}-c`] = `${box.x + 1} / span ${box.w}`;
    vars[`--fl-${item}-r`] = `${box.y + 2} / span ${box.h}`;
  }
  return vars as React.CSSProperties;
}

// Shared by every component on the page, so the one-shot flag from the account page reaches all of them.
let arrangingNow = false;

/** Whether the count screen is in arranging mode. */
export function useKasseArranging() {
  const [arranging, setLocal] = useState(false);
  useEffect(() => {
    try {
      if (sessionStorage.getItem(KASSE_ARRANGE_FLAG) === "1") { sessionStorage.removeItem(KASSE_ARRANGE_FLAG); arrangingNow = true; }
    } catch { /* ignore */ }
    setLocal(arrangingNow);
    const onChange = () => setLocal(arrangingNow);
    window.addEventListener(KASSE_ARRANGE_EVENT, onChange);
    return () => window.removeEventListener(KASSE_ARRANGE_EVENT, onChange);
  }, []);
  return arranging;
}

export function setArranging(on: boolean) {
  arrangingNow = on;
  window.dispatchEvent(new Event(KASSE_ARRANGE_EVENT));
}

/** The area below the header that the grid fills, measured on the count screen. */
function measureCanvas(main: HTMLElement): Canvas {
  const style = getComputedStyle(main);
  const rect = main.getBoundingClientRect();
  const header = main.querySelector<HTMLElement>(".count-header")?.getBoundingClientRect();
  const gap = 8;
  const left = rect.left + parseFloat(style.paddingLeft);
  const right = rect.right - parseFloat(style.paddingRight);
  const top = (header?.bottom ?? rect.top) + gap;
  const bottom = rect.bottom - parseFloat(style.paddingBottom);
  return { left, top, width: right - left, height: bottom - top, gap };
}

/** Snaps where everything sits right now (automatic layout) to the grid. */
export function snapshotLayout(main: HTMLElement, key: string): FreeLayout {
  const canvas = measureCanvas(main);
  const next: FreeLayout = {};
  for (const item of itemsFor(key)) {
    const element = main.querySelector<HTMLElement>(`[data-fl="${item}"]`);
    next[item] = element ? boxFromRect(element.getBoundingClientRect(), canvas) : { x: 0, y: 0, w: 4, h: 4 };
  }
  return next;
}

/**
 * Arranging mode: a frame over every key and the receipt. Drag a frame to move it,
 * its corner to resize it; both snap to the grid and are saved for this screen size.
 * `shown` is what the page currently renders; `onDraft` updates it live while dragging.
 */
export function FreeArranger({ mainRef, sizeKey: key, shown, onDraft, onReset }: {
  mainRef: React.RefObject<HTMLElement | null>;
  sizeKey: string;
  shown: FreeLayout;
  onDraft: (layout: FreeLayout | null) => void;
  onReset: () => void;
}) {
  const drag = useRef<{ item: ItemKey; mode: "move" | "resize"; x: number; y: number; start: Box; step: { x: number; y: number } } | null>(null);
  const [active, setActive] = useState<ItemKey | null>(null);

  function start(event: React.PointerEvent, item: ItemKey, mode: "move" | "resize") {
    if (!mainRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { item, mode, x: event.clientX, y: event.clientY, start: shown[item]!, step: pitch(measureCanvas(mainRef.current)) };
    setActive(item);
  }
  function move(event: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = Math.round((event.clientX - d.x) / d.step.x);
    const dy = Math.round((event.clientY - d.y) / d.step.y);
    const box = d.mode === "move" ? moveBox(d.start, dx, dy) : resizeBox(d.start, dx, dy);
    const current = shown[d.item]!;
    if (box.x !== current.x || box.y !== current.y || box.w !== current.w || box.h !== current.h) onDraft({ ...shown, [d.item]: box });
  }
  function end() {
    if (drag.current) saveFreeLayout(key, shown);
    drag.current = null;
    setActive(null);
    onDraft(null);
  }
  function nudge(event: React.KeyboardEvent, item: ItemKey) {
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const delta = arrows[event.key];
    if (!delta) return;
    event.preventDefault();
    const box = event.shiftKey ? resizeBox(shown[item]!, delta[0], delta[1]) : moveBox(shown[item]!, delta[0], delta[1]);
    saveFreeLayout(key, { ...shown, [item]: box });
  }

  const overlaps = overlapping(shown);
  return (
    <>
      {itemsFor(key).filter((item) => shown[item]).map((item) => (
        <div
          key={item}
          className="fl-box"
          style={placeStyle(shown[item]!)}
          data-active={active === item || undefined}
          data-overlap={overlaps.has(item) || undefined}
          role="group"
          tabIndex={0}
          aria-label={`${ITEM_LABELS[item]}: ziehen zum Verschieben, Pfeiltasten verschieben, Umschalt und Pfeiltasten ändern die Größe`}
          onPointerDown={(event) => start(event, item, "move")}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onKeyDown={(event) => nudge(event, item)}
        >
          <span className="fl-label">{ITEM_LABELS[item]}{overlaps.has(item) && " · überlappt"}</span>
          <span className="fl-resize" aria-hidden="true" onPointerDown={(event) => start(event, item, "resize")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
        </div>
      ))}
      <div className="layout-toolbar" role="toolbar" aria-label="Zählseite anordnen">
        <span className="layout-toolbar-hint">
          {overlaps.size > 0 ? "Rot markierte Kästen liegen übereinander – einen davon verschieben oder kleiner ziehen." : <>Kästen ziehen zum Verschieben, Ecke unten rechts für die Größe · gilt für {key.replace("x", " × ")}</>}
        </span>
        <button type="button" onClick={onReset}>Zurücksetzen</button>
        <button type="button" className="layout-toolbar-done" onClick={() => setArranging(false)}>Fertig</button>
      </div>
    </>
  );
}
