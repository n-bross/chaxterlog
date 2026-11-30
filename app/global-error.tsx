"use client";
import "./globals.css";

// Replaces the root layout when it fails itself, e.g. when the session token cannot be read.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="de">
      <body>
        <title>ChaxterLog</title>
        <main className="auth-screen">
          <div className="auth-card">
            <h1>ChaxterLog ist gerade nicht erreichbar</h1>
            <p className="auth-subtitle">Die Anmeldung konnte nicht geprüft werden. Bitte gleich noch einmal versuchen.</p>
            <button type="button" className="primary-button" onClick={() => retry()}>Erneut versuchen</button>
          </div>
        </main>
      </body>
    </html>
  );
}
