import { ConvexError, v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { requireActor } from "./auth";
import { sha256 } from "./apiTokens";
import { validDay } from "../lib/export";
import { dayKey } from "../lib/tracking";
import {
  MAX_RECEIPT_CHECKS,
  buildCookNotification,
  isAllowedRecipeType,
  MAX_SIGNUPS_PER_MEAL,
  PUBLIC_SIGNUP_BURST_MAX,
  PUBLIC_SIGNUP_BURST_WINDOW_MS,
  MEAL_ALLERGENS_MAX,
  MEAL_DESC_MAX,
  MEAL_NAME_MAX,
  MEAL_PRICE_MAX,
  MEAL_RECIPE_MAX_BYTES,
  MEAL_TIME_MAX,
  MEAL_TITLE_MAX,
  normalizeMealName,
  normalizeMealText,
  normalizeOptionalEmail,
  normalizeOptionalPhone,
} from "../lib/meals";

function randomHex(bytesLength = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(bytesLength));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function toPublicMeal(ctx: QueryCtx, meal: Doc<"meals">) {
  const recipeUrl = meal.recipeStorageId ? await ctx.storage.getUrl(meal.recipeStorageId) : null;
  return {
    id: meal.id,
    date: meal.date,
    time: meal.time ?? "",
    price: meal.price ?? "",
    title: meal.title,
    description: meal.description ?? "",
    allergens: meal.allergens ?? "",
    recipeUrl,
    recipeFileName: meal.recipeFileName ?? null,
    recipeContentType: meal.recipeContentType ?? null,
    seasonal: meal.seasonal ?? false,
    confirmed: meal.confirmed ?? false,
    closed: meal.closed,
    signupCount: meal.signupCount,
  };
}

/**
 * Public query for the QR-code page (/essen).
 * Intentionally returns ONLY meal details, recipe URL, and aggregate counts — never children's names, contacts, or staff usernames.
 */
export const publicList = query({
  args: { fromDate: v.string(), toDate: v.optional(v.string()) },
  handler: async (ctx, { fromDate, toDate }) => {
    if (!validDay(fromDate)) return [];
    if (toDate !== undefined && !validDay(toDate)) return [];
    const meals = await ctx.db
      .query("meals")
      .withIndex("by_date", (q) =>
        toDate !== undefined ? q.gte("date", fromDate).lte("date", toDate) : q.gte("date", fromDate)
      )
      .take(100);
    return await Promise.all(meals.map((meal) => toPublicMeal(ctx, meal)));
  },
});

/**
 * Public mutation: a visitor enters their name (and optional email/phone for cooking confirmation) for an upcoming open meal.
 * Returns a one-time cancelToken (only its SHA-256 hash is stored) so the same device can cancel its own entry.
 */
export const signup = mutation({
  args: {
    mealId: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
  },
  handler: async (ctx, { mealId, name, email, phone }) => {
    const cleanedName = normalizeMealName(name);
    if (!cleanedName || cleanedName.length > MEAL_NAME_MAX) {
      throw new ConvexError(`Bitte gib deinen Namen ein (höchstens ${MEAL_NAME_MAX} Zeichen).`);
    }
    const parsedEmail = normalizeOptionalEmail(email);
    if (parsedEmail.invalid) {
      throw new ConvexError("Bitte gib eine gültige E-Mail-Adresse ein oder lass das Feld leer.");
    }
    const parsedPhone = normalizeOptionalPhone(phone);
    if (parsedPhone.invalid) {
      throw new ConvexError("Bitte gib eine gültige Telefonnummer ein oder lass das Feld leer.");
    }

    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", mealId))
      .unique();
    if (!meal) throw new ConvexError("Dieses Gericht gibt es nicht mehr.");
    if (meal.closed) throw new ConvexError("Die Anmeldung für dieses Gericht ist bereits geschlossen.");
    if (meal.date < dayKey()) throw new ConvexError("Für vergangene Tage ist keine Anmeldung mehr möglich.");
    if (meal.signupCount >= MAX_SIGNUPS_PER_MEAL) {
      throw new ConvexError("Die maximale Anzahl an Anmeldungen für dieses Gericht ist erreicht.");
    }
    // Anonymous mutation without per-client identity: throttle bursts per meal so one visitor
    // cannot fill every place in seconds. Staff signups (addSignupForStaff) are not throttled.
    const now = Date.now();
    const recent = await ctx.db
      .query("mealSignups")
      .withIndex("by_mealId_and_createdAt", (q) =>
        q.eq("mealId", meal._id).gt("createdAt", now - PUBLIC_SIGNUP_BURST_WINDOW_MS)
      )
      .take(PUBLIC_SIGNUP_BURST_MAX);
    if (recent.filter((item) => item.cancelTokenHash !== "").length >= PUBLIC_SIGNUP_BURST_MAX) {
      throw new ConvexError("Gerade melden sich sehr viele an. Bitte versuch es in ein paar Minuten noch einmal.");
    }

    const signupId = crypto.randomUUID();
    const cancelToken = randomHex(20);
    const cancelTokenHash = await sha256(cancelToken);

    await ctx.db.insert("mealSignups", {
      id: signupId,
      mealId: meal._id,
      name: cleanedName,
      email: parsedEmail.value,
      phone: parsedPhone.value,
      cancelTokenHash,
      createdAt: now,
    });
    await ctx.db.patch(meal._id, { signupCount: meal.signupCount + 1 });

    return {
      signupId,
      mealId: meal.id,
      name: cleanedName,
      cancelToken,
      hasContact: Boolean(parsedEmail.value || parsedPhone.value),
    };
  },
});

/**
 * Public query: tells a device which of its locally saved receipts still belong to an active signup
 * for an upcoming meal. Removed, cleared or past signups are omitted so the client can prune them.
 * Only returns signup ids the caller already knows; no names or other people's data.
 */
export const activeReceipts = query({
  args: {
    fromDate: v.string(),
    receipts: v.array(v.object({ mealId: v.string(), cancelToken: v.string() })),
  },
  handler: async (ctx, { fromDate, receipts }) => {
    if (!validDay(fromDate)) return [];
    const active: string[] = [];
    for (const { mealId, cancelToken } of receipts.slice(0, MAX_RECEIPT_CHECKS)) {
      if (!cancelToken || cancelToken.length > 128) continue;
      const meal = await ctx.db
        .query("meals")
        .withIndex("by_uuid", (q) => q.eq("id", mealId))
        .unique();
      if (!meal || meal.date < fromDate) continue;
      const hash = await sha256(cancelToken);
      const signupDoc = await ctx.db
        .query("mealSignups")
        .withIndex("by_mealId_and_cancelTokenHash", (q) =>
          q.eq("mealId", meal._id).eq("cancelTokenHash", hash)
        )
        .unique();
      if (signupDoc) active.push(signupDoc.id);
    }
    return active;
  },
});

/**
 * Public mutation: cancels a signup using the device-held cancelToken returned by `signup`.
 */
export const cancelSignup = mutation({
  args: { mealId: v.string(), cancelToken: v.string() },
  handler: async (ctx, { mealId, cancelToken }) => {
    if (!cancelToken || cancelToken.length > 128) return { removed: false };
    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", mealId))
      .unique();
    if (!meal) return { removed: false };

    const hash = await sha256(cancelToken);
    const existing = await ctx.db
      .query("mealSignups")
      .withIndex("by_mealId_and_cancelTokenHash", (q) =>
        q.eq("mealId", meal._id).eq("cancelTokenHash", hash)
      )
      .unique();
    if (!existing) return { removed: false };

    if (meal.closed || meal.date < dayKey()) {
      throw new ConvexError(
        "Die Anmeldung ist bereits geschlossen. Sag dem Team im Café Bescheid, falls du doch nicht kommst."
      );
    }

    await ctx.db.delete(existing._id);
    await ctx.db.patch(meal._id, { signupCount: Math.max(0, meal.signupCount - 1) });
    return { removed: true };
  },
});

/**
 * Staff query: lists meals (newest date first) for the management view (/essen/verwalten).
 */
export const listForStaff = query({
  args: {},
  handler: async (ctx) => {
    await requireActor(ctx);
    const meals = await ctx.db
      .query("meals")
      .withIndex("by_date")
      .order("desc")
      .take(200);
    return await Promise.all(
      meals.map(async (meal) => ({
        ...(await toPublicMeal(ctx, meal)),
        notifiedAt: meal.notifiedAt ?? null,
        createdAt: meal.createdAt,
        createdBy: meal.createdBy,
      }))
    );
  },
});

/**
 * Staff query: reports whether automated email dispatch (Resend) is configured on this deployment.
 */
export const notificationStatus = query({
  args: {},
  handler: async (ctx) => {
    await requireActor(ctx);
    return {
      autoEmailEnabled: Boolean(process.env.RESEND_API_KEY && process.env.MEAL_NOTIFY_FROM),
    };
  },
});

/**
 * Staff query: lists all children's names and optional contact details registered for one meal.
 */
export const listSignups = query({
  args: { mealId: v.string() },
  handler: async (ctx, { mealId }) => {
    await requireActor(ctx);
    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", mealId))
      .unique();
    if (!meal) return [];
    const signups = await ctx.db
      .query("mealSignups")
      .withIndex("by_mealId", (q) => q.eq("mealId", meal._id))
      .take(MAX_SIGNUPS_PER_MEAL);
    return signups.map((item) => ({
      id: item.id,
      name: item.name,
      email: item.email ?? null,
      phone: item.phone ?? null,
      notifiedAt: item.notifiedAt ?? null,
      createdAt: item.createdAt,
    }));
  },
});

/**
 * Staff mutation: creates a signed Convex Storage upload URL for a recipe file (PDF or image).
 */
export const generateRecipeUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireActor(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * Staff mutation: creates a new meal or updates an existing meal's details and optional recipe file.
 */
export const save = mutation({
  args: {
    id: v.optional(v.string()),
    date: v.string(),
    time: v.optional(v.string()),
    price: v.optional(v.string()),
    title: v.string(),
    description: v.optional(v.string()),
    allergens: v.optional(v.string()),
    recipeStorageId: v.optional(v.id("_storage")),
    recipeFileName: v.optional(v.string()),
    recipeContentType: v.optional(v.string()),
    removeRecipe: v.optional(v.boolean()),
    seasonal: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    { id, date, time, price, title, description, allergens, recipeStorageId, recipeFileName, recipeContentType, removeRecipe, seasonal }
  ) => {
    const actor = await requireActor(ctx);
    const cleanedTitle = normalizeMealText(title);
    const cleanedTime = normalizeMealText(time ?? "");
    const cleanedPrice = normalizeMealText(price ?? "");
    const cleanedDesc = normalizeMealText(description ?? "");
    const cleanedAllergens = normalizeMealText(allergens ?? "");
    const cleanedFileName = normalizeMealName(recipeFileName ?? "").slice(0, 120);

    if (
      !validDay(date) ||
      date < "2000-01-01" ||
      date > "2100-12-31" ||
      !cleanedTitle ||
      cleanedTitle.length > MEAL_TITLE_MAX ||
      cleanedTime.length > MEAL_TIME_MAX ||
      cleanedPrice.length > MEAL_PRICE_MAX ||
      cleanedDesc.length > MEAL_DESC_MAX ||
      cleanedAllergens.length > MEAL_ALLERGENS_MAX
    ) {
      throw new ConvexError("Bitte Datum und gültige Angaben zum Gericht eingeben.");
    }

    let verifiedRecipe: { storageId: typeof recipeStorageId; fileName: string; contentType: string } | null = null;
    if (recipeStorageId) {
      const meta = await ctx.db.system.get("_storage", recipeStorageId);
      if (!meta) {
        throw new ConvexError("Die hochgeladene Rezeptdatei wurde nicht gefunden. Bitte erneut hochladen.");
      }
      const effectiveType = meta.contentType ?? recipeContentType;
      if (meta.size > MEAL_RECIPE_MAX_BYTES || !isAllowedRecipeType(effectiveType)) {
        throw new ConvexError("Rezepte dürfen nur PDF, JPG, PNG oder WebP bis maximal 8 MB sein.");
      }
      verifiedRecipe = {
        storageId: recipeStorageId,
        fileName: cleanedFileName || (effectiveType === "application/pdf" ? "rezept.pdf" : "rezept"),
        contentType: effectiveType!,
      };
    }

    if (id !== undefined) {
      const existing = await ctx.db
        .query("meals")
        .withIndex("by_uuid", (q) => q.eq("id", id))
        .unique();
      if (!existing) {
        if (recipeStorageId) await ctx.storage.delete(recipeStorageId);
        throw new ConvexError("Dieses Gericht wurde inzwischen gelöscht.");
      }

      const oldStorageId = existing.recipeStorageId;
      let nextStorageId = oldStorageId;
      let nextFileName = existing.recipeFileName;
      let nextContentType = existing.recipeContentType;

      if (verifiedRecipe) {
        nextStorageId = verifiedRecipe.storageId;
        nextFileName = verifiedRecipe.fileName;
        nextContentType = verifiedRecipe.contentType;
        if (oldStorageId && oldStorageId !== nextStorageId) {
          await ctx.storage.delete(oldStorageId);
        }
      } else if (removeRecipe) {
        if (oldStorageId) await ctx.storage.delete(oldStorageId);
        nextStorageId = undefined;
        nextFileName = undefined;
        nextContentType = undefined;
      }

      await ctx.db.patch(existing._id, {
        date,
        time: cleanedTime || undefined,
        price: cleanedPrice || undefined,
        title: cleanedTitle,
        description: cleanedDesc || undefined,
        allergens: cleanedAllergens || undefined,
        recipeStorageId: nextStorageId,
        recipeFileName: nextFileName,
        recipeContentType: nextContentType,
        ...(seasonal !== undefined ? { seasonal } : {}),
      });
      return { id: existing.id };
    }

    const newId = crypto.randomUUID();
    await ctx.db.insert("meals", {
      id: newId,
      date,
      time: cleanedTime || undefined,
      price: cleanedPrice || undefined,
      title: cleanedTitle,
      description: cleanedDesc || undefined,
      allergens: cleanedAllergens || undefined,
      recipeStorageId: verifiedRecipe?.storageId,
      recipeFileName: verifiedRecipe?.fileName,
      recipeContentType: verifiedRecipe?.contentType,
      seasonal: Boolean(seasonal),
      confirmed: false,
      closed: false,
      signupCount: 0,
      createdAt: new Date().toISOString(),
      createdBy: actor.username,
    });
    return { id: newId };
  },
});

/**
 * Staff mutation: opens or closes public signups for a meal.
 */
export const setClosed = mutation({
  args: { id: v.string(), closed: v.boolean() },
  handler: async (ctx, { id, closed }) => {
    await requireActor(ctx);
    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", id))
      .unique();
    if (!meal) throw new ConvexError("Dieses Gericht wurde inzwischen gelöscht.");
    await ctx.db.patch(meal._id, { closed });
    return null;
  },
});

/**
 * Staff mutation: marks a meal as confirmed ("Wir kochen!") or resets the confirmation flag.
 */
export const setConfirmed = mutation({
  args: { id: v.string(), confirmed: v.boolean() },
  handler: async (ctx, { id, confirmed }) => {
    await requireActor(ctx);
    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", id))
      .unique();
    if (!meal) throw new ConvexError("Dieses Gericht wurde inzwischen gelöscht.");
    await ctx.db.patch(meal._id, { confirmed });
    return null;
  },
});

/**
 * Staff mutation: manually adds a person (e.g. a child without a smartphone at the café counter).
 */
export const addSignupForStaff = mutation({
  args: {
    mealId: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
  },
  handler: async (ctx, { mealId, name, email, phone }) => {
    await requireActor(ctx);
    const cleanedName = normalizeMealName(name);
    if (!cleanedName || cleanedName.length > MEAL_NAME_MAX) {
      throw new ConvexError(`Bitte einen gültigen Namen angeben (höchstens ${MEAL_NAME_MAX} Zeichen).`);
    }
    const parsedEmail = normalizeOptionalEmail(email);
    if (parsedEmail.invalid) throw new ConvexError("Ungültige E-Mail-Adresse.");
    const parsedPhone = normalizeOptionalPhone(phone);
    if (parsedPhone.invalid) throw new ConvexError("Ungültige Telefonnummer.");

    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", mealId))
      .unique();
    if (!meal) throw new ConvexError("Dieses Gericht wurde inzwischen gelöscht.");
    if (meal.signupCount >= MAX_SIGNUPS_PER_MEAL) {
      throw new ConvexError("Die maximale Anzahl an Anmeldungen für dieses Gericht ist erreicht.");
    }

    const signupId = crypto.randomUUID();
    await ctx.db.insert("mealSignups", {
      id: signupId,
      mealId: meal._id,
      name: cleanedName,
      email: parsedEmail.value,
      phone: parsedPhone.value,
      cancelTokenHash: "",
      createdAt: Date.now(),
    });
    await ctx.db.patch(meal._id, { signupCount: meal.signupCount + 1 });
    return { id: signupId };
  },
});

/**
 * Staff mutation: removes a single signup from a meal.
 */
export const removeSignup = mutation({
  args: { mealId: v.string(), signupId: v.string() },
  handler: async (ctx, { mealId, signupId }) => {
    await requireActor(ctx);
    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", mealId))
      .unique();
    if (!meal) return null;
    const signupDoc = await ctx.db
      .query("mealSignups")
      .withIndex("by_uuid", (q) => q.eq("id", signupId))
      .unique();
    if (!signupDoc || signupDoc.mealId !== meal._id) return null;
    await ctx.db.delete(signupDoc._id);
    await ctx.db.patch(meal._id, { signupCount: Math.max(0, meal.signupCount - 1) });
    return null;
  },
});

/**
 * Staff mutation: clears all children's names and contact data for a meal (DSGVO cleanup after cooking).
 */
export const clearSignups = mutation({
  args: { mealId: v.string() },
  handler: async (ctx, { mealId }) => {
    await requireActor(ctx);
    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", mealId))
      .unique();
    if (!meal) return null;
    for await (const signupDoc of ctx.db
      .query("mealSignups")
      .withIndex("by_mealId", (q) => q.eq("mealId", meal._id))) {
      await ctx.db.delete(signupDoc._id);
    }
    await ctx.db.patch(meal._id, { signupCount: 0 });
    return null;
  },
});

/**
 * Staff mutation: deletes a meal, all of its signups, and any uploaded recipe file.
 */
export const remove = mutation({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    await requireActor(ctx);
    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", id))
      .unique();
    if (!meal) return null;
    for await (const signupDoc of ctx.db
      .query("mealSignups")
      .withIndex("by_mealId", (q) => q.eq("mealId", meal._id))) {
      await ctx.db.delete(signupDoc._id);
    }
    if (meal.recipeStorageId) {
      await ctx.storage.delete(meal.recipeStorageId);
    }
    await ctx.db.delete(meal._id);
    return null;
  },
});

export const getNotificationTargets = internalQuery({
  args: { mealId: v.string(), includeAlreadyNotified: v.boolean() },
  handler: async (ctx, { mealId, includeAlreadyNotified }) => {
    const meal = await ctx.db
      .query("meals")
      .withIndex("by_uuid", (q) => q.eq("id", mealId))
      .unique();
    if (!meal) return null;
    const signups = await ctx.db
      .query("mealSignups")
      .withIndex("by_mealId", (q) => q.eq("mealId", meal._id))
      .take(MAX_SIGNUPS_PER_MEAL);
    const recipients = signups
      .filter((s) => !!s.email && (includeAlreadyNotified || !s.notifiedAt))
      .map((s) => ({ docId: s._id, name: s.name, email: s.email! }));
    return {
      mealDocId: meal._id,
      meal: {
        date: meal.date,
        time: meal.time ?? "",
        price: meal.price ?? "",
        title: meal.title,
        description: meal.description ?? "",
      },
      recipients,
    };
  },
});

export const markNotified = internalMutation({
  args: {
    mealDocId: v.id("meals"),
    signupDocIds: v.array(v.id("mealSignups")),
    sentAt: v.number(),
  },
  handler: async (ctx, { mealDocId, signupDocIds, sentAt }) => {
    await ctx.db.patch(mealDocId, { confirmed: true, notifiedAt: sentAt });
    for (const docId of signupDocIds) {
      const existing = await ctx.db.get(docId);
      if (existing) await ctx.db.patch(docId, { notifiedAt: sentAt });
    }
    return null;
  },
});

/**
 * Staff action: sends cooking confirmation emails via Resend when RESEND_API_KEY and MEAL_NOTIFY_FROM are set.
 */
export const sendCookNotifications = action({
  args: {
    mealId: v.string(),
    extraNote: v.optional(v.string()),
    includeAlreadyNotified: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    { mealId, extraNote, includeAlreadyNotified }
  ): Promise<{ sent: number; failed: number }> => {
    await requireActor(ctx);
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.MEAL_NOTIFY_FROM;
    if (!apiKey || !from) {
      throw new ConvexError(
        "Automatischer E-Mail-Versand ist noch nicht eingerichtet (RESEND_API_KEY / MEAL_NOTIFY_FROM). Nutze solange den BCC-E-Mail-Link oder kopiere die Nachricht."
      );
    }

    const payload = await ctx.runQuery(internal.meals.getNotificationTargets, {
      mealId,
      includeAlreadyNotified: Boolean(includeAlreadyNotified),
    });
    if (!payload) throw new ConvexError("Dieses Gericht existiert nicht mehr.");
    if (payload.recipients.length === 0) {
      throw new ConvexError("Keine offenen E-Mail-Adressen zum Benachrichtigen vorhanden.");
    }

    const { subject, body } = buildCookNotification(payload.meal, extraNote);
    const sentDocIds: Array<typeof payload.recipients[number]["docId"]> = [];
    let failed = 0;

    for (const recipient of payload.recipients) {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from,
            to: [recipient.email],
            subject,
            text: body,
          }),
        });
        if (res.ok) sentDocIds.push(recipient.docId);
        else failed++;
      } catch {
        failed++;
      }
    }

    if (sentDocIds.length > 0) {
      await ctx.runMutation(internal.meals.markNotified, {
        mealDocId: payload.mealDocId,
        signupDocIds: sentDocIds,
        sentAt: Date.now(),
      });
    }

    if (sentDocIds.length === 0 && failed > 0) {
      throw new ConvexError("E-Mails konnten nicht versendet werden. Bitte Resend-Konfiguration prüfen.");
    }

    return { sent: sentDocIds.length, failed };
  },
});
