"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAction, useConvexAuth, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { PriceWatchOffer } from "@/convex/priceWatch";
import { dayKey } from "@/lib/tracking";
import { errorMessage } from "@/lib/errors";
import {
  monthFromDay,
  monthNameDe,
  seasonalItemsForMonth,
  type ActiveSeasonalItem,
  type SeasonCategory,
} from "@/lib/season";
import { LoadingButton } from "./interior/loading-button";

type PlanPreset = {
  title: string;
  description?: string;
  seasonal: boolean;
};

function formatCents(cents: number | null): string {
  if (cents === null) return "–";
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

function formatValidTo(sqlDate: string | null): string | null {
  if (!sqlDate || !/^\d{4}-\d{2}-\d{2}$/.test(sqlDate)) return null;
  const d = new Date(`${sqlDate}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return null;
  return `bis ${d.toLocaleDateString("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit" })}`;
}

export default function PriceWatchSeasonPanel({
  onPlanMeal,
}: {
  onPlanMeal: (preset: PlanPreset) => void;
}) {
  const { isAuthenticated } = useConvexAuth();
  const pwStatus = useQuery(api.priceWatch.status, isAuthenticated ? {} : "skip");
  const fetchOffers = useAction(api.priceWatch.offers);

  const [month, setMonth] = useState(() => monthFromDay(dayKey()));
  const [category, setCategory] = useState<"alle" | SeasonCategory>("alle");
  const [selectedItem, setSelectedItem] = useState<ActiveSeasonalItem | null>(null);

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"discount" | "price" | "unit_price" | "chain">("discount");
  const [seasonalOnly, setSeasonalOnly] = useState(true);
  const [offers, setOffers] = useState<PriceWatchOffer[] | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [loadingOffers, setLoadingOffers] = useState(false);
  const [offersError, setOffersError] = useState("");
  const [autoLoaded, setAutoLoaded] = useState(false);

  const allSeasonal = useMemo(() => seasonalItemsForMonth(month), [month]);
  const visibleSeasonal = useMemo(
    () => (category === "alle" ? allSeasonal : allSeasonal.filter((item) => item.category === category)),
    [allSeasonal, category]
  );
  const peakItems = useMemo(() => visibleSeasonal.filter((i) => i.availability === "peak"), [visibleSeasonal]);
  const storageItems = useMemo(() => visibleSeasonal.filter((i) => i.availability === "storage"), [visibleSeasonal]);

  const loadOffers = useCallback(
    async (opts: { q: string; sort: "discount" | "price" | "unit_price" | "chain"; seasonalOnly: boolean; month: number }) => {
      if (!pwStatus?.configured) return;
      setLoadingOffers(true);
      setOffersError("");
      try {
        const res = await fetchOffers({
          q: opts.q.trim() || undefined,
          sort: opts.sort,
          seasonalOnly: opts.seasonalOnly,
          month: opts.month,
          limit: 40,
        });
        setOffers(res.items);
        setPlaceName(res.placeName);
      } catch (err: unknown) {
        setOffersError(errorMessage(err, "Angebote konnten nicht geladen werden."));
      } finally {
        setLoadingOffers(false);
      }
    },
    [fetchOffers, pwStatus?.configured]
  );

  // Load current seasonal deals automatically once PriceWatch is confirmed configured.
  useEffect(() => {
    if (!pwStatus?.configured || autoLoaded) return;
    setAutoLoaded(true);
    void loadOffers({ q: "", sort: "discount", seasonalOnly: true, month });
  }, [pwStatus?.configured, autoLoaded, loadOffers, month]);

  function handleSelectSeasonal(item: ActiveSeasonalItem) {
    const next = selectedItem?.id === item.id ? null : item;
    setSelectedItem(next);
    if (next) {
      setQuery(next.searchQuery);
      setSeasonalOnly(false);
      if (pwStatus?.configured) {
        void loadOffers({ q: next.searchQuery, sort, seasonalOnly: false, month });
      }
    } else {
      setQuery("");
      setSeasonalOnly(true);
      if (pwStatus?.configured) {
        void loadOffers({ q: "", sort, seasonalOnly: true, month });
      }
    }
  }

  function handleSearchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSelectedItem(null);
    void loadOffers({ q: query, sort, seasonalOnly, month });
  }

  function shiftMonth(delta: number) {
    const next = ((month - 1 + delta + 12) % 12) + 1;
    setMonth(next);
    setSelectedItem(null);
    if (pwStatus?.configured && seasonalOnly && !query.trim()) {
      void loadOffers({ q: "", sort, seasonalOnly: true, month: next });
    }
  }

  return (
    <div className="season-pw-wrap">
      {/* Regional seasonal produce calendar */}
      <div className="season-section">
        <div className="season-header">
          <div>
            <h4>Saisonkalender {monthNameDe(month)}</h4>
            <p className="muted">Regionales Obst &amp; Gemüse – zum Planen oder direkt in PriceWatch nach Angeboten suchen</p>
          </div>
          <div className="meal-week-nav">
            <button type="button" className="period-arrow" aria-label="Vorheriger Monat" onClick={() => shiftMonth(-1)}>←</button>
            <button type="button" className="period-arrow" aria-label="Nächster Monat" onClick={() => shiftMonth(1)}>→</button>
          </div>
        </div>

        <div className="season-filter-row" role="group" aria-label="Kategorie">
          {([
            ["alle", "Alle"],
            ["gemuese", "Gemüse"],
            ["salat", "Salat"],
            ["obst", "Obst"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={category === key}
              className="secondary-button btn-small"
              onClick={() => setCategory(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="season-groups">
          {peakItems.length > 0 && (
            <div className="season-group">
              <span className="season-group-label is-peak">Frisch in Saison (Freiland)</span>
              <div className="season-chip-grid">
                {peakItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selectedItem?.id === item.id}
                    className={`season-chip is-peak ${selectedItem?.id === item.id ? "is-selected" : ""}`}
                    onClick={() => handleSelectSeasonal(item)}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {storageItems.length > 0 && (
            <div className="season-group">
              <span className="season-group-label">Heimische Lagerware</span>
              <div className="season-chip-grid">
                {storageItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selectedItem?.id === item.id}
                    className={`season-chip is-storage ${selectedItem?.id === item.id ? "is-selected" : ""}`}
                    onClick={() => handleSelectSeasonal(item)}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {selectedItem && (
          <div className="season-selected-bar">
            <span>
              <strong>{selectedItem.name}</strong> ({selectedItem.availability === "peak" ? "Hauptsaison" : "Lagerware"} im {monthNameDe(month)})
            </span>
            <button
              type="button"
              className="primary-button btn-small"
              onClick={() =>
                onPlanMeal({
                  title: `Gericht mit ${selectedItem.name}`,
                  description: `Saisonal im ${monthNameDe(month)}`,
                  seasonal: true,
                })
              }
            >
              Als Gericht planen
            </button>
          </div>
        )}
      </div>

      {/* PriceWatch / GSA supermarket offers */}
      <div className="pw-section">
        <div className="pw-header">
          <div>
            <h4>Supermarkt-Angebote (PriceWatch)</h4>
            <p className="muted">
              {pwStatus?.configured
                ? `Aktuelle Angebote rund um ${placeName ?? `PLZ ${pwStatus.defaultZip}`} (${pwStatus.defaultRadiusKm} km)`
                : "Direkte Anbindung an deine PriceWatch / GSA-API"}
            </p>
          </div>
          {pwStatus?.webUrl && (
            <a href={pwStatus.webUrl} target="_blank" rel="noopener noreferrer" className="secondary-button btn-small">
              PriceWatch öffnen
            </a>
          )}
        </div>

        {pwStatus === undefined ? (
          <p className="muted">Verbindung wird geprüft …</p>
        ) : !pwStatus.configured ? (
          <div className="pw-setup-box">
            <strong>PriceWatch noch nicht verbunden</strong>
            <p className="muted">
              Um aktuelle Supermarkt-Angebote (REWE, ALDI, Lidl, EDEKA …) direkt hier zu laden, hinterlege die Adresse deiner
              GSA-API und einen Lese-Key in Convex (die URL muss für Convex Cloud über HTTPS erreichbar sein, z. B. per Tailscale Funnel oder Reverse Proxy):
            </p>
            <pre className="pw-setup-cmd">
              {`npx convex env set PRICEWATCH_API_URL "https://deine-gsa-url"\nnpx convex env set PRICEWATCH_API_KEY "gsa_..."`}
            </pre>
            <p className="muted">Optional: <code>PRICEWATCH_ZIP</code> (Standard <code>85567</code> Grafing) und <code>PRICEWATCH_RADIUS_KM</code> (Standard <code>10</code>).</p>
          </div>
        ) : (
          <>
            <form className="pw-search-bar" onSubmit={handleSearchSubmit}>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Zutat suchen, z. B. Kartoffeln, Nudeln, Hackfleisch …"
                aria-label="Angebote durchsuchen"
                maxLength={80}
              />
              <select
                aria-label="Sortierung"
                value={sort}
                onChange={(e) => {
                  const nextSort = e.target.value as "discount" | "price" | "unit_price" | "chain";
                  setSort(nextSort);
                  void loadOffers({ q: query, sort: nextSort, seasonalOnly, month });
                }}
              >
                <option value="discount">Höchster Rabatt</option>
                <option value="price">Günstigster Preis</option>
                <option value="unit_price">Grundpreis</option>
                <option value="chain">Supermarkt A–Z</option>
              </select>
              <LoadingButton
                type="submit"
                className="primary-button btn-small"
                busy={loadingOffers}
                busyLabel="Lädt …"
              >
                Suchen
              </LoadingButton>
            </form>

            <div className="pw-quick-row">
              <label className="pw-seasonal-check">
                <input
                  type="checkbox"
                  checked={seasonalOnly}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSeasonalOnly(checked);
                    void loadOffers({ q: query, sort, seasonalOnly: checked, month });
                  }}
                />
                <span>Nur passende Saison-Angebote ({monthNameDe(month)})</span>
              </label>
              {query && (
                <button
                  type="button"
                  className="meal-manual-contact-toggle"
                  onClick={() => {
                    setQuery("");
                    setSelectedItem(null);
                    setSeasonalOnly(true);
                    void loadOffers({ q: "", sort, seasonalOnly: true, month });
                  }}
                >
                  Filter zurücksetzen
                </button>
              )}
            </div>

            {offersError && <p role="alert" className="error-message">{offersError}</p>}

            {loadingOffers && !offers ? (
              <p className="muted">Angebote aus PriceWatch werden geladen …</p>
            ) : offers && offers.length === 0 ? (
              <p className="muted">
                Keine passenden Angebote gefunden.
                {seasonalOnly ? " Entferne den Haken bei „Nur passende Saison-Angebote“ oder probiere ein anderes Suchwort." : ""}
              </p>
            ) : offers ? (
              <div className="pw-offer-list">
                {offers.map((offer) => {
                  const bestCents =
                    offer.priceCents !== null && offer.appPriceCents !== null
                      ? Math.min(offer.priceCents, offer.appPriceCents)
                      : offer.priceCents ?? offer.appPriceCents;
                  const validLabel = formatValidTo(offer.validTo);
                  return (
                    <article key={offer.id} className="pw-offer-row">
                      <div className="pw-offer-main">
                        <div className="pw-offer-meta">
                          <span className="pw-chain-tag">{offer.chainName}</span>
                          {offer.seasonMatch && (
                            <span className={`status-pill ${offer.seasonMatch.availability === "peak" ? "active" : ""}`}>
                              {offer.seasonMatch.availability === "peak" ? `Saison: ${offer.seasonMatch.itemName}` : `Lagerware: ${offer.seasonMatch.itemName}`}
                            </span>
                          )}
                          {offer.distanceKm !== null && (
                            <span className="muted tnum">{offer.distanceKm.toFixed(1).replace(".", ",")} km</span>
                          )}
                          {validLabel && <span className="muted tnum">{validLabel}</span>}
                        </div>
                        <strong className="pw-offer-title">
                          {offer.brand ? `${offer.brand} ` : ""}{offer.title}
                        </strong>
                        <div className="pw-offer-sub">
                          {offer.quantity && <span>{offer.quantity}</span>}
                          {offer.unitPriceLabel && <span className="tnum">{offer.unitPriceLabel}</span>}
                          {offer.mapsUrl && offer.storeCity && (
                            <a href={offer.mapsUrl} target="_blank" rel="noopener noreferrer" className="meal-recipe-link">
                              {offer.storeName || offer.storeCity}
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="pw-offer-right">
                        <div className="pw-offer-price-col">
                          <strong className="pw-price tnum">{formatCents(bestCents)}</strong>
                          {offer.regularPriceCents !== null && bestCents !== null && offer.regularPriceCents > bestCents && (
                            <span className="pw-regular-price tnum">{formatCents(offer.regularPriceCents)}</span>
                          )}
                          {offer.discountPercent !== null && offer.discountPercent >= 1 && (
                            <span className="pw-discount tnum">−{Math.round(offer.discountPercent)}%</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="secondary-button btn-small"
                          onClick={() =>
                            onPlanMeal({
                              title: offer.seasonMatch ? `Gericht mit ${offer.seasonMatch.itemName}` : offer.title,
                              description: `Angebot bei ${offer.chainName}: ${offer.title} (${formatCents(bestCents)})`,
                              seasonal: Boolean(offer.seasonMatch),
                            })
                          }
                        >
                          Planen
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
