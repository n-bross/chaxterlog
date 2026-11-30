"use client";
import Link from "next/link";

// Unexpected failures in a page (e.g. the auth or user lookup); login and access redirects never land here.
export default function RouteError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="auth-screen">
      <div className="auth-card">
        <h1>Seite konnte nicht geladen werden</h1>
        <p className="auth-subtitle">Vermutlich ein vorübergehendes Verbindungs- oder Anmeldeproblem.</p>
        <button type="button" className="primary-button" onClick={() => retry()}>Erneut versuchen</button>
        <Link className="secondary-button auth-link" href="/login">Zur Anmeldung</Link>
      </div>
    </main>
  );
}
