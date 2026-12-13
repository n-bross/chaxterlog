// Regional seasonal produce calendar for Germany / Bavaria (based on BZfE & Verbraucherzentrale).
// Distinguishes fresh outdoor harvest ("peak" / Hauptsaison) from domestic cold-storage ("storage" / Lagerware).

export type SeasonCategory = "gemuese" | "salat" | "obst";
export type SeasonAvailability = "peak" | "storage";

export type SeasonalItem = {
  id: string;
  name: string;
  category: SeasonCategory;
  /** Query term used when searching supermarket offers in PriceWatch / GSA. */
  searchQuery: string;
  /** Keywords (lowercase) matched against supermarket offer titles. */
  keywords: string[];
  /** Months (1–12) with fresh regional harvest (Freiland / Hauptsaison). */
  peakMonths: number[];
  /** Months (1–12) available as domestic stored produce (Lagerware). */
  storageMonths: number[];
};

export type ActiveSeasonalItem = SeasonalItem & {
  availability: SeasonAvailability;
};

export const MONTH_NAMES_DE = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
] as const;

export const SEASON_CATALOG: readonly SeasonalItem[] = [
  // Gemüse
  { id: "kartoffeln", name: "Kartoffeln", category: "gemuese", searchQuery: "Kartoffeln", keywords: ["kartoffel", "speisekartoffel", "drillinge"], peakMonths: [6, 7, 8, 9, 10], storageMonths: [1, 2, 3, 4, 5, 11, 12] },
  { id: "karotten", name: "Karotten", category: "gemuese", searchQuery: "Karotten", keywords: ["karotte", "möhre", "moehre", "bundmöhren"], peakMonths: [6, 7, 8, 9, 10, 11], storageMonths: [1, 2, 3, 4, 5, 12] },
  { id: "zwiebeln", name: "Zwiebeln", category: "gemuese", searchQuery: "Zwiebeln", keywords: ["zwiebel", "speisezwiebel", "gemüsezwiebel"], peakMonths: [8, 9, 10], storageMonths: [1, 2, 3, 4, 5, 6, 7, 11, 12] },
  { id: "lauch", name: "Lauch", category: "gemuese", searchQuery: "Lauch", keywords: ["lauch", "porree"], peakMonths: [5, 6, 7, 8, 9, 10, 11, 12, 1, 2], storageMonths: [3, 4] },
  { id: "gruenkohl", name: "Grünkohl", category: "gemuese", searchQuery: "Grünkohl", keywords: ["grünkohl", "gruenkohl"], peakMonths: [11, 12, 1, 2], storageMonths: [] },
  { id: "rosenkohl", name: "Rosenkohl", category: "gemuese", searchQuery: "Rosenkohl", keywords: ["rosenkohl"], peakMonths: [10, 11, 12, 1, 2], storageMonths: [] },
  { id: "weisskohl", name: "Weißkohl", category: "gemuese", searchQuery: "Weißkohl", keywords: ["weißkohl", "weisskohl", "spitzkohl", "kraut"], peakMonths: [6, 7, 8, 9, 10, 11], storageMonths: [1, 2, 3, 4, 12] },
  { id: "rotkohl", name: "Rotkohl", category: "gemuese", searchQuery: "Rotkohl", keywords: ["rotkohl", "blaukraut"], peakMonths: [7, 8, 9, 10, 11], storageMonths: [1, 2, 3, 12] },
  { id: "wirsing", name: "Wirsing", category: "gemuese", searchQuery: "Wirsing", keywords: ["wirsing"], peakMonths: [6, 7, 8, 9, 10, 11, 12], storageMonths: [1, 2, 3] },
  { id: "pastinaken", name: "Pastinaken", category: "gemuese", searchQuery: "Pastinaken", keywords: ["pastinake"], peakMonths: [10, 11, 12, 1, 2, 3], storageMonths: [] },
  { id: "rote-bete", name: "Rote Bete", category: "gemuese", searchQuery: "Rote Bete", keywords: ["rote bete", "rote beete"], peakMonths: [7, 8, 9, 10, 11], storageMonths: [1, 2, 3, 12] },
  { id: "sellerie", name: "Knollensellerie", category: "gemuese", searchQuery: "Sellerie", keywords: ["sellerie", "knollensellerie", "staudensellerie"], peakMonths: [7, 8, 9, 10, 11], storageMonths: [1, 2, 3, 12] },
  { id: "kuerbis", name: "Kürbis", category: "gemuese", searchQuery: "Kürbis", keywords: ["kürbis", "kuerbis", "hokkaido", "butternut"], peakMonths: [9, 10, 11], storageMonths: [12, 1] },
  { id: "champignons", name: "Champignons", category: "gemuese", searchQuery: "Champignons", keywords: ["champignon"], peakMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], storageMonths: [] },
  { id: "spinat", name: "Spinat", category: "gemuese", searchQuery: "Spinat", keywords: ["spinat", "blattspinat", "babyspinat"], peakMonths: [4, 5, 6, 9, 10, 11], storageMonths: [] },
  { id: "spargel", name: "Spargel", category: "gemuese", searchQuery: "Spargel", keywords: ["spargel"], peakMonths: [4, 5, 6], storageMonths: [] },
  { id: "kohlrabi", name: "Kohlrabi", category: "gemuese", searchQuery: "Kohlrabi", keywords: ["kohlrabi"], peakMonths: [5, 6, 7, 8, 9, 10], storageMonths: [] },
  { id: "radieschen", name: "Radieschen", category: "gemuese", searchQuery: "Radieschen", keywords: ["radieschen"], peakMonths: [4, 5, 6, 7, 8, 9, 10], storageMonths: [] },
  { id: "blumenkohl", name: "Blumenkohl", category: "gemuese", searchQuery: "Blumenkohl", keywords: ["blumenkohl"], peakMonths: [5, 6, 7, 8, 9, 10], storageMonths: [] },
  { id: "brokkoli", name: "Brokkoli", category: "gemuese", searchQuery: "Brokkoli", keywords: ["brokkoli", "broccoli"], peakMonths: [6, 7, 8, 9, 10], storageMonths: [] },
  { id: "zucchini", name: "Zucchini", category: "gemuese", searchQuery: "Zucchini", keywords: ["zucchini"], peakMonths: [6, 7, 8, 9, 10], storageMonths: [] },
  { id: "gurke", name: "Gurken", category: "gemuese", searchQuery: "Gurke", keywords: ["salatgurke", "minigurke", "landgurke", "gurke"], peakMonths: [6, 7, 8, 9], storageMonths: [] },
  { id: "tomaten", name: "Tomaten", category: "gemuese", searchQuery: "Tomaten", keywords: ["tomate", "rispentomate", "cherrytomate", "strauchtomate"], peakMonths: [7, 8, 9, 10], storageMonths: [] },
  { id: "paprika", name: "Paprika", category: "gemuese", searchQuery: "Paprika", keywords: ["paprika", "spitzpaprika"], peakMonths: [7, 8, 9, 10], storageMonths: [] },
  { id: "aubergine", name: "Aubergine", category: "gemuese", searchQuery: "Aubergine", keywords: ["aubergine"], peakMonths: [7, 8, 9, 10], storageMonths: [] },
  { id: "bohnen", name: "Grüne Bohnen", category: "gemuese", searchQuery: "Buschbohnen", keywords: ["buschbohne", "stangenbohne", "grüne bohne", "prinzessbohne"], peakMonths: [7, 8, 9, 10], storageMonths: [] },
  { id: "erbsen", name: "Erbsen", category: "gemuese", searchQuery: "Erbsen", keywords: ["zuckerschote", "frische erbse", "erbsen"], peakMonths: [6, 7, 8], storageMonths: [] },
  { id: "mais", name: "Zuckermais", category: "gemuese", searchQuery: "Zuckermais", keywords: ["zuckermais", "maiskolben"], peakMonths: [8, 9, 10], storageMonths: [] },
  { id: "fenchel", name: "Fenchel", category: "gemuese", searchQuery: "Fenchel", keywords: ["fenchel"], peakMonths: [6, 7, 8, 9, 10, 11], storageMonths: [] },

  // Salate
  { id: "feldsalat", name: "Feldsalat", category: "salat", searchQuery: "Feldsalat", keywords: ["feldsalat"], peakMonths: [10, 11, 12, 1, 2, 3], storageMonths: [] },
  { id: "chicoree", name: "Chicorée", category: "salat", searchQuery: "Chicoree", keywords: ["chicorée", "chicoree"], peakMonths: [11, 12, 1, 2, 3, 4], storageMonths: [] },
  { id: "rucola", name: "Rucola", category: "salat", searchQuery: "Rucola", keywords: ["rucola"], peakMonths: [5, 6, 7, 8, 9, 10], storageMonths: [] },
  { id: "kopfsalat", name: "Kopf- & Eisbergsalat", category: "salat", searchQuery: "Salat", keywords: ["kopfsalat", "eisbergsalat", "romanaherz", "batavia", "lollo"], peakMonths: [5, 6, 7, 8, 9, 10], storageMonths: [] },

  // Obst
  { id: "aepfel", name: "Äpfel", category: "obst", searchQuery: "Äpfel", keywords: ["apfel", "äpfel", "aepfel", "elstar", "braeburn", "jonagold", "gala", "boskoop"], peakMonths: [8, 9, 10], storageMonths: [1, 2, 3, 4, 5, 11, 12] },
  { id: "birnen", name: "Birnen", category: "obst", searchQuery: "Birnen", keywords: ["birne", "conference", "abate"], peakMonths: [8, 9, 10], storageMonths: [11, 12, 1, 2] },
  { id: "rhabarber", name: "Rhabarber", category: "obst", searchQuery: "Rhabarber", keywords: ["rhabarber"], peakMonths: [4, 5, 6], storageMonths: [] },
  { id: "erdbeeren", name: "Erdbeeren", category: "obst", searchQuery: "Erdbeeren", keywords: ["erdbeere"], peakMonths: [5, 6, 7], storageMonths: [] },
  { id: "kirschen", name: "Kirschen", category: "obst", searchQuery: "Kirschen", keywords: ["süßkirsche", "sauerkirsche", "kirsche"], peakMonths: [6, 7, 8], storageMonths: [] },
  { id: "himbeeren", name: "Himbeeren", category: "obst", searchQuery: "Himbeeren", keywords: ["himbeere"], peakMonths: [6, 7, 8, 9], storageMonths: [] },
  { id: "heidelbeeren", name: "Heidelbeeren", category: "obst", searchQuery: "Heidelbeeren", keywords: ["heidelbeere", "blaubeere"], peakMonths: [7, 8, 9], storageMonths: [] },
  { id: "johannisbeeren", name: "Johannisbeeren", category: "obst", searchQuery: "Johannisbeeren", keywords: ["johannisbeere"], peakMonths: [6, 7, 8], storageMonths: [] },
  { id: "pflaumen", name: "Zwetschgen & Pflaumen", category: "obst", searchQuery: "Zwetschgen", keywords: ["zwetschge", "pflaume", "mirabelle"], peakMonths: [7, 8, 9, 10], storageMonths: [] },
  { id: "trauben", name: "Trauben", category: "obst", searchQuery: "Trauben", keywords: ["tafeltraube", "weintraube", "trauben"], peakMonths: [9, 10], storageMonths: [] },
];

// Exclude non-produce processed products that share a produce name (e.g. "Kartoffelchips", "Apfelsaft").
const NON_PRODUCE_NOISE = [
  "chips", "saft", "nektar", "schorle", "limonade", "sirup", "likör", "likoer", "schnaps", "wein",
  "tee", "joghurt", "pudding", "bonbon", "kaugummi", "gummibär", "marmelade", "konfitüre",
  "ketchup", "soße", "sosse", "sauce", "suppe", "chips", "sticks", "cracker", "shampoo", "duschgel",
  "seife", "creme", "kerze", "futter", "hundefutter", "katzenfutter", "waschmittel",
];

/** Extracts month 1–12 from a YYYY-MM-DD Berlin date string (defaults to current Berlin month). */
export function monthFromDay(dateStr: string): number {
  const m = Number(dateStr.slice(5, 7));
  return Number.isInteger(m) && m >= 1 && m <= 12 ? m : 1;
}

export function monthNameDe(month: number): string {
  return MONTH_NAMES_DE[(month - 1 + 12) % 12] ?? "Januar";
}

/** Returns all seasonal items available in `month` (1–12), peak/fresh harvest first then domestic storage. */
export function seasonalItemsForMonth(month: number): ActiveSeasonalItem[] {
  const peak: ActiveSeasonalItem[] = [];
  const storage: ActiveSeasonalItem[] = [];
  for (const item of SEASON_CATALOG) {
    if (item.peakMonths.includes(month)) {
      peak.push({ ...item, availability: "peak" });
    } else if (item.storageMonths.includes(month)) {
      storage.push({ ...item, availability: "storage" });
    }
  }
  return [...peak, ...storage];
}

/**
 * Checks whether a supermarket offer title matches a produce item in season during `month`.
 * Filters out obvious processed/non-produce items (like "Kartoffelchips" or "Apfelschorle").
 */
export function matchSeasonalOffer(
  title: string,
  month: number,
  category?: string | null
): { itemName: string; itemId: string; availability: SeasonAvailability } | null {
  const lower = title.toLowerCase();
  const catLower = (category ?? "").toLowerCase();
  if (NON_PRODUCE_NOISE.some((word) => lower.includes(word))) return null;
  if (catLower && /getränk|süßware|drogerie|tier|alkohol|spirituose/.test(catLower)) return null;

  const active = seasonalItemsForMonth(month);
  for (const item of active) {
    if (item.keywords.some((kw) => lower.includes(kw))) {
      return { itemName: item.name, itemId: item.id, availability: item.availability };
    }
  }
  return null;
}
