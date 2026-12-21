"use client";
import { convex, waitForConnection } from "@/lib/convex-client";
import { api } from "@/convex/_generated/api";
import { SyncError, synchronize } from "@/lib/sync";
import Link from "next/link";
import { AccordionSection } from "./interior/accordion";
import { LoadingButton } from "./interior/loading-button";
import { FloatingLabelInput } from "./interior/floating-label";
import { PasswordStrength } from "./interior/password-strength";
import TwoFactorCard from "./two-factor-card";
import QrLoginCard from "./qr-login-card";
import ApiTokenCard from "./api-token-card";
import KasseSettingsCard from "./kasse-settings-card";
import ChaxterLogo from "./chaxter-logo";
import { useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { getDevice, renameDevice, type Device } from "@/lib/device";
import { readRecords } from "@/lib/sync-state";
import { STORAGE_PREFIX } from "@/lib/tracking";
import { sendDiagnosticReport } from "@/lib/support";
import LegalLinks from "./legal-links";
import { KASSE_ARRANGE_FLAG } from "@/lib/kasse-layout";
import MusicSettings from "@/components/music-settings";
import { KASSE_GIVEN_KEY, KASSE_SETTING_EVENT, KASSE_VISIBLE_KEY, readGivenEnabled, readKasseVisible } from "@/lib/kasse";

export default function Account({ user }: { user: { username: string; role: string } }) {
  const { data: session } = authClient.useSession();
  const [device, setDevice] = useState<Device | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"device" | "password" | "logout" | null>(null);
  const [newPassword, setNewPassword] = useState("");
  // null: not read yet or storage unavailable, never reported as "all transferred".
  const [localClicks, setLocalClicks] = useState<number | null>(null);
  const [kasseVisible, setKasseVisible] = useState(false);
  const [givenEnabled, setGivenEnabled] = useState(true);

  function toggleGiven(enabled: boolean) {
    try {
      if (enabled) localStorage.removeItem(KASSE_GIVEN_KEY);
      else localStorage.setItem(KASSE_GIVEN_KEY, "1");
      setGivenEnabled(enabled);
      window.dispatchEvent(new Event(KASSE_SETTING_EVENT));
    } catch {
      setMessage("Einstellung konnte nicht gespeichert werden. Browserspeicher nicht verfügbar.");
    }
  }

  function toggleKasse(visible: boolean) {
    try {
      if (visible) localStorage.setItem(KASSE_VISIBLE_KEY, "1");
      else localStorage.removeItem(KASSE_VISIBLE_KEY);
      setKasseVisible(visible);
      window.dispatchEvent(new Event(KASSE_SETTING_EVENT));
    } catch {
      setMessage("Einstellung konnte nicht gespeichert werden. Browserspeicher nicht verfügbar.");
    }
  }

  // Support / Diagnostic state
  const [supportNotes, setSupportNotes] = useState("");
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportMsg, setSupportMsg] = useState("");

  function countLocalClicks() {
    try { setLocalClicks(readRecords(window.localStorage).filter((record) => !record.synced).length); }
    catch { setLocalClicks(null); }
  }

  useEffect(() => {
    try {
      setDevice(getDevice());
    } catch {
      setMessage("Browserspeicher nicht verfügbar.");
    }
    countLocalClicks();
    setKasseVisible(readKasseVisible(window.localStorage));
    setGivenEnabled(readGivenEnabled(window.localStorage));
    // Other tabs change the queue too.
    const storage = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(STORAGE_PREFIX)) countLocalClicks(); };
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, []);

  async function saveDevice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("device");
    setMessage("");
    let savedLocally = false;
    try {
      const value = renameDevice(String(new FormData(event.currentTarget).get("name")));
      setDevice(value);
      savedLocally = true;
      if (!await waitForConnection()) throw new Error("offline");
      await convex.mutation(api.devices.rename, value);
      setMessage("Gerätename gespeichert. Neue Klicks verwenden diesen Namen.");
    } catch {
      setMessage(savedLocally ? "Gerätename lokal gespeichert. Server gerade nicht erreichbar." : "Gerätename konnte nicht gespeichert werden.");
    } finally {
      setBusy(null);
    }
  }

  async function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("password");
    setMessage("");
    const form = event.currentTarget;
    const values = new FormData(form);
    let error: { message?: string } | null;
    try {
      ({ error } = await authClient.changePassword({
        currentPassword: String(values.get("current")),
        newPassword: String(values.get("new")),
        revokeOtherSessions: true,
      }));
    } catch {
      setMessage("Passwort konnte nicht geändert werden. Bitte Verbindung prüfen.");
      return;
    } finally {
      setBusy(null);
    }
    if (error) {
      setMessage(
        error.message?.includes("current password")
          ? "Bisheriges Passwort stimmt nicht."
          : "Passwort konnte nicht geändert werden. Mindestens 10 Zeichen erforderlich."
      );
    } else {
      setMessage("Passwort geändert. Andere Anmeldungen wurden beendet.");
      form.reset();
      setNewPassword("");
    }
  }

  async function logout() {
    setBusy("logout");
    setMessage("");
    try {
      if (!await waitForConnection()) throw new Error("offline");
      const actor = await convex.query(api.auth.currentUser, {});
      const left = await synchronize(localStorage, (records) => convex.mutation(api.visits.upload, { records }), getDevice(), actor?.id);
      if (left) throw new Error("Offene Klicks zuerst synchronisieren.");
      const { error } = await authClient.signOut();
      if (error) throw new Error("logout failed");
      window.location.assign("/login");
    } catch (error) {
      // E.g. clicks of another account: reconnecting would not help, so show that guidance.
      setMessage(error instanceof SyncError ? error.message : "Abmelden benötigt eine Verbindung und vollständig synchronisierte Klicks.");
      setBusy(null);
    } finally {
      countLocalClicks();
    }
  }

  return (
    <main className="manage-screen">
      <header className="manage-header">
        <Link className="back-link" href="/">
          <span className="back-arrow" aria-hidden="true">←</span> Zählung
        </Link>
        <h1>Konto</h1>
        <div className="account-brand">
          <ChaxterLogo priority />
        </div>
      </header>

      {message && (
        <aside className="notification" role="status" aria-live="polite">
          {message}
        </aside>
      )}

      {/* Who is signed in stays visible; everything else folds away. */}
      <section className="account-identity" aria-label="Angemeldet als">
        <span className="account-avatar" aria-hidden="true">{user.username.slice(0, 1)}</span>
        <div className="account-identity-text">
          <span className="meta">Angemeldet als</span>
          <span className="account-username">{user.username}</span>
          <span className="status-pill account-role-pill">{user.role === "admin" ? "Administrator" : "Mitarbeiter"}</span>
          <span className="account-sync-line">{localClicks === null ? "Übertragungsstand unbekannt" : localClicks ? `${localClicks} ${localClicks === 1 ? "Klick wartet" : "Klicks warten"} auf Übertragung` : "Alle Klicks übertragen"}</span>
        </div>
        <div className="account-btn-group">
          {user.role === "admin" && (
            <Link className="primary-button" href="/admin">
              Admin-Bereich
            </Link>
          )}
          <LoadingButton
            className="secondary-button"
            disabled={!!busy}
            busy={busy === "logout"}
            busyLabel="Wird abgemeldet …"
            onClick={logout}
          >
            Abmelden
          </LoadingButton>
        </div>
      </section>

      <Link href="/essen/verwalten" className="manage-events-link meal-shortcut-card">
        <span>
          <strong>Essensplanung &amp; QR-Code</strong>
          <small>Gerichte eintragen, QR-Plakat herunterladen und Anmeldungen sehen</small>
        </span>
        <span aria-hidden="true">→</span>
      </Link>

      <section className="setting-row" aria-label="Getränkekasse">
        <div className="setting-row-text">
          <strong>Getränkekasse anzeigen</strong>
          <small>Unter den U15/Ü15-Knöpfen: Getränke, Pfand, Rückgeld und Buchungen. Gilt nur für dieses Gerät.</small>
        </div>
        <label className="switch">
          <input type="checkbox" role="switch" checked={kasseVisible} onChange={(event) => toggleKasse(event.target.checked)} aria-label="Getränkekasse auf der Zählseite anzeigen" />
          <span aria-hidden="true" />
        </label>
      </section>

      {kasseVisible && (
        <section className="setting-row" aria-label="Gegeben-Knopf">
          <div className="setting-row-text">
            <strong>Gegeben-Knopf in der Kasse</strong>
            <small>Kleiner Knopf neben „Bestätigen“: eintippen, was der Kunde gibt, und Rückgeld sehen. Gilt nur für dieses Gerät.</small>
          </div>
          <label className="switch">
            <input type="checkbox" role="switch" checked={givenEnabled} onChange={(event) => toggleGiven(event.target.checked)} aria-label="Gegeben-Knopf in der Kasse anzeigen" />
            <span aria-hidden="true" />
          </label>
        </section>
      )}

      <Link href="/" className="manage-events-link" onClick={() => { try { sessionStorage.setItem(KASSE_ARRANGE_FLAG, "1"); } catch { /* ignore */ } }}>
        <span>
          <strong>Zählseite anordnen</strong>
          <small>Jeden Knopf verschieben und in der Größe ändern – gilt für dieses Gerät und diese Bildschirmgröße{kasseVisible ? ", mit Kasse" : ", ohne Kasse"}</small>
        </span>
        <span aria-hidden="true">→</span>
      </Link>

      <MusicSettings />

      <AccordionSection title="Pfand & Wechselgeld" description="Pfand pro Getränk und Wechselgeld für den Kassenabschluss" meta="Kasse">
        <KasseSettingsCard admin={user.role === "admin"} />
      </AccordionSection>

      <AccordionSection title="Gerätename ändern" description="Name dieses Browsers in der Statistik festlegen" meta="Gerät">
        {device && (
          <>
            <p className="muted">
              Der Gerätename erscheint im Admin-Bereich und hilft zu erkennen, welches Tablet oder Smartphone gezählt hat.
            </p>
            <form onSubmit={saveDevice}>
              <FloatingLabelInput label="Gerätename" name="name" defaultValue={device.name} required maxLength={40}  />
              <LoadingButton disabled={!!busy} busy={busy === "device"}>
                Gerätenamen speichern
              </LoadingButton>
            </form>
          </>
        )}
      </AccordionSection>

      {user.role !== "admin" && (
        <AccordionSection title="Anmelde-QR-Code" description="Ohne Passwort anmelden, per Kamera" meta="QR">
          {session?.user.twoFactorEnabled ? <p className="muted">2FA ist aktiv. Melde weitere Geräte mit Passwort und Authenticator-Code an.</p> : <QrLoginCard username={user.username} />}
        </AccordionSection>
      )}

      <AccordionSection title="Handy-Widget & Kurzbefehle" description="Per Apple Kurzbefehl oder Android-Widget zählen" meta="API">
        <ApiTokenCard />
      </AccordionSection>

      <AccordionSection title="Zwei-Faktor-Authentifizierung" description="Optional mit einer Authenticator-App absichern" meta="2FA">
        <TwoFactorCard />
      </AccordionSection>

      <AccordionSection title="Passwort ändern" description="Zugang und andere Anmeldungen absichern" meta="Sicherheit">
        <form onSubmit={password}>
          <FloatingLabelInput label="Bisheriges Passwort" name="current" type="password" autoComplete="current-password" required maxLength={128}  />
          <FloatingLabelInput
            label="Neues Passwort"
            name="new"
            type="password"
            value={newPassword}
            onChange={(val) => setNewPassword(val)}
            autoComplete="new-password"
            required
            minLength={10}
            maxLength={128}
          />
          <PasswordStrength value={newPassword} className="mt-1" />
          <LoadingButton disabled={!!busy} busy={busy === "password"}>
            Passwort ändern
          </LoadingButton>
        </form>
      </AccordionSection>

      {/* Support & Problem melden */}
      <AccordionSection
        title="Problem melden / Support"
        description="Diagnosebericht an den Administrator übermitteln"
        meta="Hilfe"
      >
        <p className="muted">
          Übermittelt Systeminformationen (Browser, Gerät, Verbindungsstatus), die heutigen Zählstände und bis zu 20 noch nicht übertragene Klicks (Altersgruppe und Zeitpunkt) direkt an das Admin-Panel, um Störungen schnell zu beheben.
        </p>

        {supportMsg && (
          <p className="notification" role="status">
            {supportMsg}
          </p>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSupportBusy(true);
            setSupportMsg("");
            const sent = supportNotes;
            const res = await sendDiagnosticReport(sent).catch(() => ({ ok: false, error: undefined }));
            setSupportBusy(false);
            if (res.ok) {
              setSupportMsg("Diagnosebericht erfolgreich gesendet. Der Administrator sieht die Meldung.");
              // Keep text typed while the report was being sent.
              setSupportNotes((current) => current === sent ? "" : current);
            } else {
              setSupportMsg(res.error || "Konnte Diagnosebericht nicht senden.");
            }
          }}
        >
          <label htmlFor="support-notes">
            Problembeschreibung (optional)
            <textarea
              id="support-notes"
              rows={4}
              value={supportNotes}
              onChange={(event) => setSupportNotes(event.target.value)}
              maxLength={500}
              placeholder="Was ist passiert? Wann? Auf welchem Gerät?"
            />
          </label>
          <LoadingButton
            className="secondary-button"
            disabled={supportBusy}
            busy={supportBusy}
          >
            Diagnosebericht senden
          </LoadingButton>
        </form>
      </AccordionSection>
      <LegalLinks />
    </main>
  );
}
