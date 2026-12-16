import { ConvexError, v } from "convex/values";
import { action, query } from "./_generated/server";
import { requireActor } from "./auth";
import { dayKey } from "../lib/tracking";
import { matchSeasonalOffer, monthFromDay, type SeasonAvailability } from "../lib/season";

export type PriceWatchOffer = {
  id: number;
  chain: string;
  chainName: string;
  title: string;
  brand: string | null;
  priceCents: number | null;
  regularPriceCents: number | null;
  appPriceCents: number | null;
  discountPercent: number | null;
  unitPriceLabel: string | null;
  quantity: string | null;
  validFrom: string | null;
  validTo: string | null;
  distanceKm: number | null;
  storeName: string | null;
  storeCity: string | null;
  mapsUrl: string | null;
  seasonMatch: { itemName: string; itemId: string; availability: SeasonAvailability } | null;
};

type RawGsaOffer = {
  id?: unknown;
  chain?: unknown;
  chain_name?: unknown;
  title?: unknown;
  brand?: unknown;
  price_cents?: unknown;
  regular_price_cents?: unknown;
  app_price_cents?: unknown;
  discount_percent?: unknown;
  base_price?: unknown;
  quantity?: unknown;
  category?: unknown;
  valid_from?: unknown;
  valid_to?: unknown;
  unit_price?: { cents?: unknown; per?: unknown } | null;
  location?: {
    distance_km?: unknown;
    store?: { name?: unknown; city?: unknown; maps_url?: unknown } | null;
  } | null;
};

const DEFAULT_ZIP = "85567"; // Grafing bei München
const DEFAULT_RADIUS_KM = 10;

function formatEuroCents(cents: number): string {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

/** Only HTTPS endpoints may receive the X-API-Key header. */
function isHttpsUrl(raw: string): boolean {
  try {
    return new URL(raw).protocol === "https:";
  } catch {
    return false;
  }
}

function getConfig() {
  const rawBaseUrl = process.env.PRICEWATCH_API_URL?.trim().replace(/\/+$/, "") || "";
  const insecureUrl = Boolean(rawBaseUrl) && !isHttpsUrl(rawBaseUrl);
  const baseUrl = insecureUrl ? "" : rawBaseUrl;
  const apiKey = process.env.PRICEWATCH_API_KEY?.trim() || "";
  const zipRaw = process.env.PRICEWATCH_ZIP?.trim() || DEFAULT_ZIP;
  const zip = /^\d{5}$/.test(zipRaw) ? zipRaw : DEFAULT_ZIP;
  const radiusParsed = Number(process.env.PRICEWATCH_RADIUS_KM ?? DEFAULT_RADIUS_KM);
  const radiusKm = Number.isFinite(radiusParsed) && radiusParsed > 0 && radiusParsed <= 100 ? radiusParsed : DEFAULT_RADIUS_KM;
  const webUrl = process.env.PRICEWATCH_WEB_URL?.trim().replace(/\/+$/, "") || (baseUrl ? `${baseUrl}/suche` : "");
  return { baseUrl, apiKey, zip, radiusKm, webUrl, insecureUrl, configured: Boolean(baseUrl && apiKey) };
}

function mapOffer(raw: RawGsaOffer, month: number): PriceWatchOffer | null {
  if (typeof raw.id !== "number" || typeof raw.title !== "string" || typeof raw.chain !== "string") return null;
  const unitCents = typeof raw.unit_price?.cents === "number" ? raw.unit_price.cents : null;
  const unitPer = typeof raw.unit_price?.per === "string" ? raw.unit_price.per : null;
  const unitPriceLabel =
    unitCents !== null && unitPer
      ? `${formatEuroCents(unitCents)} / ${unitPer}`
      : typeof raw.base_price === "string" && raw.base_price.trim()
        ? raw.base_price.trim()
        : null;

  const category = typeof raw.category === "string" ? raw.category : null;
  return {
    id: raw.id,
    chain: raw.chain,
    chainName: typeof raw.chain_name === "string" && raw.chain_name ? raw.chain_name : raw.chain,
    title: raw.title,
    brand: typeof raw.brand === "string" && raw.brand.trim() ? raw.brand.trim() : null,
    priceCents: typeof raw.price_cents === "number" ? raw.price_cents : null,
    regularPriceCents: typeof raw.regular_price_cents === "number" ? raw.regular_price_cents : null,
    appPriceCents: typeof raw.app_price_cents === "number" ? raw.app_price_cents : null,
    discountPercent: typeof raw.discount_percent === "number" ? raw.discount_percent : null,
    unitPriceLabel,
    quantity: typeof raw.quantity === "string" && raw.quantity.trim() ? raw.quantity.trim() : null,
    validFrom: typeof raw.valid_from === "string" ? raw.valid_from : null,
    validTo: typeof raw.valid_to === "string" ? raw.valid_to : null,
    distanceKm: typeof raw.location?.distance_km === "number" ? raw.location.distance_km : null,
    storeName: typeof raw.location?.store?.name === "string" ? raw.location.store.name : null,
    storeCity: typeof raw.location?.store?.city === "string" ? raw.location.store.city : null,
    mapsUrl: typeof raw.location?.store?.maps_url === "string" ? raw.location.store.maps_url : null,
    seasonMatch: matchSeasonalOffer(raw.title, month, category),
  };
}

/**
 * Staff query: reports whether the PriceWatch / GSA API connection is configured on this deployment.
 */
export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireActor(ctx);
    const cfg = getConfig();
    return {
      configured: cfg.configured,
      defaultZip: cfg.zip,
      defaultRadiusKm: cfg.radiusKm,
      webUrl: cfg.webUrl || null,
    };
  },
});

/**
 * Staff action: queries current supermarket offers from the user's PriceWatch / GSA API (/v1/offers),
 * enriched with regional seasonal availability for the selected month.
 */
export const offers = action({
  args: {
    q: v.optional(v.string()),
    zip: v.optional(v.string()),
    radiusKm: v.optional(v.number()),
    sort: v.optional(v.union(v.literal("discount"), v.literal("price"), v.literal("unit_price"), v.literal("chain"))),
    seasonalOnly: v.optional(v.boolean()),
    month: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    items: PriceWatchOffer[];
    placeName: string | null;
    zip: string;
    radiusKm: number;
    month: number;
  }> => {
    await requireActor(ctx);
    const cfg = getConfig();
    if (cfg.insecureUrl) {
      throw new ConvexError("PRICEWATCH_API_URL muss mit https:// beginnen, damit der API-Key nicht unverschlüsselt übertragen wird.");
    }
    if (!cfg.configured) {
      throw new ConvexError(
        "PriceWatch (GSA-API) ist noch nicht verbunden. Bitte PRICEWATCH_API_URL und PRICEWATCH_API_KEY in Convex hinterlegen."
      );
    }

    const zip = args.zip && /^\d{5}$/.test(args.zip.trim()) ? args.zip.trim() : cfg.zip;
    const radiusKm =
      args.radiusKm !== undefined && Number.isFinite(args.radiusKm) && args.radiusKm > 0 && args.radiusKm <= 100
        ? args.radiusKm
        : cfg.radiusKm;
    const month =
      args.month !== undefined && Number.isInteger(args.month) && args.month >= 1 && args.month <= 12
        ? args.month
        : monthFromDay(dayKey());
    const seasonalOnly = Boolean(args.seasonalOnly);
    const requestedLimit = Math.min(Math.max(args.limit ?? 40, 1), 60);
    // Fetch a wider window when filtering client-side for seasonal produce deals.
    const apiLimit = seasonalOnly && !args.q?.trim() ? 200 : requestedLimit;

    const params = new URLSearchParams({
      zip,
      radius_km: String(radiusKm),
      sort: args.sort ?? "discount",
      limit: String(apiLimit),
    });
    const queryText = (args.q ?? "").trim().slice(0, 80);
    if (queryText) params.set("q", queryText);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    let response: Response;
    try {
      response = await fetch(`${cfg.baseUrl}/v1/offers?${params.toString()}`, {
        method: "GET",
        headers: {
          "X-API-Key": cfg.apiKey,
          Accept: "application/json",
        },
        signal: controller.signal,
        // Never let a redirect forward the X-API-Key header to another origin.
        redirect: "error",
      });
    } catch {
      throw new ConvexError(
        "PriceWatch-Server nicht erreichbar. Prüfe, ob die GSA-API öffentlich über HTTPS erreichbar ist."
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401 || response.status === 403) {
      throw new ConvexError("PriceWatch API-Key wurde abgewiesen. Bitte PRICEWATCH_API_KEY in Convex prüfen.");
    }
    if (!response.ok) {
      throw new ConvexError(`PriceWatch meldet Fehler ${response.status}. Bitte später erneut versuchen.`);
    }

    const data = (await response.json()) as {
      items?: unknown;
      place?: { place?: unknown } | null;
    };
    const rawItems = Array.isArray(data.items) ? (data.items as RawGsaOffer[]) : [];
    let mapped = rawItems
      .map((item) => mapOffer(item, month))
      .filter((item): item is PriceWatchOffer => item !== null);

    if (seasonalOnly) {
      mapped = mapped
        .filter((item) => item.seasonMatch !== null)
        .sort((a, b) => {
          const rankA = a.seasonMatch?.availability === "peak" ? 0 : 1;
          const rankB = b.seasonMatch?.availability === "peak" ? 0 : 1;
          if (rankA !== rankB) return rankA - rankB;
          return (b.discountPercent ?? 0) - (a.discountPercent ?? 0);
        })
        .slice(0, requestedLimit);
    }

    const placeName = typeof data.place?.place === "string" && data.place.place ? data.place.place : null;
    return { items: mapped, placeName, zip, radiusKm, month };
  },
});
