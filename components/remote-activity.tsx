"use client";
import { useEffect, useState } from "react";
import { convex } from "@/lib/convex-client";
import { api } from "@/convex/_generated/api";
import type { VisitRecord } from "@/lib/sync-state";
import type { CorrectionEntry } from "@/lib/corrections";
import ActivityLog, { type ActivityFilter } from "./activity-log";
import CorrectionLog from "./correction-log";

// The server caps both log queries at 50 (convex/visits.ts, convex/corrections.ts).
const PAGE_SIZE = 50;
type Kind = "visits" | "corrections";
type Pages = { key: string; cursor: string | null; history: (string | null)[] };

// `refresh` changes after entries were deleted elsewhere, which reloads from the first page.
export default function RemoteActivity({ range, refresh = 0 }: { range: { start: string; end: string } | null; refresh?: number }) {
  const [kind, setKind] = useState<Kind>("visits");
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const from = range?.start ?? "2000-01-01", to = range?.end ?? "2100-12-31";
  // Convex cursors belong to one query: new filters start at page 1 in the same render, never with an old cursor.
  const key = `${from}|${to}|${kind}|${refresh}`;
  const [pages, setPages] = useState<Pages>({ key, cursor: null, history: [] });
  if (pages.key !== key) setPages({ key, cursor: null, history: [] });
  const { cursor, history } = pages.key === key ? pages : { cursor: null, history: [] };
  const [next, setNext] = useState<string | null>(null);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [corrections, setCorrections] = useState<CorrectionEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setBusy(true); setError(""); setNext(null);
    const args = { from, to, paginationOpts: { cursor, numItems: PAGE_SIZE } };
    (async () => {
      try {
        let page: { isDone: boolean; continueCursor: string };
        if (kind === "visits") {
          const result = await convex.query(api.visits.list, args);
          if (active) setVisits(result.page);
          page = result;
        } else {
          const result = await convex.query(api.corrections.list, args);
          if (active) setCorrections(result.page);
          page = result;
        }
        if (active) setNext(page.isDone ? null : page.continueCursor);
      } catch {
        if (active) setError("Protokoll konnte nicht geladen werden.");
      } finally {
        if (active) setBusy(false);
      }
    })();
    return () => { active = false; };
  }, [from, to, kind, cursor, refresh]);

  function content() {
    if (error) return <p role="alert" className="error-message">{error}</p>;
    if (busy) return <p className="analytics-note">Daten werden geladen …</p>;
    if (kind === "visits") return <ActivityLog records={visits} range={range} filter={filter} onFilterChange={setFilter} />;
    return <CorrectionLog entries={corrections} />;
  }

  return <>
    <div className="account-btn-group log-kind-switch"><button className="secondary-button btn-small" onClick={() => setKind("visits")} aria-pressed={kind === "visits"}>Besuche</button><button className="secondary-button btn-small" onClick={() => setKind("corrections")} aria-pressed={kind === "corrections"}>Undo &amp; Redo</button></div>
    {content()}
    <nav className="events-pagination" aria-label="Protokollseiten"><button className="period-arrow" disabled={busy || !history.length} onClick={() => setPages({ key, cursor: history.at(-1) ?? null, history: history.slice(0, -1) })}>←</button><span>Seite {history.length + 1} · bis zu {PAGE_SIZE} Einträge</span><button className="period-arrow" disabled={busy || !next} onClick={() => next && setPages({ key, cursor: next, history: [...history, cursor] })}>→</button></nav>
  </>;
}
