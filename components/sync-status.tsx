import type { SyncState } from "@/lib/use-visit-sync";

const clicks = (n: number) => `${n} ${n === 1 ? "Klick" : "Klicks"}`;
function statusLabel(status: SyncState) {
  switch (status.state) {
    case "conflict": return status.message ?? "Benutzerzugang prüfen";
    case "synced": return "Synchronisiert";
    case "connecting": return "Verbindung wird hergestellt";
    case "pending": return `${status.pending} ${status.pending === 1 ? "Klick wird" : "Klicks werden"} synchronisiert`;
    case "retrying": return `${status.message ?? "Übertragung fehlgeschlagen"} · ${status.pending} lokal gespeichert`;
    default: return `Sync nicht erreichbar${status.pending ? ` · ${clicks(status.pending)} lokal gespeichert` : " · lokaler Stand"}`;
  }
}

export default function SyncStatus({ status }: { status: SyncState }) {
  const label = statusLabel(status);
  // The full label is text inside the live region, so screen readers announce every change.
  return <span className="sync-status" data-state={status.state} role="status" title={label}>
    <span className="sync-dot" aria-hidden="true" />
    <span className="sr-only">{label}</span>
    {status.state === "offline" && <span aria-hidden="true">Offline{status.pending ? ` · ${status.pending} offen` : ""}</span>}
    {status.state === "conflict" && <span aria-hidden="true">Zugang prüfen</span>}
    {status.state === "pending" && <span aria-hidden="true">{status.pending} offen</span>}
    {status.state === "retrying" && <span aria-hidden="true">Neuer Versuch · {status.pending} offen</span>}
  </span>;
}
