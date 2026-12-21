"use client";
import { useConvexAuth, useQuery } from "convex/react";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import { convex } from "@/lib/convex-client";
import { errorMessage } from "@/lib/errors";
import { euro, parseEuro, validSettings } from "@/lib/kasse";
import { LoadingButton } from "./interior/loading-button";

const PFAND_PRESETS = [0, 25, 50, 100];
const asInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/** Pfand per drink and the change money in the till. Shared by every device; only admins change them. */
export default function KasseSettingsCard({ admin }: { admin: boolean }) {
  const { isAuthenticated } = useConvexAuth();
  const settings = useQuery(api.kasse.settings, isAuthenticated ? {} : "skip");
  const [pfand, setPfand] = useState("");
  const [float, setFloat] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (settings) { setPfand(asInput(settings.pfand)); setFloat(asInput(settings.float)); }
  }, [settings]);

  const pfandCents = parseEuro(pfand);
  const floatCents = parseEuro(float);
  const valid = pfandCents !== null && floatCents !== null && validSettings({ pfand: pfandCents, float: floatCents });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!valid) return;
    setBusy(true);
    setMessage("");
    try {
      await convex.mutation(api.kasse.saveSettings, { pfand: pfandCents!, float: floatCents! });
      setMessage("Gespeichert. Neue Buchungen rechnen mit diesem Pfand.");
    } catch (err) {
      setMessage(errorMessage(err, "Konnte nicht gespeichert werden."));
    } finally {
      setBusy(false);
    }
  }

  if (!settings) return <p className="muted">Lädt …</p>;
  if (!admin) {
    return <p className="muted">Pfand: <strong>{euro(settings.pfand)}</strong> pro Getränk · Wechselgeld: <strong>{euro(settings.float)}</strong>. Ändern kann das ein Administrator.</p>;
  }
  return (
    <form onSubmit={save} className="kasse-settings">
      <p className="muted">Gilt für alle Geräte. Bereits gebuchte Getränke behalten ihren alten Pfand.</p>
      <label>
        Pfand pro Getränk (€)
        <input inputMode="decimal" autoComplete="off" value={pfand} onChange={(event) => setPfand(event.target.value)} aria-invalid={pfandCents === null || pfandCents > 500} />
      </label>
      <div className="kasse-pfand-presets" role="group" aria-label="Pfand schnell wählen">
        {PFAND_PRESETS.map((cents) => (
          <button key={cents} type="button" className="secondary-button btn-small" aria-pressed={pfandCents === cents} onClick={() => setPfand(asInput(cents))}>
            {cents ? euro(cents) : "Kein Pfand"}
          </button>
        ))}
      </div>
      <label>
        Wechselgeld in der Kasse (€)
        <input inputMode="decimal" autoComplete="off" value={float} onChange={(event) => setFloat(event.target.value)} aria-invalid={floatCents === null || floatCents > 50000} />
      </label>
      {!valid && <p className="error-message">Pfand bis 5 €, Wechselgeld bis 500 €, z. B. 0,50 oder 50,00.</p>}
      <LoadingButton disabled={busy || !valid} busy={busy}>Speichern</LoadingButton>
      {message && <p className="muted" role="status">{message}</p>}
    </form>
  );
}
