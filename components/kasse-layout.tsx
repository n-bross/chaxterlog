"use client";
import { useEffect, useState } from "react";
import { cleanLayout, DEFAULT_LAYOUT, KASSE_ARRANGE_EVENT, KASSE_ARRANGE_FLAG, KASSE_LAYOUT_EVENT, KASSE_LAYOUT_KEY, readLayout, type KasseLayout } from "@/lib/kasse-layout";

/** The device's arrangement, kept in step across components and tabs. */
export function useKasseLayout() {
  const [layout, setLayout] = useState<KasseLayout>(DEFAULT_LAYOUT);
  useEffect(() => {
    const read = () => setLayout(readLayout(localStorage));
    read();
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === KASSE_LAYOUT_KEY) read(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener(KASSE_LAYOUT_EVENT, read);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(KASSE_LAYOUT_EVENT, read); };
  }, []);
  return layout;
}

export function saveLayout(next: Partial<KasseLayout> | null) {
  try {
    if (next === null) localStorage.removeItem(KASSE_LAYOUT_KEY);
    else localStorage.setItem(KASSE_LAYOUT_KEY, JSON.stringify(cleanLayout({ ...readLayout(localStorage), ...next })));
  } catch { /* storage blocked: the layout just doesn't persist */ }
  window.dispatchEvent(new Event(KASSE_LAYOUT_EVENT));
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

/**
 * A grip to drag a border between two areas. `onMove` gets the pointer position;
 * arrow keys nudge the value by 2 so it also works without a pointer.
 */
export function LayoutHandle({ axis, className, label, value, onMove, onNudge }: {
  axis: "x" | "y";
  className: string;
  label: string;
  value: number;
  onMove: (point: { x: number; y: number }) => void;
  onNudge: (delta: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      className={`layout-handle ${className}`}
      data-axis={axis}
      data-dragging={dragging || undefined}
      onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); }}
      onPointerMove={(event) => { if (dragging) onMove({ x: event.clientX, y: event.clientY }); }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onKeyDown={(event) => {
        const back = axis === "x" ? "ArrowLeft" : "ArrowUp";
        const forward = axis === "x" ? "ArrowRight" : "ArrowDown";
        if (event.key === back || event.key === forward) { event.preventDefault(); onNudge(event.key === forward ? 2 : -2); }
      }}
    >
      <span aria-hidden="true" />
    </div>
  );
}
