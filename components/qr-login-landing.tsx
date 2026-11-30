"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import ChaxterLogo from "./chaxter-logo";
import { signInWithQr, tokenFromQr } from "@/lib/qr-login";
import { errorMessage } from "@/lib/errors";

// Opened by a phone or tablet camera app: the token sits in the URL fragment and never reaches server logs.
export default function QrLoginLanding() {
  const [error, setError] = useState("");
  // Started once per mount: Strict Mode replays the effect, and the fragment is already gone the second time.
  const attempt = useRef<Promise<void> | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    if (attempt.current === undefined) {
      const token = tokenFromQr(window.location.hash.slice(1));
      history.replaceState(history.state, "", window.location.pathname + window.location.search);
      attempt.current = token ? signInWithQr(token) : null;
    }
    if (!attempt.current) { setError("Dieser Link enthält keinen gültigen QR-Code."); return; }
    attempt.current.then(
      () => { if (active) window.location.assign("/"); },
      (err) => { if (active) setError(errorMessage(err, "Anmeldung fehlgeschlagen.")); },
    );
    return () => { active = false; };
  }, []);
  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="auth-logo-wrap"><ChaxterLogo priority sizes="180px" /></div>
        <h1>{error ? "Anmeldung nicht möglich" : "Anmelden …"}</h1>
        <p className="auth-subtitle">{error ? "" : "Mit QR-Code"}</p>
        {error && <p role="alert" className="error-message">{error}</p>}
        {error && <Link className="primary-button auth-link" href="/login">Mit Passwort anmelden</Link>}
      </div>
    </main>
  );
}
