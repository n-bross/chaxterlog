"use client";
import { useEffect, useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";
import QrCode from "./qr-code";
import { MUSIC_SETTING_EVENT, MUSIC_URL_KEY, normalizeMusicUrl, readMusicUrl } from "@/lib/music";

/** Account page: the Music Assistant address for this device; empty switches the music button off. */
export default function MusicSettings() {
  const [input, setInput] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const url = readMusicUrl(localStorage);
    setInput(url ?? "");
  }, []);

  function save(event: React.FormEvent) {
    event.preventDefault();
    const url = normalizeMusicUrl(input);
    if (input.trim() && !url) { setMessage("Bitte eine Adresse wie 192.168.1.13:8095 eingeben."); return; }
    try {
      if (url) localStorage.setItem(MUSIC_URL_KEY, url);
      else localStorage.removeItem(MUSIC_URL_KEY);
      window.dispatchEvent(new Event(MUSIC_SETTING_EVENT));
      setInput(url ?? "");
      setMessage(url ? "Gespeichert. Der Musik-Knopf ist jetzt oben auf der Zählseite." : "Musik ausgeschaltet.");
    } catch {
      setMessage("Einstellung konnte nicht gespeichert werden. Browserspeicher nicht verfügbar.");
    }
  }

  return (
    <section className="setting-row music-setting" aria-label="Musik">
      <div className="setting-row-text">
        <strong>Musik (Music Assistant)</strong>
        <small>Adresse der Music-Assistant-Oberfläche. Dann gibt es oben einen Musik-Knopf; die Musik läuft in einem Fenster über der App weiter. Gilt nur für dieses Gerät.</small>
        <form className="music-setting-form" onSubmit={save}>
          <input inputMode="url" autoComplete="off" spellCheck={false} placeholder="z. B. 192.168.1.13:8095" value={input}
            onChange={(event) => { setInput(event.target.value); setMessage(null); }} aria-label="Adresse von Music Assistant" />
          <button type="submit" className="secondary-button">Speichern</button>
        </form>
        {message && <small role="status">{message}</small>}
        <PartyQr />
      </div>
    </section>
  );
}

/** QR code for the Music Assistant party: visitors scan it and add songs to the queue. */
function PartyQr() {
  const partyUrl = useAction(api.music.partyUrl);
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");

  async function show() {
    setState("loading");
    try { setUrl(await partyUrl({})); setState("idle"); }
    catch (cause) { setError(errorMessage(cause, "Party-Link konnte nicht geladen werden.")); setState("error"); }
  }

  if (url) return (
    <div className="party-qr">
      <QrCode text={url} label="QR-Code für Musikwünsche" />
      <small>Besucher scannen den Code und wünschen sich Songs. Sie landen direkt in der Warteschlange.</small>
      <a href={url} target="_blank" rel="noreferrer" className="party-qr-link">{url.replace(/^https:\/\//, "")}</a>
      <button type="button" className="secondary-button" onClick={() => setUrl(null)}>Ausblenden</button>
    </div>
  );
  return (
    <div className="party-qr">
      <button type="button" className="secondary-button" onClick={show} disabled={state === "loading"}>
        {state === "loading" ? "Wird geladen …" : "Musik-QR für Wünsche anzeigen"}
      </button>
      {state === "error" && <small role="alert">{error}</small>}
    </div>
  );
}
