"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";

type Item = { id: string; name: string; artist: string; image: string | null };
type Track = { uri: string; name: string; artist: string; image: string | null; duration: number | null };
type Status = {
  available: boolean; playing: boolean; volume: number | null;
  position: number; duration: number | null; nowPlaying: Item | null; queue: Item[];
};

function errorText(e: unknown) {
  const data = (e as { data?: unknown })?.data;
  if (typeof data === "string") return data;
  return e instanceof Error ? e.message : "Etwas ist schiefgelaufen.";
}
function mmss(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Staff control panel for the Music Assistant party player, built natively so colleagues steer the
 * music (search, queue, skip, volume, remove wishes) without ever seeing the owner's personal Apple
 * Music recommendations. Talks only to the server, which can touch nothing but the party player.
 * Music Assistant actions are not reactive, so the panel polls while it is open.
 */
export default function MusicPanel({ active }: { active: boolean }) {
  const status = useAction(api.music.status);
  const searchTracks = useAction(api.music.search);
  const enqueue = useAction(api.music.enqueue);
  const playPause = useAction(api.music.playPause);
  const next = useAction(api.music.next);
  const previous = useAction(api.music.previous);
  const setVolume = useAction(api.music.setVolume);
  const removeItem = useAction(api.music.removeItem);

  const [state, setState] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pos, setPos] = useState(0);
  const [vol, setVol] = useState(50);
  const volDirty = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const s = await status({});
      setState(s); setError(null); setPos(s.position);
      if (!volDirty.current && typeof s.volume === "number") setVol(s.volume);
    } catch (e) { setError(errorText(e)); }
  }, [status]);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const id = setInterval(() => void refresh(), 5000);
    return () => clearInterval(id);
  }, [active, refresh]);

  // Smooth progress between polls.
  useEffect(() => {
    if (!active || !state?.playing) return;
    const id = setInterval(() => setPos((p) => p + 1), 1000);
    return () => clearInterval(id);
  }, [active, state?.playing]);

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); await refresh(); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }, [refresh]);

  // Debounced track search.
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(() => {
      searchTracks({ query: q }).then(
        (r) => { if (!cancelled) setResults(r); },
        () => { if (!cancelled) setResults([]); },
      ).finally(() => { if (!cancelled) setSearching(false); });
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, searchTracks]);

  const commitVolume = useCallback(() => {
    const level = vol;
    volDirty.current = false;
    void run(() => setVolume({ level }));
  }, [vol, run, setVolume]);

  const now = state?.nowPlaying ?? null;
  const duration = state?.duration ?? null;

  return (
    <div className="music-ctrl">
      {!state && !error && <p className="music-ctrl-hint">Musik wird geladen …</p>}

      {state && !state.available && (
        <p className="music-ctrl-offline">
          Gerade spielt kein Gerät. Öffne Music Assistant oben über „Im neuen Tab“ auf dem Abspielgerät
          und wähle dort „Dieses Gerät“ – dann kannst du hier steuern.
        </p>
      )}

      {state && (
        <>
          <div className="music-now">
            {now?.image
              ? <img className="music-now-art" src={now.image} alt="" />
              : <div className="music-now-art music-now-art-empty" aria-hidden="true" />}
            <div className="music-now-text">
              <strong>{now?.name ?? "Nichts ausgewählt"}</strong>
              <span>{now?.artist || (now ? "" : "Suche unten einen Titel für die Warteschlange")}</span>
            </div>
          </div>

          {now && duration ? (
            <div className="music-progress">
              <span>{mmss(pos)}</span>
              <div className="music-progress-track"><div style={{ width: `${Math.min(100, (pos / duration) * 100)}%` }} /></div>
              <span>{mmss(duration)}</span>
            </div>
          ) : null}

          <div className="music-transport">
            <button type="button" onClick={() => run(() => previous({}))} disabled={busy || !state.available} aria-label="Vorheriges Lied">
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M7 6h2v12H7zM20 6v12l-9-6z" /></svg>
            </button>
            <button type="button" className="music-transport-main" onClick={() => run(() => playPause({}))} disabled={busy || !state.available} aria-label={state.playing ? "Pause" : "Abspielen"}>
              {state.playing
                ? <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
                : <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>}
            </button>
            <button type="button" onClick={() => run(() => next({}))} disabled={busy || !state.available} aria-label="Nächstes Lied">
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M15 6h2v12h-2zM4 6l9 6-9 6z" /></svg>
            </button>
          </div>

          <label className="music-volume">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5 6 9H3v6h3l5 4zM16 9a4 4 0 0 1 0 6" /></svg>
            <input
              type="range" min={0} max={100} value={vol} disabled={!state.available}
              onChange={(e) => { volDirty.current = true; setVol(Number(e.target.value)); }}
              onPointerUp={commitVolume} onTouchEnd={commitVolume} onKeyUp={commitVolume}
              aria-label="Lautstärke"
            />
            <span>{vol}%</span>
          </label>

          <div className="music-search">
            <input
              type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Titel oder Künstler suchen …" aria-label="Musik suchen"
            />
          </div>

          {error && <p className="music-ctrl-error">{error}</p>}

          {query.trim().length >= 2 ? (
            <div className="music-list" aria-label="Suchergebnisse">
              {searching && results.length === 0 && <p className="music-ctrl-hint">Wird gesucht …</p>}
              {!searching && results.length === 0 && <p className="music-ctrl-hint">Nichts gefunden.</p>}
              {results.map((t) => (
                <div key={t.uri} className="music-row">
                  {t.image ? <img className="music-row-art" src={t.image} alt="" /> : <div className="music-row-art music-now-art-empty" aria-hidden="true" />}
                  <div className="music-row-text"><strong>{t.name}</strong><span>{t.artist}</span></div>
                  <button type="button" className="music-row-add" disabled={busy} onClick={() => run(async () => { await enqueue({ uri: t.uri }); setQuery(""); })} aria-label={`${t.name} zur Warteschlange`}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="music-list" aria-label="Warteschlange">
              <p className="music-list-head">Als Nächstes</p>
              {state.queue.length === 0 && <p className="music-ctrl-hint">Die Warteschlange ist leer.</p>}
              {state.queue.map((item) => (
                <div key={item.id} className="music-row">
                  {item.image ? <img className="music-row-art" src={item.image} alt="" /> : <div className="music-row-art music-now-art-empty" aria-hidden="true" />}
                  <div className="music-row-text"><strong>{item.name}</strong><span>{item.artist}</span></div>
                  <button type="button" className="music-row-remove" disabled={busy} onClick={() => run(() => removeItem({ id: item.id }))} aria-label={`${item.name} entfernen`}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      <details className="music-help">
        <summary>Bluetooth-Box am Tablet verbinden</summary>
        <ol>
          <li>Box einschalten und in den Kopplungsmodus bringen (meist eine Taste halten, bis sie blinkt).</li>
          <li>Am Tablet <strong>Einstellungen → Verbundene Geräte → Bluetooth</strong> öffnen, <strong>„Neues Gerät koppeln“</strong> antippen und die Box auswählen. Das ist nur einmal nötig.</li>
          <li>Hier oben <strong>„Im neuen Tab“</strong> öffnen und in Music Assistant als Abspielgerät <strong>„Dieses Gerät“</strong> wählen.</li>
          <li>Einen Titel starten – der Ton kommt jetzt aus der Box.</li>
        </ol>
        <p>Kein Ton? Am Tablet oben die Lautstärke-Taste drücken und prüfen, dass die Box als Ausgabe gewählt ist. Lautstärke geht an der Box selbst und mit dem Regler hier oben.</p>
        <p className="music-help-sub"><strong>Mehrere Boxen?</strong> Das Tablet verbindet sich von selbst mit einer – welche den Ton bekommt, wählst du am Tablet:</p>
        <ul>
          <li>Während die Musik läuft die Leiste von oben herunterziehen und in der Musik-Benachrichtigung auf das <strong>Lautsprecher-/Übertragen-Symbol</strong> tippen, dann die richtige Box wählen.</li>
          <li>Oder unter <strong>Einstellungen → Verbundene Geräte</strong> die anderen Boxen auf <strong>„Trennen“</strong> setzen, damit das Tablet nur die gewünschte nimmt.</li>
        </ul>
      </details>
    </div>
  );
}
