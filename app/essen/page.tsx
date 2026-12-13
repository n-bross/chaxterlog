import type { Metadata } from "next";
import MealSignupPublic from "@/components/meal-signup-public";

export const metadata: Metadata = {
  title: "Essen · ChaxterLog",
  description: "Essensanmeldung für das Schülercafé Grafing (Chaxter).",
  robots: { index: false, follow: false },
};

// Öffentlich über den QR-Code erreichbar: ruft bewusst kein requireUser() auf.
export default function Page() {
  return <MealSignupPublic />;
}
