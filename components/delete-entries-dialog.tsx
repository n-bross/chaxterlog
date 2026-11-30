"use client";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { api } from "@/convex/_generated/api";
import { convex } from "@/lib/convex-client";
import { errorMessage } from "@/lib/errors";
import { dayKey } from "@/lib/tracking";
import { Modal } from "./interior/modal";
import { FloatingLabelInput } from "./interior/floating-label";
import { LoadingButton } from "./interior/loading-button";

type Scope = "day" | "month" | "all";
const SCOPES = [["day", "Ein Tag"], ["month", "Ein Monat"], ["all", "Alle Einträge"]] as const;
const monthLabel = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("de-DE", { timeZone: "UTC", month: "long", year: "numeric" });
const lastDay = (month: string) => {
  const [year, value] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year, value, 0)).getUTCDate()).padStart(2, "0")}`;
};
// The last two years, newest first: enough for correcting a wrong account without a free-text month field.
const recentMonths = () => {
  const date = new Date(`${dayKey().slice(0, 7)}-15T12:00:00Z`);
  return Array.from({ length: 24 }, () => { const month = date.toISOString().slice(0, 7); date.setUTCMonth(date.getUTCMonth() - 1); return month; });
};

export default function DeleteEntriesDialog({ user, onClose, onDone }: {
  user: { id: string; username: string } | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  // The dialog stays mounted; every opened user starts again at the narrowest scope.
  const [session, setSession] = useState(user?.id);
  const [scope, setScope] = useState<Scope>("day");
  const [day, setDay] = useState(() => dayKey());
  const [month, setMonth] = useState(() => dayKey().slice(0, 7));
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (session !== user?.id) {
    setSession(user?.id);
    if (user) { setScope("day"); setDay(dayKey()); setMonth(dayKey().slice(0, 7)); setPassword(""); setError(""); }
  }

  let range: { from: string; to: string }, what: string;
  switch (scope) {
    case "day":
      range = { from: day, to: day };
      what = day ? `am ${new Date(`${day}T12:00:00Z`).toLocaleDateString("de-DE", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })}` : "am gewählten Tag";
      break;
    case "month":
      range = { from: `${month}-01`, to: lastDay(month) };
      what = `im ${monthLabel(month)}`;
      break;
    default:
      range = { from: "2000-01-01", to: "2100-12-31" };
      what = "insgesamt";
  }
  const ready = !!password && (scope !== "day" || !!day);

  // Radio group keyboard pattern: one tab stop, arrow keys move and select.
  function moveScope(event: KeyboardEvent<HTMLButtonElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = (SCOPES.findIndex(([value]) => value === scope) + step + SCOPES.length) % SCOPES.length;
    setScope(SCOPES[index][0]);
    (event.currentTarget.parentElement?.children[index] as HTMLElement | undefined)?.focus();
  }

  function close() {
    if (busy) return;
    setPassword(""); setError(""); onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !ready || busy) return;
    setBusy(true); setError("");
    try {
      const { deleted } = await convex.action(api.admin.deleteEntries, { userId: user.id, ...range, password });
      setPassword("");
      onDone(deleted ? `${deleted} ${deleted === 1 ? "Eintrag" : "Einträge"} von ${user.username} gelöscht.` : `${user.username} hat ${what} keine Einträge.`);
    } catch (err) {
      // Deletion runs in batches: after an unclear failure some entries may already be gone.
      setError(errorMessage(err, "Löschen fehlgeschlagen oder nur teilweise erfolgt. Bitte die verbleibenden Einträge prüfen, bevor du es erneut versuchst."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!user} onClose={close} title={`Einträge von ${user?.username ?? ""} löschen`} maxWidth={460} className="interior-modal" showClose={!busy}
      description="Löscht die Besuche, die dieser Zugang gezählt hat, samt Undo/Redo. Tages-, Monats- und Jahressummen werden angepasst.">
      <form className="modal-form" onSubmit={submit}>
        <div className="scope-choice" role="radiogroup" aria-label="Zeitraum">
          {SCOPES.map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={scope === value} tabIndex={scope === value ? 0 : -1} className="secondary-button btn-small" disabled={busy} onClick={() => setScope(value)} onKeyDown={moveScope}>{label}</button>
          ))}
        </div>
        {scope === "day" && <label>Tag<input type="date" required value={day} max={dayKey()} disabled={busy} onChange={(e) => setDay(e.target.value)} /></label>}
        {scope === "month" && (
          <label>Monat
            <select value={month} disabled={busy} onChange={(e) => setMonth(e.target.value)}>
              {recentMonths().map((value) => <option key={value} value={value}>{monthLabel(value)}</option>)}
            </select>
          </label>
        )}
        <p className="danger-note">Alle Einträge von <strong>{user?.username}</strong> {what} werden endgültig gelöscht. Das lässt sich nicht rückgängig machen.</p>
        <FloatingLabelInput label="Dein Admin-Passwort zur Bestätigung" name="admin-password" type="password" autoComplete="current-password" required value={password} onChange={setPassword} disabled={busy} />
        {error && <p role="alert" className="error-message">{error}</p>}
        <div className="modal-actions">
          <div className="modal-buttons">
            <button type="button" className="secondary-button" onClick={close} disabled={busy}>Abbrechen</button>
            <LoadingButton className="danger-button danger-solid" busy={busy} busyLabel="Wird gelöscht …" disabled={!ready}>Einträge löschen</LoadingButton>
          </div>
        </div>
      </form>
    </Modal>
  );
}
