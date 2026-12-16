"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dayKey } from "@/lib/tracking";
import { errorMessage } from "@/lib/errors";
import {
  forgetLocalMealData,
  formatMealDate,
  MAX_RECEIPT_CHECKS,
  MEAL_NAME_MAX,
  normalizeMealName,
  pruneLocalMealSignups,
  readLocalMealSignups,
  readRememberedMealName,
  relativeDayBadge,
  safeLocalStorage,
  writeLocalMealSignups,
  writeRememberedMealName,
  type LocalMealSignup,
  type PublicMeal,
} from "@/lib/meals";
import ChaxterLogo from "./chaxter-logo";
import LegalLinks from "./legal-links";
import { LoadingButton } from "./interior/loading-button";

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

export default function MealSignupPublic() {
  const [today, setToday] = useState(() => dayKey());
  const meals = useQuery(api.meals.publicList, { fromDate: today });
  const signupMutation = useMutation(api.meals.signup);
  const cancelMutation = useMutation(api.meals.cancelSignup);

  const [savedByMeal, setSavedByMeal] = useState<Record<string, LocalMealSignup[]>>({});
  const [rememberedName, setRememberedName] = useState("");
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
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

    const key = `signup:${meal.id}`;
    setBusyKey(key);
    setErrorByMeal((prev) => ({ ...prev, [meal.id]: "" }));
    setNoticeByMeal((prev) => ({ ...prev, [meal.id]: "" }));

    try {
      const res = await signupMutation({ mealId: meal.id, name: cleaned });
      updateSaved((prev) => ({
        ...prev,
        [meal.id]: [...(prev[meal.id] ?? []), { signupId: res.signupId, name: res.name, cancelToken: res.cancelToken }],
      }));
      if (!isExtra) {
        writeRememberedMealName(safeLocalStorage(), res.name);
        setRememberedName(res.name);
      }
      setDraftNames((prev) => {
        const next = { ...prev };
        delete next[meal.id];
        return next;
      });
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
                  <span>Eingetragen: <strong>{entry.name}</strong></span>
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

  function forgetDevice() {
    forgetLocalMealData(safeLocalStorage());
    setSavedByMeal({});
    setRememberedName("");
    setDraftNames({});
    setAddingExtraFor({});
    setNoticeByMeal({});
    setErrorByMeal({});
  }
  const hasLocalData = Object.keys(savedByMeal).length > 0 || rememberedName !== "";

  const featuredMeal = meals && meals.length > 0 ? meals[0] : null;
  const upcomingRest = meals && meals.length > 1 ? meals.slice(1) : [];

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
          {/* One bold focal point: the next upcoming meal on Chaxter petrol with a yellow CTA cap. */}
          {(() => {
            const badge = relativeDayBadge(featuredMeal.date, today);
            return (
              <article className="meal-hero" aria-label={`Nächstes Gericht: ${featuredMeal.title}`}>
                <div className="meal-hero-top">
                  <div className="meal-hero-date">
                    {badge && <span className="meal-hero-badge">{badge}</span>}
                    <time dateTime={featuredMeal.date}>{formatMealDate(featuredMeal.date)}</time>
                  </div>
                  <span className={`meal-hero-count tnum ${featuredMeal.closed ? "is-closed" : ""}`}>
                    {featuredMeal.closed ? "Anmeldung geschlossen" : countLabel(featuredMeal.signupCount)}
                  </span>
                </div>

                <h2 className="meal-hero-title">{featuredMeal.title}</h2>
                {featuredMeal.description && <p className="meal-hero-desc">{featuredMeal.description}</p>}
                {featuredMeal.closed && (
                  <p className="meal-hero-closed-count tnum">{countLabel(featuredMeal.signupCount)}</p>
                )}

                {renderSignupControls(featuredMeal, true)}
              </article>
            );
          })()}

          {upcomingRest.length > 0 && (
            <section className="meal-schedule" aria-labelledby="meal-schedule-heading">
              <h2 id="meal-schedule-heading" className="meal-schedule-heading">Weitere Tage</h2>
              <div className="meal-schedule-list">
                {upcomingRest.map((meal) => {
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
                          </div>
                          <span className={`meal-row-count tnum ${meal.closed ? "is-closed" : ""}`}>
                            {meal.closed ? "Geschlossen" : countLabel(meal.signupCount)}
                          </span>
                        </div>
                        {meal.description && <p className="meal-schedule-desc">{meal.description}</p>}
                        {meal.closed && <p className="meal-closed-count tnum">{countLabel(meal.signupCount)}</p>}
                        {renderSignupControls(meal, false)}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      <footer className="meal-public-footer">
        <p className="meal-privacy-note">
          Dein Name bleibt privat – nur das Chaxter-Team sieht die Liste für die Essensplanung.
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
