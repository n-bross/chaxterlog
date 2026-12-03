/**
 * Zentrale Angaben für Impressum und Datenschutzerklärung.
 *
 * ⚠️ Vor dem Livegang ALLE {{…}}-Platzhalter ersetzen.
 *    Prüfen mit: npm run check:legal
 *
 * Die App wird von einer Privatperson ehrenamtlich für das
 * Jugendforum Grafing betrieben (kein Verein, kein Gewerbe, keine USt-ID).
 */
export const operator = {
  name: "Leon Nicolas Bross",
  strasse: "Pfarrer-Aigner-Straße 3",
  plzOrt: "85567 Grafing",
  email: "nb@nbross.de",
  /** Optional. Auf `null` setzen, um die Telefonnummer überall auszublenden. */
  telefon: null as string | null,
};

export const LEGAL_STAND = "November 2026";
