/**
 * Device setting: address of a Music Assistant web interface (e.g. the Home Assistant
 * add-on at http://192.168.1.13:8095). Its built-in browser player lets the tablet play
 * the music itself, so a Bluetooth speaker paired with the tablet carries it.
 */
export const MUSIC_URL_KEY = "chaxterlog-setting:music-url";
export const MUSIC_SETTING_EVENT = "chaxterlog:music-setting";
export const MUSIC_TOGGLE_EVENT = "chaxterlog:music-toggle";

/** "192.168.1.13:8095" → "http://192.168.1.13:8095/"; null for anything that is not an http(s) address. */
export function normalizeMusicUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function readMusicUrl(storage: Pick<Storage, "getItem">): string | null {
  try { return normalizeMusicUrl(storage.getItem(MUSIC_URL_KEY) ?? ""); } catch { return null; }
}

/** An https page may not frame an http address (mixed content); the browser blocks it. */
export function blockedAsMixedContent(pageProtocol: string, musicUrl: string) {
  return pageProtocol === "https:" && musicUrl.startsWith("http:");
}
