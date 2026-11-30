"use client";

import { useMemo } from "react";
import { SegmentedControl } from "./interior/segmented-control";
import type { VisitRecord } from "@/lib/sync-state";
import { dayKey } from "@/lib/tracking";

export type ActivityFilter = "all" | "visits" | "cancelled";

const formatTime = (value: string) =>
  new Date(value).toLocaleTimeString("de-DE", {
    timeZone: "Europe/Berlin",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

// One server page of visits (at most 50). Undo/redo actions have their own view ("Undo & Redo");
// the filter applies to this page only and is kept by the parent across pages.
export default function ActivityLog({
  records,
  range,
  filter,
  onFilterChange,
}: {
  records: VisitRecord[];
  range?: { start: string; end: string } | null;
  filter: ActivityFilter;
  onFilterChange: (filter: ActivityFilter) => void;
}) {
  const items = useMemo(
    () => records
      .filter((record) => { const day = dayKey(new Date(record.timestamp)); return !range || (day >= range.start && day <= range.end); })
      .sort((a, b) => (b.order ?? Date.parse(b.timestamp)) - (a.order ?? Date.parse(a.timestamp)) || b.id.localeCompare(a.id)),
    [records, range],
  );

  const countCancelled = items.filter((item) => item.cancelled).length;
  const filtered = filter === "all" ? items : items.filter((item) => item.cancelled === (filter === "cancelled"));

  return (
    <section className="analytics-panel activity-log-panel" aria-label="Aktivitätsverlauf">
      <div className="analytics-panel-heading">
        <div>
          <h3>Verlauf &amp; Protokoll</h3>
          <p>
            Zählungen, Stornierungen und Wiederherstellungen. Die einzelnen Undo-/Redo-Aktionen stehen unter „Undo &amp; Redo“.
          </p>
        </div>
        <span className="analytics-basis">{filtered.length} {filtered.length === 1 ? "Eintrag" : "Einträge"} auf dieser Seite</span>
      </div>

      <SegmentedControl className="activity-filter-control" label="Verlauf auf dieser Seite filtern" value={filter}
        onValueChange={(value) => onFilterChange(value as ActivityFilter)}
        options={[
          { value: "all", label: `Alle (${items.length})` },
          { value: "visits", label: `Gezählt (${items.length - countCancelled})` },
          { value: "cancelled", label: `Storniert (${countCancelled})` },
        ]} />

      {filtered.length === 0 ? (
        <p className="analytics-note">Keine Einträge für die gewählte Ansicht auf dieser Seite.</p>
      ) : (
        <ol className="activity-timeline">
          {filtered.map((item) => {
            const isU15 = item.group === "u15";
            return (
              <li
                key={item.id}
                className={`activity-timeline-item activity-visit ${item.cancelled ? "is-cancelled" : ""}`}
              >
                <div className="activity-item-header">
                  <div className="activity-badge-wrap">
                    {item.cancelled ? (
                      <span className="activity-badge badge-cancelled">
                        Storniert: {isU15 ? "U15" : "Ü15"}
                      </span>
                    ) : (
                      <span className={`activity-badge badge-${item.group}`}>
                        +1 {isU15 ? "U15" : "Ü15"}
                      </span>
                    )}
                  </div>

                  <div className="activity-time-wrap">
                    <span className="activity-time">{formatTime(item.timestamp)}</span>
                    <span className="activity-date">{formatDate(item.timestamp)}</span>
                  </div>
                </div>

                <div className="activity-body">
                  {item.cancelled && (
                    <p className="activity-explanation text-warning">
                      <strong>Storniert:</strong> Dieser Eintrag wurde storniert.
                    </p>
                  )}

                  {item.redoOf && !item.cancelled && (
                    <p className="activity-explanation text-accent">
                      <strong>Per Redo wiederhergestellt</strong>
                    </p>
                  )}

                  <div className="activity-meta">
                    <span className="activity-user">
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a8 8 0 0 1 16 0v1" /></svg>
                      {item.username || "Benutzer unbekannt"}
                    </span>
                    <span className="activity-device">
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /></svg>
                      {item.deviceName || item.platform || "Gerät nicht erfasst"}
                      {item.deviceName && item.platform && <small> · {item.platform}</small>}
                      {item.deviceId && <small> (ID: {item.deviceId.slice(0, 8)})</small>}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
