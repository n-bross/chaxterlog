"use client";
import { useEffect } from "react";

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const isField = (target: EventTarget | null): target is Field =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;

// A field's own hint (title or aria-describedby) explains its format best.
function hint(field: Field) {
  if (field.title) return field.title;
  const ids = field.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(" ");
}

function message(field: Field) {
  const { validity } = field;
  const input = field instanceof HTMLInputElement ? field : null;
  if (validity.valueMissing) return input?.type === "date" ? "Bitte ein Datum wählen." : "Bitte ausfüllen.";
  if (validity.tooShort && !(field instanceof HTMLSelectElement)) return `Mindestens ${field.minLength} Zeichen (aktuell ${field.value.length}).`;
  if (validity.tooLong && !(field instanceof HTMLSelectElement)) return `Höchstens ${field.maxLength} Zeichen.`;
  if (validity.patternMismatch) return hint(field) || "Ungültiges Format.";
  if (validity.rangeUnderflow && input) return `Frühestens ${input.min}.`;
  if (validity.rangeOverflow && input) return `Spätestens ${input.max}.`;
  if (validity.stepMismatch && input) return input.step && input.step !== "any" ? `Bitte in Schritten von ${input.step} eingeben.` : "Ungültiger Wert.";
  if (validity.typeMismatch || validity.badInput) return "Ungültige Eingabe.";
  return "";
}

// Native validation bubbles follow the browser language; the app is German throughout.
// Only messages set here are cleared again; a field's own business validation stays untouched.
export default function GermanValidation() {
  useEffect(() => {
    const owned = new WeakMap<Field, string>();
    const release = (field: Field) => {
      if (owned.has(field) && field.validationMessage === owned.get(field)) field.setCustomValidity("");
      owned.delete(field);
    };
    const invalid = (event: Event) => {
      if (!isField(event.target)) return;
      const field = event.target;
      if (field.validity.customError && !owned.has(field)) return;
      release(field);
      const text = message(field);
      if (!text) return;
      field.setCustomValidity(text);
      owned.set(field, field.validationMessage);
    };
    const reset = (event: Event) => {
      if (isField(event.target)) release(event.target);
      // form.reset() changes values without input events.
      else if (event.target instanceof HTMLFormElement) Array.from(event.target.elements).filter(isField).forEach(release);
    };
    document.addEventListener("invalid", invalid, true);
    document.addEventListener("input", reset, true);
    document.addEventListener("change", reset, true);
    document.addEventListener("reset", reset, true);
    return () => {
      document.removeEventListener("invalid", invalid, true);
      document.removeEventListener("input", reset, true);
      document.removeEventListener("change", reset, true);
      document.removeEventListener("reset", reset, true);
    };
  }, []);
  return null;
}
