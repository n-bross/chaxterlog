"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dayKey } from "@/lib/tracking";
import { errorMessage } from "@/lib/errors";
import {
  forgetLocalMealData,
  formatMealDate,
  groupMealsByWeek,
  MAX_RECEIPT_CHECKS,
  MEAL_EMAIL_MAX,
  MEAL_NAME_MAX,
  MEAL_PHONE_MAX,
  normalizeMealName,
  normalizeOptionalEmail,
  normalizeOptionalPhone,
  pruneLocalMealSignups,
  readLocalMealSignups,
  readRememberedMealName,
  relativeDayBadge,
  safeLocalStorage,
  weekStart,
  writeLocalMealSignups,
  writeRememberedMealName,
  type LocalMealSignup,
  type PublicMeal,
} from "@/lib/meals";
import ChaxterLogo from "./chaxter-logo";
import LegalLinks from "./legal-links";
import { LoadingButton } from "./interior/loading-button";
import { Modal } from "./interior/modal";

function countLabel(count: number) {
  if (count === 0) return "Noch niemand dabei";
  return count === 1 ? "1 dabei" : `${count} dabei`;
}

function dateParts(dateStr: string) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return { day: dateStr, weekday: "", month: "" };
  return {
    day: String(d.getUTCDate()).padStart(2, "0"),
    weekday: d.toLocaleDateString("de-DE", { timeZone: "UTC", weekday: "short" }).replace(/\.$/, ""),
    month: d.toLocaleDateString("de-DE", { timeZone: "UTC", month: "short" }).replace(/\.$/, ""),
  };
}

function MealFactChips({
  meal,
  featured,
  onOpenRecipe,
}: {
  meal: PublicMeal;
  featured: boolean;
  onOpenRecipe: (meal: PublicMeal) => void;
}) {
  const hasRecipe = Boolean(meal.allergens || meal.recipeUrl);
  if (!meal.time && !meal.price && !hasRecipe && !meal.seasonal) return null;
  return (
    <div className={`meal-facts ${featured ? "is-featured" : ""}`}>
      {meal.seasonal && (
        <span className="meal-fact-chip is-seasonal">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
            <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
          </svg>
          Saisonal
        </span>
      )}
      {meal.time && (
        <span className="meal-fact-chip tnum">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          {meal.time}
        </span>
      )}
      {meal.price && (
        <span className="meal-fact-chip tnum">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 6.5A6.5 6.5 0 0 0 7 12a6.5 6.5 0 0 0 10 5.5M5 10h9M5 14h9" />
          </svg>
          {meal.price}
        </span>
      )}
      {hasRecipe && (
        <button type="button" className="meal-fact-chip is-button" onClick={() => onOpenRecipe(meal)}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
            <path d="M14 3v5h5M9 13h6M9 17h4" />
          </svg>
          Rezept &amp; Zutaten
        </button>
      )}
    </div>
  );
}

export default function MealSignupPublic() {
  const [today, setToday] = useState(() => dayKey());
  const [recipeMeal, setRecipeMeal] = useState<PublicMeal | null>(null);

  const meals = useQuery(api.meals.publicList, { fromDate: today });
  const signupMutation = useMutation(api.meals.signup);
  const cancelMutation = useMutation(api.meals.cancelSignup);

  const [savedByMeal, setSavedByMeal] = useState<Record<string, LocalMealSignup[]>>({});
  const [rememberedName, setRememberedName] = useState("");
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [draftEmails, setDraftEmails] = useState<Record<string, string>>({});
  const [draftPhones, setDraftPhones] = useState<Record<string, string>>({});
  const [contactOpenFor, setContactOpenFor] = useState<Record<string, boolean>>({});
  const [addingExtraFor, setAddingExtraFor] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorByMeal, setErrorByMeal] = useState<Record<string, string>>({});
  const [noticeByMeal, setNoticeByMeal] = useState<Record<string, string>>({});

  useEffect(() => {
    const storage = safeLocalStorage();
    setSavedByMeal(readLocalMealSignups(storage));
    setRememberedName(readRememberedMealName(storage));
  }, []);

  // A local receipt is not proof of a booking: staff may remove or clear signups, meals get deleted or pass.
  // Ask the server (reactively) which receipts are still active and prune the rest.
  const receiptChecks = useMemo(
    () =>
      Object.entries(savedByMeal)
        .flatMap(([mealId, list]) => list.map((item) => ({ mealId, cancelToken: item.cancelToken, signupId: item.signupId })))
        .slice(0, MAX_RECEIPT_CHECKS),
    [savedByMeal]
  );
  const activeReceiptIds = useQuery(
    api.meals.activeReceipts,
    receiptChecks.length > 0
      ? { fromDate: today, receipts: receiptChecks.map(({ mealId, cancelToken }) => ({ mealId, cancelToken })) }
      : "skip"
  );
  const checkedIds = useMemo(() => new Set(receiptChecks.map((item) => item.signupId)), [receiptChecks]);
  const activeIds = useMemo(() => (activeReceiptIds ? new Set(activeReceiptIds) : null), [activeReceiptIds]);
  const visibleByMeal = useMemo(
    () => (activeIds ? pruneLocalMealSignups(savedByMeal, checkedIds, activeIds) : savedByMeal),
    [savedByMeal, checkedIds, activeIds]
  );

  useEffect(() => {
    if (!activeIds) return;
    const stale = receiptChecks.some((item) => !activeIds.has(item.signupId));
    if (stale) updateSaved((prev) => pruneLocalMealSignups(prev, checkedIds, activeIds));
  }, [activeIds]);

  useEffect(() => {
    const syncDay = () => {
      const current = dayKey();
      setToday((prev) => (prev === current ? prev : current));
    };
    const timer = setInterval(syncDay, 60_000);
    window.addEventListener("focus", syncDay);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", syncDay);
    };
  }, []);

  function updateSaved(updater: (prev: Record<string, LocalMealSignup[]>) => Record<string, LocalMealSignup[]>) {
    setSavedByMeal((prev) => {
      const next = updater(prev);
      writeLocalMealSignups(safeLocalStorage(), next);
      return next;
    });
  }

  /** Clears contact drafts and closes the disclosure so a shared device never carries one child's contact data over to the next. */
  function resetContactDraft(mealId: string) {
    setDraftEmails((prev) => { const next = { ...prev }; delete next[mealId]; return next; });
    setDraftPhones((prev) => { const next = { ...prev }; delete next[mealId]; return next; });
    setContactOpenFor((prev) => ({ ...prev, [mealId]: false }));
  }

  function currentDraft(mealId: string, isExtra: boolean): string {
    if (mealId in draftNames) return draftNames[mealId];
    return isExtra ? "" : rememberedName;
  }

  async function handleSignup(event: FormEvent<HTMLFormElement>, meal: PublicMeal, isExtra: boolean) {
    event.preventDefault();
    const cleaned = normalizeMealName(currentDraft(meal.id, isExtra));
    if (!cleaned) {
      setErrorByMeal((prev) => ({ ...prev, [meal.id]: "Bitte gib einen Namen ein." }));
      return;
    }

    const contactEnabled = !!contactOpenFor[meal.id];
    const emailCheck = normalizeOptionalEmail(contactEnabled ? draftEmails[meal.id] : undefined);
    if (emailCheck.invalid) {
      setErrorByMeal((prev) => ({ ...prev, [meal.id]: "Bitte eine gültige E-Mail-Adresse eingeben oder das Feld leer lassen." }));
      return;
    }
    const phoneCheck = normalizeOptionalPhone(contactEnabled ? draftPhones[meal.id] : undefined);
    if (phoneCheck.invalid) {
      setErrorByMeal((prev) => ({ ...prev, [meal.id]: "Bitte eine gültige Telefonnummer eingeben oder das Feld leer lassen." }));
      return;
    }

    const key = `signup:${meal.id}`;
    setBusyKey(key);
    setErrorByMeal((prev) => ({ ...prev, [meal.id]: "" }));
    setNoticeByMeal((prev) => ({ ...prev, [meal.id]: "" }));

    try {
      const res = await signupMutation({
        mealId: meal.id,
        name: cleaned,
        ...(emailCheck.value ? { email: emailCheck.value } : {}),
        ...(phoneCheck.value ? { phone: phoneCheck.value } : {}),
      });
      updateSaved((prev) => ({
        ...prev,
        [meal.id]: [
          ...(prev[meal.id] ?? []),
          { signupId: res.signupId, name: res.name, cancelToken: res.cancelToken, hasContact: res.hasContact },
        ],
      }));
      if (!isExtra) {
        writeRememberedMealName(safeLocalStorage(), res.name);
        setRememberedName(res.name);
      }
      setDraftNames((prev) => { const next = { ...prev }; delete next[meal.id]; return next; });
      resetContactDraft(meal.id);
      setAddingExtraFor((prev) => ({ ...prev, [meal.id]: false }));
      setNoticeByMeal((prev) => ({ ...prev, [meal.id]: `${res.name} ist eingetragen.` }));
    } catch (err: unknown) {
      setErrorByMeal((prev) => ({ ...prev, [meal.id]: errorMessage(err, "Eintragung fehlgeschlagen. Verbindung prüfen und erneut versuchen.") }));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCancel(meal: PublicMeal, entry: LocalMealSignup) {
    const key = `cancel:${entry.signupId}`;
    setBusyKey(key);
    setErrorByMeal((prev) => ({ ...prev, [meal.id]: "" }));
    setNoticeByMeal((prev) => ({ ...prev, [meal.id]: "" }));

    try {
      await cancelMutation({ mealId: meal.id, cancelToken: entry.cancelToken });
      updateSaved((prev) => {
        const remaining = (prev[meal.id] ?? []).filter((item) => item.signupId !== entry.signupId);
        const next = { ...prev };
        if (remaining.length > 0) next[meal.id] = remaining;
        else delete next[meal.id];
        return next;
      });
      setNoticeByMeal((prev) => ({ ...prev, [meal.id]: `${entry.name} wurde abgemeldet.` }));
    } catch (err: unknown) {
      setErrorByMeal((prev) => ({ ...prev, [meal.id]: errorMessage(err, "Abmelden fehlgeschlagen. Verbindung prüfen und erneut versuchen.") }));
    } finally {
      setBusyKey(null);
    }
  }

  function renderSignupControls(meal: PublicMeal, featured: boolean) {
    const mySignups = visibleByMeal[meal.id] ?? [];
    const hasSignedUp = mySignups.length > 0;
    const showExtraForm = !!addingExtraFor[meal.id];
    const showForm = !meal.closed && (!hasSignedUp || showExtraForm);
    const showContact = !!contactOpenFor[meal.id];
    const mealError = errorByMeal[meal.id];
    const mealNotice = noticeByMeal[meal.id];
    const draft = currentDraft(meal.id, hasSignedUp);

    return (
      <div className="meal-controls">
        {hasSignedUp && (
          <div className="meal-confirmed-list" role="status" aria-live="polite">
            {mySignups.map((entry) => (
              <div key={entry.signupId} className="meal-confirmed-row">
                <span className="meal-confirmed-text">
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  <span>
                    Eingetragen: <strong>{entry.name}</strong>
                    {entry.hasContact && <span className="meal-contact-tag"> (Benachrichtigung aktiv)</span>}
                  </span>
                </span>
                {!meal.closed && (
                  <LoadingButton
                    type="button"
                    className={featured ? "meal-hero-ghost-btn btn-small" : "secondary-button btn-small"}
                    busy={busyKey === `cancel:${entry.signupId}`}
                    busyLabel="Wird abgemeldet …"
                    disabled={busyKey !== null}
                    onClick={() => void handleCancel(meal, entry)}
                  >
                    Abmelden
                  </LoadingButton>
                )}
              </div>
            ))}
            {meal.closed && (
              <p className="meal-sub-note">Anmeldung ist geschlossen. Sag im Café kurz Bescheid, falls du doch nicht kommst.</p>
            )}
            {!meal.closed && !showExtraForm && (
              <button
                type="button"
                className="meal-add-another"
                onClick={() => {
                  setDraftNames((prev) => ({ ...prev, [meal.id]: "" }));
                  resetContactDraft(meal.id);
                  setAddingExtraFor((prev) => ({ ...prev, [meal.id]: true }));
                  setErrorByMeal((prev) => ({ ...prev, [meal.id]: "" }));
                }}
              >
                Weitere Person auf diesem Gerät eintragen
              </button>
            )}
          </div>
        )}

        {showForm && (
          <form className={`meal-signup-form ${featured ? "is-featured" : ""}`} onSubmit={(e) => void handleSignup(e, meal, hasSignedUp)}>
            <div className="meal-input-row">
              <input
                type="text"
                className="meal-name-input"
                aria-label={hasSignedUp ? "Name der weiteren Person" : "Dein Vorname oder Spitzname"}
                placeholder={hasSignedUp ? "Name der weiteren Person" : "Dein Vorname oder Spitzname"}
                value={draft}
                onChange={(e) => setDraftNames((prev) => ({ ...prev, [meal.id]: e.target.value }))}
                maxLength={MEAL_NAME_MAX}
                required
                autoComplete="given-name"
              />
              <LoadingButton
                type="submit"
                className={featured ? "meal-hero-submit" : "primary-button meal-row-submit"}
                busy={busyKey === `signup:${meal.id}`}
                busyLabel="Wird eingetragen …"
                disabled={busyKey !== null || !normalizeMealName(draft)}
              >
                Mitessen
              </LoadingButton>
            </div>

            <div className="meal-contact-disclosure">
              <button
                type="button"
                className="meal-contact-toggle"
                aria-expanded={showContact}
                onClick={() => setContactOpenFor((prev) => ({ ...prev, [meal.id]: !prev[meal.id] }))}
              >
                <span aria-hidden="true">{showContact ? "▾" : "▸"}</span>
                Benachrichtigung, falls wir kochen (optional)
              </button>

              {showContact && (
                <div className="meal-contact-fields">
                  <input
                    type="email"
                    className="meal-contact-input"
                    aria-label="E-Mail-Adresse (optional)"
                    placeholder="E-Mail (optional)"
                    value={draftEmails[meal.id] ?? ""}
                    onChange={(e) => setDraftEmails((prev) => ({ ...prev, [meal.id]: e.target.value }))}
                    maxLength={MEAL_EMAIL_MAX}
                    autoComplete="email"
                  />
                  <input
                    type="tel"
                    className="meal-contact-input"
                    aria-label="Telefonnummer (optional)"
                    placeholder="Telefon / Handy (optional)"
                    value={draftPhones[meal.id] ?? ""}
                    onChange={(e) => setDraftPhones((prev) => ({ ...prev, [meal.id]: e.target.value }))}
                    maxLength={MEAL_PHONE_MAX}
                    autoComplete="tel"
                  />
                  <p className="meal-contact-hint">Freiwillig – nur damit wir dir schreiben können, wenn das Gericht stattfindet.</p>
                </div>
              )}
            </div>

            {hasSignedUp && (
              <button
                type="button"
                className="meal-cancel-extra"
                disabled={busyKey !== null}
                onClick={() => {
                  setDraftNames((prev) => ({ ...prev, [meal.id]: "" }));
                  resetContactDraft(meal.id);
                  setAddingExtraFor((prev) => ({ ...prev, [meal.id]: false }));
                  setErrorByMeal((prev) => ({ ...prev, [meal.id]: "" }));
                }}
              >
                Abbrechen
              </button>
            )}
          </form>
        )}

        {mealNotice && <p role="status" className="meal-inline-notice">{mealNotice}</p>}
        {mealError && <p role="alert" className={featured ? "meal-hero-error" : "error-message"}>{mealError}</p>}
      </div>
    );
  }

  function forgetDevice() {
    forgetLocalMealData(safeLocalStorage());
    setSavedByMeal({});
    setRememberedName("");
    setDraftNames({});
    setDraftEmails({});
    setDraftPhones({});
    setContactOpenFor({});
    setAddingExtraFor({});
    setNoticeByMeal({});
    setErrorByMeal({});
  }
  const hasLocalData = Object.keys(savedByMeal).length > 0 || rememberedName !== "";

  const featuredMeal = meals && meals.length > 0 ? meals[0] : null;
  const featuredWeekMonday = featuredMeal ? weekStart(featuredMeal.date) : null;
  const remainingWeekGroups = useMemo(
    () => (meals && meals.length > 1 ? groupMealsByWeek(meals.slice(1), today) : []),
    [meals, today]
  );

  return (
    <main className="manage-screen meal-public-screen">
      <header className="meal-topbar">
        <ChaxterLogo priority />
        <div className="meal-topbar-text">
          <h1>Essen im Chaxter</h1>
          <p>Mit Namen eintragen, damit wir genug kochen.</p>
        </div>
      </header>

      {meals === undefined ? (
        <section className="meal-empty-state" aria-busy="true">
          <p className="muted">Essensplan wird geladen …</p>
        </section>
      ) : !featuredMeal ? (
        <section className="meal-empty-state">
          <h2>Gerade kein Essen eingetragen</h2>
          <p className="muted">Sobald das Team den nächsten Kochtag einträgt, kannst du dich hier direkt anmelden.</p>
        </section>
      ) : (
        <>
          {/* Featured focal point: the next upcoming dish in Chaxter petrol + yellow. */}
          {(() => {
            const badge = relativeDayBadge(featuredMeal.date, today);
            return (
              <article className="meal-hero" aria-label={`Nächstes Gericht: ${featuredMeal.title}`}>
                <div className="meal-hero-top">
                  <div className="meal-hero-date">
                    {badge && <span className="meal-hero-badge">{badge}</span>}
                    <time dateTime={featuredMeal.date}>{formatMealDate(featuredMeal.date)}</time>
                  </div>
                  <div className="meal-hero-badges">
                    {featuredMeal.confirmed && <span className="meal-hero-confirmed">Wird gekocht</span>}
                    <span className={`meal-hero-count tnum ${featuredMeal.closed ? "is-closed" : ""}`}>
                      {featuredMeal.closed ? "Geschlossen" : countLabel(featuredMeal.signupCount)}
                    </span>
                  </div>
                </div>

                <h2 className="meal-hero-title">{featuredMeal.title}</h2>
                <MealFactChips meal={featuredMeal} featured onOpenRecipe={setRecipeMeal} />
                {featuredMeal.description && <p className="meal-hero-desc">{featuredMeal.description}</p>}
                {featuredMeal.closed && (
                  <p className="meal-hero-closed-count tnum">{countLabel(featuredMeal.signupCount)}</p>
                )}

                {renderSignupControls(featuredMeal, true)}
              </article>
            );
          })()}

          {/* All remaining upcoming dishes visible at once, cleanly separated into distinct week sections. */}
          {remainingWeekGroups.length > 0 && (
            <div className="meal-weeks-stack">
              {remainingWeekGroups.map((group) => {
                const isNewWeek = group.weekMonday !== featuredWeekMonday;
                return (
                  <section
                    key={group.weekMonday}
                    className={`meal-week-section ${isNewWeek ? "is-new-week" : ""}`}
                    aria-labelledby={`week-${group.weekMonday}`}
                  >
                    <div className="meal-week-divider">
                      <div className="meal-week-divider-main">
                        <span className={`meal-week-kw tnum ${isNewWeek ? "is-new" : ""}`}>{group.kw}</span>
                        <h2 id={`week-${group.weekMonday}`} className="meal-week-title">
                          {group.isCurrentWeek ? "Weiteres diese Woche" : group.heading}
                        </h2>
                      </div>
                      <span className="meal-week-span tnum">{group.range}</span>
                    </div>

                    <div className="meal-schedule-list">
                      {group.items.map((meal) => {
                        const badge = relativeDayBadge(meal.date, today);
                        const parts = dateParts(meal.date);
                        return (
                          <article key={meal.id} className="meal-schedule-row">
                            <div className="meal-cal-stamp" aria-label={formatMealDate(meal.date)}>
                              <span className="meal-cal-day tnum">{parts.day}</span>
                              <span className="meal-cal-sub">{parts.weekday} {parts.month}</span>
                            </div>
                            <div className="meal-schedule-body">
                              <div className="meal-schedule-head">
                                <div className="meal-schedule-title-wrap">
                                  <h3>{meal.title}</h3>
                                  {badge && <span className="status-pill active">{badge}</span>}
                                  {meal.confirmed && <span className="status-pill meal-cooked-pill">Wird gekocht</span>}
                                </div>
                                <span className={`meal-row-count tnum ${meal.closed ? "is-closed" : ""}`}>
                                  {meal.closed ? "Geschlossen" : countLabel(meal.signupCount)}
                                </span>
                              </div>
                              <MealFactChips meal={meal} featured={false} onOpenRecipe={setRecipeMeal} />
                              {meal.description && <p className="meal-schedule-desc">{meal.description}</p>}
                              {meal.closed && <p className="meal-closed-count tnum">{countLabel(meal.signupCount)}</p>}
                              {renderSignupControls(meal, false)}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}

      <Modal
        open={!!recipeMeal}
        onClose={() => setRecipeMeal(null)}
        title={recipeMeal ? `Rezept & Zutaten: ${recipeMeal.title}` : "Rezept & Zutaten"}
        maxWidth={560}
        className="interior-modal"
      >
        {recipeMeal && (
          <div className="meal-recipe-modal">
            <div className="meal-recipe-meta">
              <span>{formatMealDate(recipeMeal.date)}</span>
              {recipeMeal.time && <span className="tnum">{recipeMeal.time}</span>}
              {recipeMeal.price && <span className="tnum">{recipeMeal.price}</span>}
            </div>

            {recipeMeal.allergens && (
              <div className="meal-allergens-box">
                <h3>Zutaten &amp; Allergene</h3>
                <p>{recipeMeal.allergens}</p>
              </div>
            )}

            {recipeMeal.recipeUrl && (
              <div className="meal-recipe-file">
                {recipeMeal.recipeContentType?.startsWith("image/") ? (
                  <a href={recipeMeal.recipeUrl} target="_blank" rel="noopener noreferrer" className="meal-recipe-image-link">
                    <img
                      src={recipeMeal.recipeUrl}
                      alt={`Rezept für ${recipeMeal.title}`}
                      className="meal-recipe-image"
                    />
                  </a>
                ) : null}
                <a
                  href={recipeMeal.recipeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primary-button"
                >
                  {recipeMeal.recipeContentType === "application/pdf" ? "Rezept-PDF öffnen" : "Rezept in voller Größe öffnen"}
                </a>
                {recipeMeal.recipeFileName && <span className="muted">{recipeMeal.recipeFileName}</span>}
              </div>
            )}

            <p className="muted">
              Bei starken Allergien oder Unverträglichkeiten sprich vor dem Essen bitte zusätzlich kurz das Team im Café an.
            </p>
          </div>
        )}
      </Modal>

      <footer className="meal-public-footer">
        <p className="meal-privacy-note">
          Dein Name und optionale Kontaktdaten sind nicht öffentlich sichtbar – nur das Chaxter-Team sieht sie für die Essensplanung.
        </p>
        {hasLocalData && (
          <p className="meal-privacy-note">
            Dein Name und deine Eintragungen sind auf diesem Gerät gespeichert, damit du dich wieder abmelden kannst.{" "}
            <button type="button" className="meal-add-another" disabled={busyKey !== null} onClick={forgetDevice}>
              Auf diesem Gerät vergessen
            </button>{" "}
            (deine Anmeldung bleibt bestehen).
          </p>
        )}
        <LegalLinks />
      </footer>
    </main>
  );
}
