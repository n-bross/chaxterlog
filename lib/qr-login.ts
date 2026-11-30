"use client";
import { readRecords } from "./sync-state.ts";

export const QR_LOGIN_PATH = "/login/qr";
export const QR_LOGIN_API = "/api/auth/qr-login";
export const qrUrl = (token: string) => `${window.location.origin}${QR_LOGIN_PATH}#${token}`;

const TOKEN = /^[A-Za-z0-9_-]{6,64}\.[A-Za-z0-9_-]{20,100}$/;

// Accepts the scanned login URL ("<this origin>/login/qr#<token>") or a bare token; other URLs are rejected.
export function tokenFromQr(text: string, origin = window.location.origin): string | null {
  const value = text.trim();
  if (TOKEN.test(value)) return value;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.origin !== origin || url.pathname.replace(/\/$/, "") !== QR_LOGIN_PATH) return null;
  const fragment = url.hash.slice(1);
  return TOKEN.test(fragment) ? fragment : null;
}

export async function signInWithQr(token: string) {
  // Same rule as the password login: open clicks of another person are never re-attributed silently.
  const userId = token.split(".")[0];
  const pending = readRecords(localStorage).filter((record) => !record.synced);
  if (pending.some((record) => (!record.legacy && !record.baseline && record.userId && record.userId !== userId) || record.corrections?.some((c) => c.userId && c.userId !== userId))) {
    throw new Error("Offene Klicks gehören zu einem anderen Benutzer. Bitte zuerst mit diesem Konto anmelden und synchronisieren.");
  }
  let response: Response;
  try {
    response = await fetch(`${QR_LOGIN_API}/sign-in`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
  } catch {
    throw new Error("Keine Verbindung. Bitte Verbindung prüfen und erneut versuchen.");
  }
  if (response.status === 429) throw new Error("Zu viele Anmeldeversuche. Bitte eine Minute warten.");
  if (response.status >= 500) throw new Error("Anmeldung gerade nicht möglich. Bitte gleich erneut versuchen.");
  if (response.status === 403) {
    const body = await response.json().catch(() => null);
    if (body?.message === "Mit aktiver 2FA bitte mit Passwort und Authenticator anmelden.") throw new Error(body.message);
  }
  if (!response.ok) throw new Error("Dieser QR-Code ist ungültig oder abgelaufen. Bitte mit Passwort anmelden und im Konto einen neuen QR-Code erstellen.");
}
