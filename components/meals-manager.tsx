"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dayKey } from "@/lib/tracking";
import { errorMessage } from "@/lib/errors";
import {
  formatMealDate,
  MEAL_DESC_MAX,
  MEAL_NAME_MAX,
  MEAL_TITLE_MAX,
  normalizeMealName,
  relativeDayBadge,
  type StaffMeal,
} from "@/lib/meals";
import QrCode, { qrSvg } from "./qr-code";
import { AccordionSection } from "./interior/accordion";
import { CopyButton } from "./interior/copy-button";
import { FloatingLabelInput } from "./interior/floating-label";
import { LoadingButton } from "./interior/loading-button";
import { Modal } from "./interior/modal";
import { SegmentedControl } from "./interior/segmented-control";

function formatSignupTime(ms: number) {
  return new Date(ms).toLocaleString("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Renders a print-ready PNG poster with title, QR code, and URL for hanging in the café.
async function downloadQrPoster(url: string) {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(url))}`;
  await image.decode();

  const width = 900;
  const height = 1120;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  // Subtle petrol header accent bar
  ctx.fillStyle = "#007ca5";
  ctx.fillRect(0, 0, width, 24);
  ctx.fillStyle = "#fffd24";
  ctx.fillRect(0, 24, width, 8);

  ctx.fillStyle = "#151515";
  ctx.textAlign = "center";
  ctx.font = "700 54px system-ui, -apple-system, sans-serif";
  ctx.fillText("Essen im Chaxter", width / 2, 118);

  ctx.fillStyle = "#464646";
  ctx.font = "500 28px system-ui, -apple-system, sans-serif";
  ctx.fillText("QR-Code scannen & zum Essen eintragen", width / 2, 168);

  const qrSize = 720;
  const qrX = (width - qrSize) / 2;
  const qrY = 210;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, qrX, qrY, qrSize, qrSize);

  ctx.fillStyle = "#464646";
  ctx.font = "500 24px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(url.replace(/^https?:\/\//, ""), width / 2, 1020);

  ctx.fillStyle = "#6f6f6f";
  ctx.font = "400 20px system-ui, -apple-system, sans-serif";
  ctx.fillText("Schülercafé Grafing", width / 2, 1068);

  const link = document.createElement("a");
  link.download = "chaxter-essen-qr.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

function MealSignupList({ meal }: { meal: StaffMeal }) {
  const { isAuthenticated } = useConvexAuth();
  const signups = useQuery(api.meals.listSignups, isAuthenticated ? { mealId: meal.id } : "skip");
  const addSignup = useMutation(api.meals.addSignupForStaff);
  const removeSignup = useMutation(api.meals.removeSignup);
  const clearSignups = useMutation(api.meals.clearSignups);

  const [manualName, setManualName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = normalizeMealName(manualName);
    if (!cleaned) return;
    setBusy("add");
    setError("");
    try {
      await addSignup({ mealId: meal.id, name: cleaned });
      setManualName("");
    } catch (err: unknown) {
      setError(errorMessage(err, "Name konnte nicht eingetragen werden."));
    } finally {
      setBusy(null);
    }
  }

  async function handleRemove(signupId: string, name: string) {
    if (!window.confirm(`„${name}“ aus der Liste für „${meal.title}“ entfernen?`)) return;
    setBusy(`remove:${signupId}`);
    setError("");
    try {
      await removeSignup({ mealId: meal.id, signupId });
    } catch (err: unknown) {
      setError(errorMessage(err, "Eintrag konnte nicht entfernt werden."));
    } finally {
      setBusy(null);
    }
  }

  async function handleClearAll() {
    if (!window.confirm(`Alle ${meal.signupCount} Namen für „${meal.title}“ unwiderruflich löschen?`)) return;
    setBusy("clear");
    setError("");
    try {
      await clearSignups({ mealId: meal.id });
    } catch (err: unknown) {
      setError(errorMessage(err, "Namensliste konnte nicht geleert werden."));
    } finally {
      setBusy(null);
    }
  }

  const copyPayload = signups && signups.length > 0
    ? `${formatMealDate(meal.date)} – ${meal.title} (${signups.length}):\n${signups.map((s, idx) => `${idx + 1}. ${s.name}`).join("\n")}`
    : "";

  return (
    <div className="meal-signups-drawer">
      {signups === undefined ? (
        <p className="muted">Anmeldungen werden geladen …</p>
      ) : signups.length === 0 ? (
        <p className="muted">Bisher hat sich noch niemand eingetragen.</p>
      ) : (
        <ol className="meal-signup-ol">
          {signups.map((item, idx) => (
            <li key={item.id}>
              <span className="meal-signup-idx tnum">{idx + 1}.</span>
              <span className="meal-signup-name">{item.name}</span>
              <span className="meal-signup-time tnum">{formatSignupTime(item.createdAt)}</span>
              <button
                type="button"
                className="meal-signup-remove"
                title={`${item.name} entfernen`}
                aria-label={`${item.name} entfernen`}
                disabled={busy !== null}
                onClick={() => void handleRemove(item.id, item.name)}
              >
                ×
              </button>
            </li>
          ))}
        </ol>
      )}

      <form className="meal-manual-add" onSubmit={(e) => void handleAdd(e)}>
        <input
          type="text"
          value={manualName}
          onChange={(e) => setManualName(e.target.value)}
          maxLength={MEAL_NAME_MAX}
          placeholder="Kind ohne Handy manuell eintragen …"
          aria-label="Kind manuell eintragen"
        />
        <LoadingButton
          type="submit"
          className="secondary-button btn-small"
          busy={busy === "add"}
          busyLabel="…"
          disabled={busy !== null || !normalizeMealName(manualName)}
        >
          Eintragen
        </LoadingButton>
      </form>

      {signups && signups.length > 0 && (
        <div className="meal-drawer-actions">
          <CopyButton value={copyPayload} label="Namensliste kopieren" copiedLabel="Liste kopiert" />
          <LoadingButton
            type="button"
            className="danger-button btn-small"
            busy={busy === "clear"}
            busyLabel="Wird gelöscht …"
            disabled={busy !== null}
            onClick={() => void handleClearAll()}
          >
            Alle Namen löschen
          </LoadingButton>
        </div>
      )}

      {error && <p role="alert" className="error-message">{error}</p>}
    </div>
  );
}

export default function MealsManager() {
  const { isAuthenticated } = useConvexAuth();
  const meals = useQuery(api.meals.listForStaff, isAuthenticated ? {} : "skip");
  const saveMeal = useMutation(api.meals.save);
  const setClosed = useMutation(api.meals.setClosed);
  const removeMeal = useMutation(api.meals.remove);

  const [publicUrl, setPublicUrl] = useState("/essen");
  const [view, setView] = useState<"upcoming" | "past">("upcoming");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [qrError, setQrError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add/Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMeal, setEditingMeal] = useState<StaffMeal | null>(null);
  const [formDate, setFormDate] = useState(() => dayKey());
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPublicUrl(`${window.location.origin}/essen`);
  }, []);

  const todayStr = dayKey();
  const upcoming = (meals ?? [])
    .filter((m) => m.date >= todayStr)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const past = (meals ?? [])
    .filter((m) => m.date < todayStr)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const visibleMeals = view === "upcoming" ? upcoming : past;

  function openAddModal() {
    setEditingMeal(null);
    setFormDate(dayKey());
    setFormTitle("");
    setFormDesc("");
    setFormError("");
    setModalOpen(true);
  }

  function openEditModal(meal: StaffMeal) {
    setEditingMeal(meal);
    setFormDate(meal.date);
    setFormTitle(meal.title);
    setFormDesc(meal.description);
    setFormError("");
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!formDate || !formTitle.trim()) return;
    setSaving(true);
    setFormError("");
    try {
      await saveMeal({
        ...(editingMeal ? { id: editingMeal.id } : {}),
        date: formDate,
        title: formTitle.trim(),
        description: formDesc.trim() || undefined,
      });
      setModalOpen(false);
    } catch (err: unknown) {
      setFormError(errorMessage(err, "Gericht konnte nicht gespeichert werden."));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleClosed(meal: StaffMeal) {
    setBusyId(`toggle:${meal.id}`);
    setError("");
    try {
      await setClosed({ id: meal.id, closed: !meal.closed });
    } catch (err: unknown) {
      setError(errorMessage(err, "Status konnte nicht geändert werden."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(meal: StaffMeal) {
    const signupHint = meal.signupCount > 0 ? ` (inkl. ${meal.signupCount} Anmeldungen)` : "";
    if (!window.confirm(`Gericht „${meal.title}“ am ${formatMealDate(meal.date)}${signupHint} wirklich löschen?`)) return;
    setBusyId(`delete:${meal.id}`);
    setError("");
    try {
      await removeMeal({ id: meal.id });
      if (expandedId === meal.id) setExpandedId(null);
    } catch (err: unknown) {
      setError(errorMessage(err, "Gericht konnte nicht gelöscht werden."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <AccordionSection
        title="QR-Code für Kinder"
        description="Ein fester QR-Code für alle kommenden Gerichte – zum Ausdrucken oder Teilen"
        meta="QR"
      >
        <div className="qr-login">
          <p className="muted">
            Dieser QR-Code führt immer zur öffentlichen Seite <code>{publicUrl}</code>. Kinder sehen dort automatisch alle
            aktuellen Gerichte und können sich mit Namen eintragen – fremde Namen bleiben für sie unsichtbar.
          </p>
          <div className="qr-result">
            <QrCode text={publicUrl} label="QR-Code zur öffentlichen Essensanmeldung" />
            <div className="button-row">
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setQrError("");
                  downloadQrPoster(publicUrl).catch(() =>
                    setQrError("Das QR-Plakat konnte nicht gespeichert werden. Bitte erneut versuchen.")
                  );
                }}
              >
                QR-Plakat speichern (PNG)
              </button>
              <Link href="/essen" target="_blank" rel="noopener noreferrer" className="secondary-button">
                Öffentliche Seite öffnen
              </Link>
            </div>
            <CopyButton value={publicUrl} label="Link kopieren" copiedLabel="Link kopiert" />
          </div>
          {qrError && <p role="alert" className="error-message">{qrError}</p>}
        </div>
      </AccordionSection>

      <section className="events-manager-section analytics-panel" aria-label="Gerichte und Anmeldungen">
        <div className="events-manager-header">
          <div>
            <h3>Gerichte &amp; Anmeldungen</h3>
            <p>Gerichte für einzelne Tage planen und Anmeldungen live verfolgen</p>
          </div>
          <div className="header-actions">
            <button type="button" className="primary-button btn-small" onClick={openAddModal}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Gericht
            </button>
          </div>
        </div>

        {error && <p role="alert" className="error-message">{error}</p>}

        <SegmentedControl
          className="events-view-switch"
          label="Ansicht"
          value={view}
          onValueChange={(value) => setView(value as "upcoming" | "past")}
          options={[
            { value: "upcoming", label: `Kommend (${upcoming.length})` },
            { value: "past", label: `Vergangen (${past.length})` },
          ]}
        />

        {meals === undefined ? (
          <p className="analytics-note">Gerichte werden geladen …</p>
        ) : visibleMeals.length === 0 ? (
          <p className="events-empty">
            {view === "upcoming"
              ? <>Noch kein Gericht geplant. Lege oben über <strong>Gericht</strong> das erste an.</>
              : "Keine vergangenen Gerichte."}
          </p>
        ) : (
          <div className="meal-staff-list">
            {visibleMeals.map((meal) => {
              const badge = relativeDayBadge(meal.date, todayStr);
              const isExpanded = expandedId === meal.id;
              return (
                <article key={meal.id} className={`meal-staff-row ${badge === "Heute" ? "is-today" : ""}`}>
                  <div className="meal-staff-top">
                    <div className="meal-staff-main">
                      <div className="meal-date-group">
                        <span className="meal-date-label">{formatMealDate(meal.date)}</span>
                        {badge && <span className={`status-pill ${badge === "Heute" ? "active" : ""}`}>{badge}</span>}
                        <span className={`status-pill ${meal.closed ? "open" : "active"}`}>
                          {meal.closed ? "Geschlossen" : "Offen"}
                        </span>
                      </div>
                      <strong className="meal-staff-title">{meal.title}</strong>
                      {meal.description && <p className="muted">{meal.description}</p>}
                    </div>

                    <div className="event-action-col">
                      <button
                        type="button"
                        className="event-edit-btn"
                        title="Gericht bearbeiten"
                        aria-label={`Gericht „${meal.title}“ bearbeiten`}
                        onClick={() => openEditModal(meal)}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                          <path d="m15 5 4 4" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="event-delete-btn"
                        title="Gericht löschen"
                        aria-label={`Gericht „${meal.title}“ löschen`}
                        disabled={busyId !== null}
                        onClick={() => void handleDelete(meal)}
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="meal-staff-bar">
                    <button
                      type="button"
                      className="secondary-button btn-small meal-expand-btn"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : meal.id)}
                    >
                      <span className="meal-staff-count-badge tnum">{meal.signupCount}</span>
                      <span>{meal.signupCount === 1 ? "Anmeldung" : "Anmeldungen"}</span>
                      <span aria-hidden="true">{isExpanded ? "▴" : "▾"}</span>
                    </button>

                    {view === "upcoming" && (
                      <LoadingButton
                        type="button"
                        className="secondary-button btn-small"
                        busy={busyId === `toggle:${meal.id}`}
                        busyLabel="…"
                        disabled={busyId !== null}
                        onClick={() => void handleToggleClosed(meal)}
                      >
                        {meal.closed ? "Wieder öffnen" : "Anmeldung schließen"}
                      </LoadingButton>
                    )}
                  </div>

                  {isExpanded && <MealSignupList meal={meal} />}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        open={modalOpen}
        onClose={() => { if (!saving) setModalOpen(false); }}
        title={editingMeal ? "Gericht bearbeiten" : "Neues Gericht eintragen"}
        maxWidth={480}
        className="interior-modal"
        showClose={!saving}
      >
        <form onSubmit={(e) => void handleSave(e)} className="modal-form">
          <label>
            Datum
            <input type="date" required value={formDate} onChange={(e) => setFormDate(e.target.value)} />
          </label>
          <FloatingLabelInput
            label="Gericht"
            required
            maxLength={MEAL_TITLE_MAX}
            value={formTitle}
            onChange={(value) => setFormTitle(value)}
          />
          <FloatingLabelInput
            label="Hinweis / Beschreibung (optional, z. B. vegetarisch, Uhrzeit)"
            maxLength={MEAL_DESC_MAX}
            value={formDesc}
            onChange={(value) => setFormDesc(value)}
          />
          {formError && <p role="alert" className="error-message">{formError}</p>}
          <div className="modal-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Abbrechen
            </button>
            <LoadingButton
              type="submit"
              className="primary-button"
              disabled={saving || !formTitle.trim() || !formDate}
              busy={saving}
              busyLabel="Speichern …"
            >
              {editingMeal ? "Änderung speichern" : "Gericht anlegen"}
            </LoadingButton>
          </div>
        </form>
      </Modal>
    </>
  );
}
