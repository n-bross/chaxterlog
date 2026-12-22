"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { dayKey } from "@/lib/tracking";
import { errorMessage } from "@/lib/errors";
import {
  buildBccMailtoHref,
  buildCookNotification,
  formatMealDate,
  formatWeekRange,
  groupMealsByWeek,
  isAllowedRecipeType,
  MEAL_ALLERGENS_MAX,
  MEAL_DESC_MAX,
  MEAL_EMAIL_MAX,
  MEAL_NAME_MAX,
  MEAL_PHONE_MAX,
  MEAL_PRICE_MAX,
  MEAL_RECIPE_MAX_BYTES,
  MEAL_TIME_MAX,
  MEAL_TITLE_MAX,
  normalizeMealName,
  relativeDayBadge,
  shiftIsoDate,
  weekDays,
  weekStart,
  type StaffMeal,
} from "@/lib/meals";
import QrCode, { qrSvg } from "./qr-code";
import { AccordionSection } from "./interior/accordion";
import { CopyButton } from "./interior/copy-button";
import { FloatingLabelInput } from "./interior/floating-label";
import { LoadingButton } from "./interior/loading-button";
import { Modal } from "./interior/modal";
import { SegmentedControl } from "./interior/segmented-control";
import PriceWatchSeasonPanel from "./pricewatch-season-panel";
import { monthFromDay, monthNameDe, seasonalItemsForMonth } from "@/lib/season";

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
  const [manualEmail, setManualEmail] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [showManualContact, setShowManualContact] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function handleAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleaned = normalizeMealName(manualName);
    if (!cleaned) return;
    setBusy("add");
    setError("");
    try {
      await addSignup({
        mealId: meal.id,
        name: cleaned,
        ...(manualEmail.trim() ? { email: manualEmail.trim() } : {}),
        ...(manualPhone.trim() ? { phone: manualPhone.trim() } : {}),
      });
      setManualName("");
      setManualEmail("");
      setManualPhone("");
      setShowManualContact(false);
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
    if (!window.confirm(`Alle ${meal.signupCount} Namen und Kontaktdaten für „${meal.title}“ unwiderruflich löschen?`)) return;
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
    ? `${formatMealDate(meal.date)}${meal.time ? ` (${meal.time})` : ""} – ${meal.title} (${signups.length}):\n${signups.map((s, idx) => `${idx + 1}. ${s.name}`).join("\n")}`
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
              <div className="meal-signup-info">
                <span className="meal-signup-name">{item.name}</span>
                {(item.email || item.phone) && (
                  <span className="meal-signup-contacts">
                    {item.email && <a href={`mailto:${encodeURIComponent(item.email)}`}>{item.email}</a>}
                    {item.phone && <a href={`tel:${item.phone.replace(/\s+/g, "")}`}>{item.phone}</a>}
                    {item.notifiedAt && <span className="status-pill active">Benachrichtigt</span>}
                  </span>
                )}
              </div>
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

      <form className="meal-manual-form" onSubmit={(e) => void handleAdd(e)}>
        <div className="meal-manual-add">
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
        </div>
        <button
          type="button"
          className="meal-manual-contact-toggle"
          onClick={() => setShowManualContact((v) => !v)}
        >
          {showManualContact ? "Kontaktfelder ausblenden" : "+ E-Mail oder Telefon mit angeben"}
        </button>
        {showManualContact && (
          <div className="form-row">
            <input
              type="email"
              value={manualEmail}
              onChange={(e) => setManualEmail(e.target.value)}
              maxLength={MEAL_EMAIL_MAX}
              placeholder="E-Mail (optional)"
              aria-label="E-Mail (optional)"
            />
            <input
              type="tel"
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              maxLength={MEAL_PHONE_MAX}
              placeholder="Telefon (optional)"
              aria-label="Telefon (optional)"
            />
          </div>
        )}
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

function MealNotifyModal({
  meal,
  autoEmailEnabled,
  onClose,
}: {
  meal: StaffMeal;
  autoEmailEnabled: boolean;
  onClose: () => void;
}) {
  const { isAuthenticated } = useConvexAuth();
  const signups = useQuery(api.meals.listSignups, isAuthenticated ? { mealId: meal.id } : "skip");
  const setConfirmed = useMutation(api.meals.setConfirmed);
  const sendCookNotifications = useAction(api.meals.sendCookNotifications);

  const [extraNote, setExtraNote] = useState("");
  const [busy, setBusy] = useState<"confirm" | "send" | null>(null);
  const [error, setError] = useState("");
  const [resultMsg, setResultMsg] = useState("");

  const emailRecipients = (signups ?? []).filter((s) => !!s.email);
  const unnotifiedEmails = emailRecipients.filter((s) => !s.notifiedAt);
  const phoneRecipients = (signups ?? []).filter((s) => !!s.phone);
  const { subject, body } = buildCookNotification(meal, extraNote);
  const mailtoHref = buildBccMailtoHref(
    emailRecipients.map((s) => s.email!),
    subject,
    body
  );

  async function toggleConfirmed() {
    setBusy("confirm");
    setError("");
    setResultMsg("");
    try {
      await setConfirmed({ id: meal.id, confirmed: !meal.confirmed });
      setResultMsg(
        !meal.confirmed
          ? "Als „Wird gekocht“ markiert – auf /essen sofort sichtbar."
          : "Bestätigung zurückgenommen."
      );
    } catch (err: unknown) {
      setError(errorMessage(err, "Status konnte nicht aktualisiert werden."));
    } finally {
      setBusy(null);
    }
  }

  async function handleAutoSend(includeAlreadyNotified: boolean) {
    setBusy("send");
    setError("");
    setResultMsg("");
    try {
      const res = await sendCookNotifications({
        mealId: meal.id,
        extraNote: extraNote.trim() || undefined,
        includeAlreadyNotified,
      });
      setResultMsg(
        res.failed > 0
          ? `${res.sent} E-Mails versendet, ${res.failed} fehlgeschlagen. Das Gericht ist als „Wird gekocht“ markiert.`
          : `${res.sent} ${res.sent === 1 ? "E-Mail" : "E-Mails"} erfolgreich versendet. Das Gericht ist als „Wird gekocht“ markiert.`
      );
    } catch (err: unknown) {
      setError(errorMessage(err, "E-Mail-Versand fehlgeschlagen."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="meal-notify-modal">
      <div className="meal-notify-status-row">
        <div>
          <strong>{meal.title}</strong>
          <p className="muted">
            {formatMealDate(meal.date)}
            {meal.time ? `, ${meal.time}` : ""}
            {meal.price ? ` · ${meal.price}` : ""}
          </p>
        </div>
        <LoadingButton
          type="button"
          className={meal.confirmed ? "secondary-button btn-small" : "primary-button btn-small"}
          busy={busy === "confirm"}
          busyLabel="…"
          disabled={busy !== null}
          onClick={() => void toggleConfirmed()}
        >
          {meal.confirmed ? "Wird gekocht ✓" : "Als „Wird gekocht“ markieren"}
        </LoadingButton>
      </div>

      <div className="meal-notify-summary">
        <span><strong className="tnum">{meal.signupCount}</strong> Anmeldungen gesamt</span>
        <span><strong className="tnum">{emailRecipients.length}</strong> mit E-Mail</span>
        <span><strong className="tnum">{phoneRecipients.length}</strong> mit Telefon</span>
      </div>

      <label>
        Zusätzlicher Hinweis (optional)
        <input
          type="text"
          value={extraNote}
          onChange={(e) => setExtraNote(e.target.value)}
          maxLength={240}
          placeholder="z. B. Bitte pünktlich um 15 Uhr da sein!"
        />
      </label>

      <div className="meal-notify-preview">
        <span className="meta">Nachrichtenvorschau</span>
        <pre>{body}</pre>
      </div>

      {autoEmailEnabled && emailRecipients.length > 0 && (
        <div className="meal-notify-auto-box">
          {unnotifiedEmails.length > 0 ? (
            <LoadingButton
              type="button"
              className="primary-button"
              busy={busy === "send"}
              busyLabel="E-Mails werden gesendet …"
              disabled={busy !== null}
              onClick={() => void handleAutoSend(false)}
            >
              {`${unnotifiedEmails.length} ${unnotifiedEmails.length === 1 ? "Kind" : "Kinder"} per E-Mail benachrichtigen`}
            </LoadingButton>
          ) : (
            <LoadingButton
              type="button"
              className="secondary-button"
              busy={busy === "send"}
              busyLabel="E-Mails werden gesendet …"
              disabled={busy !== null}
              onClick={() => void handleAutoSend(true)}
            >
              {`Alle ${emailRecipients.length} erneut per E-Mail benachrichtigen`}
            </LoadingButton>
          )}
        </div>
      )}

      <div className="meal-notify-actions">
        {emailRecipients.length > 0 && (
          <a
            href={mailtoHref}
            className={autoEmailEnabled ? "secondary-button" : "primary-button"}
            onClick={() => { if (!meal.confirmed) void setConfirmed({ id: meal.id, confirmed: true }); }}
          >
            E-Mail im Mailprogramm öffnen (BCC, {emailRecipients.length})
          </a>
        )}
        <CopyButton value={body} label="Nachricht kopieren (WhatsApp / SMS)" copiedLabel="Nachricht kopiert" />
      </div>

      {phoneRecipients.length > 0 && (
        <div className="meal-phone-list">
          <span className="meta">Telefonnummern ({phoneRecipients.length})</span>
          <ul>
            {phoneRecipients.map((person) => {
              const cleanTel = person.phone!.replace(/\s+/g, "");
              const smsHref = `sms:${cleanTel}?body=${encodeURIComponent(body)}`;
              return (
                <li key={person.id}>
                  <span><strong>{person.name}</strong> ({person.phone})</span>
                  <a href={smsHref} className="secondary-button btn-small">SMS</a>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {!autoEmailEnabled && (
        <p className="muted">
          Tipp: Für automatischen 1-Klick-E-Mail-Versand direkt aus ChaxterLog einfach in Convex{" "}
          <code>RESEND_API_KEY</code> und <code>MEAL_NOTIFY_FROM</code> setzen. Bis dahin funktioniert der BCC-E-Mail-Button und SMS/WhatsApp sofort.
        </p>
      )}

      {resultMsg && <p role="status" className="meal-inline-notice">{resultMsg}</p>}
      {error && <p role="alert" className="error-message">{error}</p>}

      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={onClose}>Schließen</button>
      </div>
    </div>
  );
}

export default function MealsManager() {
  const { isAuthenticated } = useConvexAuth();
  const meals = useQuery(api.meals.listForStaff, isAuthenticated ? {} : "skip");
  const notifyStatus = useQuery(api.meals.notificationStatus, isAuthenticated ? {} : "skip");
  const generateUploadUrl = useMutation(api.meals.generateRecipeUploadUrl);
  const saveMeal = useMutation(api.meals.save);
  const setClosed = useMutation(api.meals.setClosed);
  const removeMeal = useMutation(api.meals.remove);

  const [publicUrl, setPublicUrl] = useState("/essen");
  const [view, setView] = useState<"upcoming" | "week" | "season" | "past">("upcoming");
  const [activeWeek, setActiveWeek] = useState(() => weekStart(dayKey()));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notifyMealId, setNotifyMealId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [qrError, setQrError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add/Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMeal, setEditingMeal] = useState<StaffMeal | null>(null);
  const [formDate, setFormDate] = useState(() => dayKey());
  const [formTime, setFormTime] = useState("");
  const [formPrice, setFormPrice] = useState("");
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formAllergens, setFormAllergens] = useState("");
  const [formSeasonal, setFormSeasonal] = useState(false);
  const [recipeFile, setRecipeFile] = useState<File | null>(null);
  const [removeExistingRecipe, setRemoveExistingRecipe] = useState(false);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPublicUrl(`${window.location.origin}/essen`);
  }, []);

  const todayStr = dayKey();
  const currentWeekMonday = weekStart(todayStr);
  const days = useMemo(() => weekDays(activeWeek), [activeWeek]);

  const upcoming = useMemo(
    () =>
      (meals ?? [])
        .filter((m) => m.date >= todayStr)
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.createdAt.localeCompare(b.createdAt)),
    [meals, todayStr]
  );

  const past = useMemo(
    () =>
      (meals ?? [])
        .filter((m) => m.date < todayStr)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    [meals, todayStr]
  );

  const upcomingGroups = useMemo(() => groupMealsByWeek(upcoming, todayStr), [upcoming, todayStr]);
  const pastGroups = useMemo(() => groupMealsByWeek(past, todayStr), [past, todayStr]);

  const mealsByDate = useMemo(() => {
    const map = new Map<string, StaffMeal[]>();
    for (const meal of meals ?? []) {
      const list = map.get(meal.date);
      if (list) list.push(meal);
      else map.set(meal.date, [meal]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.time.localeCompare(b.time) || a.createdAt.localeCompare(b.createdAt));
    }
    return map;
  }, [meals]);

  const notifyMeal = useMemo(
    () => (notifyMealId ? (meals ?? []).find((m) => m.id === notifyMealId) ?? null : null),
    [meals, notifyMealId]
  );

  function openAddModal(presetDate?: string, preset?: { title?: string; description?: string; seasonal?: boolean }) {
    setEditingMeal(null);
    setFormDate(presetDate || dayKey());
    setFormTime("");
    setFormPrice("");
    setFormTitle(preset?.title ?? "");
    setFormDesc(preset?.description ?? "");
    setFormAllergens("");
    setFormSeasonal(Boolean(preset?.seasonal));
    setRecipeFile(null);
    setRemoveExistingRecipe(false);
    setFormError("");
    setModalOpen(true);
  }

  function openEditModal(meal: StaffMeal) {
    setEditingMeal(meal);
    setFormDate(meal.date);
    setFormTime(meal.time);
    setFormPrice(meal.price);
    setFormTitle(meal.title);
    setFormDesc(meal.description);
    setFormAllergens(meal.allergens);
    setFormSeasonal(meal.seasonal);
    setRecipeFile(null);
    setRemoveExistingRecipe(false);
    setFormError("");
    setModalOpen(true);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    if (!isAllowedRecipeType(file.type)) {
      setFormError("Bitte nur PDF, JPG, PNG oder WebP als Rezept hochladen.");
      return;
    }
    if (file.size > MEAL_RECIPE_MAX_BYTES) {
      setFormError("Die Rezeptdatei darf höchstens 8 MB groß sein.");
      return;
    }
    setFormError("");
    setRecipeFile(file);
    setRemoveExistingRecipe(false);
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!formDate || !formTitle.trim()) return;
    setSaving(true);
    setFormError("");
    try {
      let uploadedStorageId: Id<"_storage"> | undefined;
      if (recipeFile) {
        const uploadUrl = await generateUploadUrl({});
        const uploadRes = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": recipeFile.type },
          body: recipeFile,
        });
        if (!uploadRes.ok) throw new Error("Rezept-Upload fehlgeschlagen.");
        const body = (await uploadRes.json()) as { storageId?: string };
        if (!body.storageId) throw new Error("Rezept-Upload unvollständig.");
        uploadedStorageId = body.storageId as Id<"_storage">;
      }

      await saveMeal({
        ...(editingMeal ? { id: editingMeal.id } : {}),
        date: formDate,
        time: formTime.trim() || undefined,
        price: formPrice.trim() || undefined,
        title: formTitle.trim(),
        description: formDesc.trim() || undefined,
        allergens: formAllergens.trim() || undefined,
        seasonal: formSeasonal,
        ...(uploadedStorageId
          ? { recipeStorageId: uploadedStorageId, recipeFileName: recipeFile?.name, recipeContentType: recipeFile?.type }
          : {}),
        ...(removeExistingRecipe && !uploadedStorageId ? { removeRecipe: true } : {}),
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
      if (notifyMealId === meal.id) setNotifyMealId(null);
    } catch (err: unknown) {
      setError(errorMessage(err, "Gericht konnte nicht gelöscht werden."));
    } finally {
      setBusyId(null);
    }
  }

  function renderMealRow(meal: StaffMeal, showDateLabel: boolean) {
    const badge = relativeDayBadge(meal.date, todayStr);
    const isExpanded = expandedId === meal.id;
    const isPastMeal = meal.date < todayStr;
    return (
      <article key={meal.id} className={`meal-staff-row ${badge === "Heute" && showDateLabel ? "is-today" : ""}`}>
        <div className="meal-staff-top">
          <div className="meal-staff-main">
            <div className="meal-date-group">
              {showDateLabel && <span className="meal-date-label">{formatMealDate(meal.date)}</span>}
              {showDateLabel && badge && <span className={`status-pill ${badge === "Heute" ? "active" : ""}`}>{badge}</span>}
              {meal.time && <span className="status-pill tnum">{meal.time}</span>}
              {meal.price && <span className="status-pill tnum">{meal.price}</span>}
              <span className={`status-pill ${meal.closed ? "open" : "active"}`}>
                {meal.closed ? "Geschlossen" : "Offen"}
              </span>
              {meal.seasonal && <span className="status-pill active">Saisonal</span>}
              {meal.confirmed && <span className="status-pill meal-cooked-pill">Wird gekocht</span>}
            </div>
            <strong className="meal-staff-title">{meal.title}</strong>
            {meal.description && <p className="muted">{meal.description}</p>}
            {(meal.allergens || meal.recipeUrl) && (
              <div className="meal-staff-recipe-line">
                {meal.allergens && <span className="muted">Zutaten/Allergene: {meal.allergens}</span>}
                {meal.recipeUrl && (
                  <a href={meal.recipeUrl} target="_blank" rel="noopener noreferrer" className="meal-recipe-link">
                    Rezept: {meal.recipeFileName ?? "Datei öffnen"}
                  </a>
                )}
              </div>
            )}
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

          {!isPastMeal && (
            <>
              <button
                type="button"
                className="secondary-button btn-small"
                onClick={() => setNotifyMealId(meal.id)}
              >
                {meal.confirmed ? "Benachrichtigen ✓" : "Wir kochen / Benachrichtigen"}
              </button>

              <LoadingButton
                type="button"
                className="secondary-button btn-small"
                busy={busyId === `toggle:${meal.id}`}
                busyLabel="…"
                disabled={busyId !== null}
                onClick={() => void handleToggleClosed(meal)}
              >
                {meal.closed ? "Wieder öffnen" : "Schließen"}
              </LoadingButton>
            </>
          )}
        </div>

        {isExpanded && <MealSignupList meal={meal} />}
      </article>
    );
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
            Dieser QR-Code führt immer zur öffentlichen Seite <code>{publicUrl}</code>. Kinder sehen dort den Wochenplan mit
            Uhrzeit, Preis und Rezept und können sich direkt eintragen – fremde Namen bleiben für sie unsichtbar.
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
            <h3>Gerichte &amp; Wochenplan</h3>
            <p>Gerichte mit Uhrzeit, Preis und Rezept planen und Kinder benachrichtigen</p>
          </div>
          <div className="header-actions">
            <button type="button" className="primary-button btn-small" onClick={() => openAddModal()}>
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
          onValueChange={(value) => setView(value as "upcoming" | "week" | "season" | "past")}
          options={[
            { value: "upcoming", label: `Kommend (${upcoming.length})` },
            { value: "week", label: "Wochenraster" },
            { value: "season", label: "Saison & Angebote" },
            { value: "past", label: `Vergangen (${past.length})` },
          ]}
        />

        {view === "season" ? (
          <PriceWatchSeasonPanel
            onPlanMeal={(preset) => openAddModal(todayStr, preset)}
          />
        ) : meals === undefined ? (
          <p className="analytics-note">Gerichte werden geladen …</p>
        ) : view === "week" ? (
          <div className="meal-staff-week">
            <div className="meal-week-header">
              <span className="meal-week-range tnum">{formatWeekRange(activeWeek)}</span>
              <div className="meal-week-nav">
                <button
                  type="button"
                  className="period-arrow"
                  aria-label="Vorherige Woche"
                  onClick={() => setActiveWeek(shiftIsoDate(activeWeek, -7))}
                >
                  ←
                </button>
                {activeWeek !== currentWeekMonday && (
                  <button
                    type="button"
                    className="secondary-button btn-small"
                    onClick={() => setActiveWeek(currentWeekMonday)}
                  >
                    Diese Woche
                  </button>
                )}
                <button
                  type="button"
                  className="period-arrow"
                  aria-label="Nächste Woche"
                  onClick={() => setActiveWeek(shiftIsoDate(activeWeek, 7))}
                >
                  →
                </button>
              </div>
            </div>

            <div className="meal-week-board">
              {days.map((d) => {
                const dayMeals = mealsByDate.get(d.date) ?? [];
                const isToday = d.date === todayStr;
                return (
                  <div key={d.date} className={`meal-week-day ${isToday ? "is-today" : ""} ${dayMeals.length > 0 ? "has-meals" : ""}`}>
                    <div className="meal-week-day-head">
                      <div className="meal-date-group">
                        <span className="meal-week-day-label">
                          {d.weekday}, {d.dayNum}. {d.monthShort}
                        </span>
                        {isToday && <span className="status-pill active">Heute</span>}
                      </div>
                      <button
                        type="button"
                        className="meal-day-add-btn"
                        onClick={() => openAddModal(d.date)}
                      >
                        + Gericht
                      </button>
                    </div>
                    {dayMeals.length > 0 && (
                      <div className="meal-week-day-items">
                        {dayMeals.map((meal) => renderMealRow(meal, false))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (view === "upcoming" ? upcoming : past).length === 0 ? (
          <p className="events-empty">
            {view === "upcoming"
              ? <>Noch kein Gericht geplant. Lege oben über <strong>Gericht</strong> das erste an.</>
              : "Keine vergangenen Gerichte."}
          </p>
        ) : (
          <div className="meal-staff-weeks">
            {(view === "upcoming" ? upcomingGroups : pastGroups).map((group) => (
              <section key={group.weekMonday} className={`meal-staff-week-group ${group.isCurrentWeek ? "" : "is-other-week"}`}>
                <div className="meal-week-divider">
                  <div className="meal-week-divider-main">
                    <span className={`meal-week-kw tnum ${group.isCurrentWeek ? "" : "is-new"}`}>{group.kw}</span>
                    <h4 className="meal-week-title">{group.heading}</h4>
                  </div>
                  <span className="meal-week-span tnum">{group.range}</span>
                </div>
                <div className="meal-staff-list">
                  {group.items.map((meal) => renderMealRow(meal, true))}
                </div>
              </section>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={modalOpen}
        onClose={() => { if (!saving) setModalOpen(false); }}
        title={editingMeal ? "Gericht bearbeiten" : "Neues Gericht eintragen"}
        maxWidth={520}
        className="interior-modal"
        showClose={!saving}
      >
        <form onSubmit={(e) => void handleSave(e)} className="modal-form">
          <div className="form-row">
            <label>
              Datum
              <input type="date" required value={formDate} onChange={(e) => setFormDate(e.target.value)} />
            </label>
            <label>
              Uhrzeit (optional)
              <input
                type="text"
                value={formTime}
                onChange={(e) => setFormTime(e.target.value)}
                maxLength={MEAL_TIME_MAX}
                placeholder="z. B. 15:00 Uhr"
              />
            </label>
          </div>

          <FloatingLabelInput
            label="Gericht"
            required
            maxLength={MEAL_TITLE_MAX}
            value={formTitle}
            onChange={(value) => setFormTitle(value)}
          />

          <div className="form-row">
            <FloatingLabelInput
              label="Preis (optional, z. B. 2,50 €)"
              maxLength={MEAL_PRICE_MAX}
              value={formPrice}
              onChange={(value) => setFormPrice(value)}
            />
            <FloatingLabelInput
              label="Kurzhinweis (optional)"
              maxLength={MEAL_DESC_MAX}
              value={formDesc}
              onChange={(value) => setFormDesc(value)}
            />
          </div>

          <label>
            Zutaten &amp; Allergene (optional, für Kinder/Eltern sichtbar)
            <textarea
              rows={2}
              value={formAllergens}
              onChange={(e) => setFormAllergens(e.target.value)}
              maxLength={MEAL_ALLERGENS_MAX}
              placeholder="z. B. Weizen, Milch, Ei, ohne Nüsse"
            />
          </label>

          {(() => {
            const m = monthFromDay(formDate || todayStr);
            const tips = seasonalItemsForMonth(m).filter((i) => i.availability === "peak").slice(0, 8);
            return (
              <div className="meal-modal-season">
                <label className="pw-seasonal-check">
                  <input
                    type="checkbox"
                    checked={formSeasonal}
                    onChange={(e) => setFormSeasonal(e.target.checked)}
                  />
                  <span>Als saisonales Gericht kennzeichnen (auf /essen sichtbar)</span>
                </label>
                {tips.length > 0 && (
                  <p className="muted">
                    In Saison im {monthNameDe(m)}: {tips.map((i) => i.name).join(", ")}
                  </p>
                )}
              </div>
            );
          })()}

          <div className="meal-upload-field">
            <span className="field-label">Rezept hochladen (optional, PDF oder Foto bis 8 MB)</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="meal-upload-row">
              <button
                type="button"
                className="secondary-button btn-small"
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
              >
                {recipeFile || (editingMeal?.recipeUrl && !removeExistingRecipe) ? "Anderes Rezept wählen" : "Rezept-Datei auswählen"}
              </button>
              {recipeFile ? (
                <span className="meal-upload-name">
                  {recipeFile.name}
                  <button type="button" className="meal-upload-clear" onClick={() => setRecipeFile(null)}>Entfernen</button>
                </span>
              ) : editingMeal?.recipeUrl && !removeExistingRecipe ? (
                <span className="meal-upload-name">
                  <a href={editingMeal.recipeUrl} target="_blank" rel="noopener noreferrer">
                    {editingMeal.recipeFileName ?? "Aktuelles Rezept"}
                  </a>
                  <button type="button" className="meal-upload-clear" onClick={() => setRemoveExistingRecipe(true)}>Entfernen</button>
                </span>
              ) : (
                <span className="muted">Keine Datei gewählt</span>
              )}
            </div>
          </div>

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

      <Modal
        open={!!notifyMeal}
        onClose={() => setNotifyMealId(null)}
        title="Wir kochen – Kinder benachrichtigen"
        maxWidth={540}
        className="interior-modal"
      >
        {notifyMeal && (
          <MealNotifyModal
            meal={notifyMeal}
            autoEmailEnabled={notifyStatus?.autoEmailEnabled ?? false}
            onClose={() => setNotifyMealId(null)}
          />
        )}
      </Modal>
    </>
  );
}
