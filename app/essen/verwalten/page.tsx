import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/access";
import ChaxterLogo from "@/components/chaxter-logo";
import LegalLinks from "@/components/legal-links";
import MealsManager from "@/components/meals-manager";

export const metadata: Metadata = {
  title: "Essensplanung · ChaxterLog",
  description: "Gerichte anlegen, QR-Code herunterladen und Essensanmeldungen einsehen.",
  robots: { index: false, follow: false },
};

export default async function Page() {
  await requireUser();
  return (
    <main className="manage-screen meals-manage-screen">
      <header className="manage-header">
        <Link className="back-link" href="/">
          <span className="back-arrow" aria-hidden="true">←</span> Zählung
        </Link>
        <h1>Essensplanung</h1>
        <div className="account-brand">
          <ChaxterLogo priority />
        </div>
      </header>
      <MealsManager />
      <LegalLinks />
    </main>
  );
}
