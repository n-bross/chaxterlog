"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConvexError } from "convex/values";
import { convex, waitForConnection } from "@/lib/convex-client";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { scriptableWidget } from "@/lib/widget-script";
import { LoadingButton } from "./interior/loading-button";
import { FloatingLabelInput } from "./interior/floating-label";
import { CopyButton } from "./interior/copy-button";

type Token = { id: Id<"apiTokens">; name: string; hint: string; createdAt: number; lastUsedAt: number | null };
const date = (value: number) => new Date(value).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
// A local dev server is unreachable from a phone, so tokens created there talk to Convex directly.
const convexSite = process.env.NEXT_PUBLIC_CONVEX_SITE_URL ?? process.env.NEXT_PUBLIC_CONVEX_URL?.replace(/\.convex\.cloud$/, ".convex.site");
// The bearer token must never go over plain HTTP: without an HTTPS origin no setup instructions are offered.
const apiOrigin = (origin: string) => {
  const chosen = origin.startsWith("http://") && convexSite ? convexSite : origin;
  return chosen.startsWith("https://") ? chosen : null;
};
// Opens the ChaxterLog Android app (android/) with the new token. Naming the package keeps other apps from receiving it.
const androidAppLink = (token: string) => `intent://setup#Intent;scheme=chaxterlog;package=de.nbross.chaxterlog;S.token=${token};end`;
const message = (error: unknown, fallback: string) => error instanceof ConvexError ? String(error.data) : fallback;

export default function ApiTokenCard() {
  const [tokens, setTokens] = useState<Token[] | null>(null);
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [origin, setOrigin] = useState("");
  const [android, setAndroid] = useState(false);

  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(async () => {
    try { setTokens(await convex.query(api.apiTokens.list, {})); setLoadFailed(false); }
    catch { setLoadFailed(true); }
  }, []);
  useEffect(() => { setOrigin(window.location.origin); setAndroid(/Android/i.test(navigator.userAgent)); void load(); }, [load]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Captured now: the field is locked while waiting, so the token gets exactly the submitted name.
    const submitted = name.trim();
    if (!submitted || busy) return;
    setBusy("create"); setError("");
    try {
      if (!await waitForConnection()) throw new Error("offline");
      setCreated(await convex.mutation(api.apiTokens.create, { name: submitted }));
      setName("");
      await load();
    } catch (cause) { setError(message(cause, "Token konnte nicht erstellt werden. Bitte Verbindung prüfen.")); }
    finally { setBusy(null); }
  }

  async function revoke(token: Token) {
    if (!window.confirm(`Token „${token.name}“ löschen? Kurzbefehle und Widgets mit diesem Token funktionieren danach nicht mehr.`)) return;
    setBusy(token.id); setError("");
    try {
      // Offline, Convex would queue the mutation instead of failing, leaving the outcome unclear.
      if (!await waitForConnection()) throw new Error("offline");
      await convex.mutation(api.apiTokens.revoke, { id: token.id });
      // The one-time result must not keep offering a token that no longer works.
      if (created && created.name === token.name && created.token.endsWith(token.hint)) setCreated(null);
      await load();
    } catch (cause) { setError(message(cause, "Token konnte nicht gelöscht werden. Bitte Verbindung prüfen.")); }
    finally { setBusy(null); }
  }

  const site = origin ? apiOrigin(origin) : null;
  const base = `${site}/api/v1`;
  return (
    <div className="api-tokens">
      <p className="muted">
        Mit einem persönlichen Token zählst du per Apple Kurzbefehl, Scriptable-Widget oder der ChaxterLog-App für Android direkt vom Home-Bildschirm.
        Klicks erscheinen unter deinem Namen und dem Gerätenamen des Tokens. Behandle den Token wie ein Passwort.
      </p>

      {created && (
        <div className="api-token-result">
          <p className="qr-hint">Token für „{created.name}“. Jetzt kopieren: Er wird nur dieses eine Mal angezeigt.</p>
          <code className="api-token-value">{created.token}</code>
          <CopyButton value={created.token} label="Token kopieren" />
          {android && <a className="secondary-button" href={androidAppLink(created.token)}>In ChaxterLog-App übernehmen</a>}
          {site ? <>
          <dl className="api-endpoints">
            <dt>Zählen</dt><dd><code>POST {base}/visit</code> mit <code>{"{\"group\":\"u15\"}"}</code> oder <code>{"{\"group\":\"o15\"}"}</code></dd>
            <dt>Rückgängig</dt><dd><code>POST {base}/undo</code> (dein letzter Klick heute)</dd>
            <dt>Zahlen</dt><dd><code>GET {base}/today</code></dd>
            <dt>Anmeldung</dt><dd>Header <code>Authorization: Bearer &lt;Token&gt;</code></dd>
          </dl>
          </> : <p role="alert" className="error-message">Diese Server-Adresse ist nicht per HTTPS erreichbar. Kurzbefehle und Widgets bitte nur mit der HTTPS-Adresse der App einrichten.</p>}
          <div className="button-row">
            {site && <CopyButton value={scriptableWidget(site, created.token)} label="Scriptable-Widget kopieren" />}
            <button type="button" className="secondary-button" onClick={() => setCreated(null)}>Fertig</button>
          </div>
        </div>
      )}

      {tokens && tokens.length > 0 && (
        <ul className="api-token-list">
          {tokens.map((token) => (
            <li key={token.id}>
              <div>
                <strong>{token.name}</strong> <span className="muted">…{token.hint}</span>
                <span className="muted api-token-meta">Erstellt {date(token.createdAt)} · {token.lastUsedAt ? `zuletzt verwendet ${date(token.lastUsedAt)}` : "noch nicht benutzt"}</span>
              </div>
              <LoadingButton className="danger-button" type="button" onClick={() => void revoke(token)} busy={busy === token.id} busyLabel="Wird gelöscht …" disabled={!!busy}>Löschen</LoadingButton>
            </li>
          ))}
        </ul>
      )}
      {loadFailed && (
        <p role="alert" className="error-message">
          Tokens konnten nicht geladen werden. Bitte Verbindung prüfen.{" "}
          <button type="button" className="secondary-button btn-small" onClick={() => void load()}>Erneut laden</button>
        </p>
      )}
      {error && <p role="alert" className="error-message">{error}</p>}

      <form onSubmit={create}>
        <FloatingLabelInput label="Gerät, z. B. „Nicos iPhone“" name="name" required maxLength={40} value={name} onChange={setName} disabled={busy === "create"} />
        <LoadingButton disabled={!!busy} busy={busy === "create"} busyLabel="Wird erstellt …">Token erstellen</LoadingButton>
      </form>
    </div>
  );
}
