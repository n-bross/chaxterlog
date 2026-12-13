"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dayKey } from "@/lib/tracking";
import { errorMessage } from "@/lib/errors";
import {
  formatMealDate,
  formatWeekRange,
  MEAL_EMAIL_MAX,
  MEAL_NAME_MAX,
  MEAL_PHONE_MAX,
  normalizeMealName,
  normalizeOptionalEmail,
  normalizeOptionalPhone,
  readLocalMealSignups,
  readRememberedMealName,
  relativeDayBadge,
  shiftIsoDate,
  weekDays,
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
  const [activeWeek, setActiveWeek] = useState(() => weekStart(dayKey()));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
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
  const [weekInitialized, setWeekInitialized] = useState(false);

  useEffect(() => {
    setSavedByMeal(readLocalMealSignups(window.localStorage));
    setRememberedName(readRememberedMealName(window.localStorage));
  }, []);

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

  // If the current week has no meals yet, default the week calendar to the next scheduled meal's week once loaded.
  useEffect(() => {
    if (weekInitialized || !meals) return;
    setWeekInitialized(true);
    if (meals.length > 0) {
      const currentStart = weekStart(today);
      const currentEnd = shiftIsoDate(currentStart, 6);
      const hasThisWeek = meals.some((m) => m.date >= currentStart && m.date <= currentEnd);
      if (!hasThisWeek) {
        setActiveWeek(weekStart(meals[0].date));
      }
    }
  }, [meals, today, weekInitialized]);

  function updateSaved(updater: (prev: Record<string, LocalMealSignup[]>) => Record<string, LocalMealSignup[]>) {
    setSavedByMeal((prev) => {
      const next = updater(prev);
      writeLocalMealSignups(window.localStorage, next);
      return next;
    });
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

    const emailCheck = normalizeOptionalEmail(draftEmails[meal.id]);
    if (emailCheck.invalid) {
      setErrorByMeal((prev) => ({ ...prev, [meal.id]: "Bitte eine gültige E-Mail-Adresse eingeben oder das Feld leer lassen." }));
      return;
    }
    const phoneCheck = normalizeOptionalPhone(draftPhones[meal.id]);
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
        writeRememberedMealName(window.localStorage, res.name);
        setRememberedName(res.name);
      }
      setDraftNames((prev) => { const next = { ...prev }; delete next[meal.id]; return next; });
      setDraftEmails((prev) => { const next = { ...prev }; delete next[meal.id]; return next; });
      setDraftPhones((prev) => { const next = { ...prev }; delete next[meal.id]; return next; });
      setContactOpenFor((prev) => ({ ...prev, [meal.id]: false }));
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
    const mySignups = savedByMeal[meal.id] ?? [];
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

  const days = useMemo(() => weekDays(activeWeek), [activeWeek]);
  const weekEnd = days[6].date;
  const currentWeekMonday = weekStart(today);

  const mealsByDate = useMemo(() => {
    const map = new Map<string, PublicMeal[]>();
    for (const meal of meals ?? []) {
      const list = map.get(meal.date);
      if (list) list.push(meal);
      else map.set(meal.date, [meal]);
    }
    return map;
  }, [meals]);

  const weekMeals = useMemo(() => {
    const list = (meals ?? []).filter((m) => m.date >= activeWeek && m.date <= weekEnd);
    return selectedDay ? list.filter((m) => m.date === selectedDay) : list;
  }, [meals, activeWeek, weekEnd, selectedDay]);

  const featuredMeal = meals && meals.length > 0 ? meals[0] : null;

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

          {/* Interactive weekly calendar view (Mo–So) to browse and sign up for the whole week. */}
          <section className="meal-schedule" aria-labelledby="meal-week-heading">
            <div className="meal-week-header">
              <div>
                <h2 id="meal-week-heading" className="meal-schedule-heading">Wochenplan</h2>
                <span className="meal-week-range tnum">{formatWeekRange(activeWeek)}</span>
              </div>
              <div className="meal-week-nav">
                <button
                  type="button"
                  className="period-arrow"
                  aria-label="Vorherige Woche"
                  disabled={activeWeek <= currentWeekMonday}
                  onClick={() => {
                    setSelectedDay(null);
                    setActiveWeek(shiftIsoDate(activeWeek, -7));
                  }}
                >
                  ←
                </button>
                {activeWeek !== currentWeekMonday && (
                  <button
                    type="button"
                    className="secondary-button btn-small"
                    onClick={() => {
                      setSelectedDay(null);
                      setActiveWeek(currentWeekMonday);
                    }}
                  >
                    Diese Woche
                  </button>
                )}
                <button
                  type="button"
                  className="period-arrow"
                  aria-label="Nächste Woche"
                  onClick={() => {
                    setSelectedDay(null);
                    setActiveWeek(shiftIsoDate(activeWeek, 7));
                  }}
                >
                  →
                </button>
              </div>
            </div>

            <div className="meal-week-strip" role="group" aria-label="Wochentage">
              {days.map((d) => {
                const count = mealsByDate.get(d.date)?.length ?? 0;
                const isToday = d.date === today;
                const isPast = d.date < today;
                const isSelected = selectedDay === d.date;
                return (
                  <button
                    key={d.date}
                    type="button"
                    disabled={isPast}
                    aria-pressed={isSelected}
                    className={`meal-day-pill ${count > 0 ? "has-meal" : ""} ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}`}
                    onClick={() => setSelectedDay(isSelected ? null : d.date)}
                  >
                    <span className="meal-day-pill-wd">{d.weekday}</span>
                    <span className="meal-day-pill-num tnum">{d.dayNum}</span>
                    <span className="meal-day-pill-dot" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            {weekMeals.length === 0 ? (
              <div className="meal-week-empty">
                <p className="muted">
                  {selectedDay
                    ? `Am ${formatMealDate(selectedDay)} ist kein Gericht eingetragen.`
                    : "In dieser Woche ist kein Gericht eingetragen."}
                </p>
                {selectedDay ? (
                  <button type="button" className="secondary-button btn-small" onClick={() => setSelectedDay(null)}>
                    Ganze Woche anzeigen
                  </button>
                ) : (
                  (() => {
                    const nextLater = (meals ?? []).find((m) => m.date > weekEnd) ?? featuredMeal;
                    if (!nextLater || weekStart(nextLater.date) === activeWeek) return null;
                    return (
                      <button
                        type="button"
                        className="secondary-button btn-small"
                        onClick={() => setActiveWeek(weekStart(nextLater.date))}
                      >
                        Zur Woche mit „{nextLater.title}“
                      </button>
                    );
                  })()
                )}
              </div>
            ) : (
              <div className="meal-schedule-list">
                {weekMeals.map((meal) => {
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
            )}
          </section>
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
        <LegalLinks />
      </footer>
    </main>
  );
}
