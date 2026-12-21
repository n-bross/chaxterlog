"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAction, useConvexAuth } from "convex/react";
import { api } from "@/convex/_generated/api";
import { blockedAsMixedContent, MUSIC_SETTING_EVENT, MUSIC_TOGGLE_EVENT, MUSIC_URL_KEY, readMusicUrl } from "@/lib/music";
import MusicPanel from "./music-panel";

/** Opens or closes the music panel from anywhere (the header button on the count screen). */
export function toggleMusic() {
  window.dispatchEvent(new Event(MUSIC_TOGGLE_EVENT));
}

/** The device's Music Assistant address, kept in step with the account page. */
export function useMusicUrl() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setUrl(readMusicUrl(localStorage));
    read();
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === MUSIC_URL_KEY) read(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener(MUSIC_SETTING_EVENT, read);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(MUSIC_SETTING_EVENT, read); };
  }, []);
  return url;
}

/**
 * Music Assistant in a panel that slides over the app. Lives in the root layout, and the
 * frame stays loaded once opened, so the music keeps playing while the panel is closed
 * or another page is shown. A small pill brings it back on pages without the header button.
 */
export default function MusicOverlay() {
  const url = useMusicUrl();
  // The count screen has its own header button; the pill would sit on the till there.
  const onCountScreen = usePathname() === "/";
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const [mixed, setMixed] = useState(false);
  // Signed-in colleagues get the native control panel (no personal recommendations) and a sign-in
  // token for the full Music Assistant in a new tab (e.g. to start the player on the tablet), so no
  // second password. Everyone else falls back to Music Assistant itself in the frame.
  const { isAuthenticated } = useConvexAuth();
  const sessionUrl = useAction(api.music.sessionUrl);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!isAuthenticated || !url) { setSignedUrl(null); return; }
    let cancelled = false;
    sessionUrl({}).then((signed) => {
      if (!cancelled && new URL(signed).origin === new URL(url).origin) setSignedUrl(signed);
    }, () => {});
    return () => { cancelled = true; };
  }, [isAuthenticated, url, sessionUrl]);

  useEffect(() => {
    const toggle = () => setOpen((value) => { if (!value) setStarted(true); return !value; });
    window.addEventListener(MUSIC_TOGGLE_EVENT, toggle);
    return () => window.removeEventListener(MUSIC_TOGGLE_EVENT, toggle);
  }, []);
  useEffect(() => {
    if (url) setMixed(blockedAsMixedContent(location.protocol, url));
    else { setOpen(false); setStarted(false); }
  }, [url]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!url) return null;
  return (
    <>
      {started && !open && !onCountScreen && (
        <button type="button" className="music-pill" onClick={() => setOpen(true)} aria-label="Musik öffnen">
          <MusicIcon /> Musik
        </button>
      )}
      <aside className="music-panel" data-open={open || undefined} aria-label="Musik" aria-hidden={!open} inert={!open}>
        <header className="music-panel-head">
          <strong><MusicIcon /> Musik</strong>
          <a href={signedUrl ?? url} target="_blank" rel="noreferrer" className="music-panel-link">Im neuen Tab</a>
          <button type="button" className="music-panel-close" onClick={() => setOpen(false)} aria-label="Musik schließen (spielt weiter)">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </header>
        {isAuthenticated ? (
          <MusicPanel active={open} />
        ) : mixed ? (
          <div className="music-panel-note">
            <strong>Der Browser blockiert diese Adresse hier.</strong>
            <p>ChaxterLog läuft über HTTPS, Music Assistant unter {url} aber nur über HTTP. Music Assistant über HTTPS erreichbar machen (z. B. per Home-Assistant-Fernzugriff) oder „Im neuen Tab“ öffnen.</p>
          </div>
        ) : started && (
          <iframe className="music-frame" src={url} title="Music Assistant" allow="autoplay; encrypted-media; fullscreen; clipboard-write" />
        )}
        <p className="music-panel-foot">Schließen lässt die Musik weiterlaufen. Wiedergabe auf dem Tablet: in Music Assistant den Browser-Player („Dieses Gerät“) wählen; die Bluetooth-Box wird in den Android-Einstellungen gekoppelt.</p>
      </aside>
    </>
  );
}

export function MusicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" />
    </svg>
  );
}
