"use client";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { euro } from "@/lib/kasse";

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit" });
const diffText = (difference: number) => (difference === 0 ? "stimmt" : `${difference > 0 ? "+" : "−"}${euro(Math.abs(difference))}`);

/** Getränkekasse in the chosen period: takings (without Pfand), Pfand and the evening count per day. Hidden when nothing was booked. */
export default function KasseStatistics({ from, to }: { from: string; to: string }) {
  const { isAuthenticated } = useConvexAuth();
  const rows = useQuery(api.kasse.range, isAuthenticated && from && to ? { from, to } : "skip");
  if (!rows || rows.length === 0) return null;
  const kasse = rows.reduce((sum, row) => sum + row.kasse, 0);
  const pfand = rows.reduce((sum, row) => sum + row.pfand, 0);
  const drinks = rows.reduce((sum, row) => sum + row.drinks, 0);
  const sales = rows.filter((row) => row.bookings > 0);
  const counted = rows.filter((row) => row.difference !== null);
  const off = counted.filter((row) => row.difference !== 0);

  return (
    <section className="kasse-stats" aria-label="Getränkekasse im Zeitraum">
      <div className="analytics-panel-heading">
        <div>
          <h3>Getränkekasse</h3>
          <p>Einnahmen ohne Pfand. Der Abschluss vergleicht das abends gezählte Geld (minus Wechselgeld) mit den Buchungen.</p>
        </div>
      </div>
      <div className="kasse-stats-tiles">
        <div className="kasse-stats-main"><span className="meta">Einnahmen</span><strong>{euro(kasse)}</strong><small>{sales.length > 1 ? `Ø ${euro(Math.round(kasse / sales.length))} pro Verkaufstag` : "\u00a0"}</small></div>
        <div><span className="meta">Pfand</span><strong>{euro(pfand)}</strong><small>in die Pfandkasse</small></div>
        <div><span className="meta">Getränke</span><strong>{drinks}</strong><small>{sales.length} {sales.length === 1 ? "Verkaufstag" : "Verkaufstage"}</small></div>
        <div data-tone={off.length ? "short" : counted.length ? "exact" : undefined}>
          <span className="meta">Abschluss</span>
          <strong>{counted.length ? (off.length ? `${off.length} × Differenz` : "Alles stimmt") : "–"}</strong>
          <small>{counted.length ? `${counted.length} von ${sales.length} Tagen gezählt` : "Noch nicht gezählt"}</small>
        </div>
      </div>
      {rows.length > 1 && (
        <div className="table-scroll">
          <table className="kasse-stats-table">
            <thead><tr><th scope="col">Tag</th><th scope="col">Einnahmen</th><th scope="col">Pfand</th><th scope="col">Getränke</th><th scope="col">Abschluss</th></tr></thead>
            <tbody>
              {[...rows].reverse().map((row) => (
                <tr key={row.day}>
                  <th scope="row">{dayLabel(row.day)}</th>
                  <td>{euro(row.kasse)}</td>
                  <td>{euro(row.pfand)}</td>
                  <td>{row.drinks}</td>
                  <td data-tone={row.difference === null ? undefined : row.difference === 0 ? "exact" : "short"}>{row.difference === null ? "–" : diffText(row.difference)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length === 1 && rows[0].difference !== null && (
        <p className="muted">Abschluss: gezählt {euro(rows[0].counted!)} − {euro(rows[0].float!)} Wechselgeld → {diffText(rows[0].difference)}</p>
      )}
    </section>
  );
}
