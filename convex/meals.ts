import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireActor } from "./auth";
import { sha256 } from "./apiTokens";
import { validDay } from "../lib/export";
import { dayKey } from "../lib/tracking";
import {
  MAX_RECEIPT_CHECKS,
  MAX_SIGNUPS_PER_MEAL,
  PUBLIC_SIGNUP_BURST_MAX,
  PUBLIC_SIGNUP_BURST_WINDOW_MS,
  MEAL_DESC_MAX,
  MEAL_NAME_MAX,
  MEAL_TITLE_MAX,
  normalizeMealName,
  normalizeMealText,
} from "../lib/meals";

function randomHex(bytesLength = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(bytesLength));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Public query for the QR-code page (/essen).
 * Intentionally returns ONLY meal details and aggregate counts — never children's names or staff usernames.
 */
export const publicList = query({
  args: { fromDate: v.string() },
  handler: async (ctx, { fromDate }) => {
    if (!validDay(fromDate)) return [];
    const meals = await ctx.db
      .query("meals")
      .withIndex("by_date", (q) => q.gte("date", fromDate))
      .take(100);
    return meals.map((meal) => ({
      id: meal.id,
      date: meal.date,
      title: meal.title,
      description: meal.description ?? "",
      closed: meal.closed,
      signupCount: meal.signupCount,
    }));
  },
});

/**
 * Public mutation: a visitor enters their name for an upcoming open meal.
 * Returns a one-time cancelToken (only its SHA-256 hash is stored) so the same device can cancel its own entry.
 */
export const signup = mutation({
  args: { mealId: v.string(), name: v.string() },
  handler: async (ctx, { mealId, name }) => {
    const cleanedName = normalizeMealName(name);
    if (!cleanedName || cleanedName.length > MEAL_NAME_MAX) {
      throw new ConvexError(`Bitte gib deinen Namen ein (höchstens ${MEAL_NAME_MAX} Zeichen).`);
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
      cancelTokenHash,
      createdAt: now,
    });
    await ctx.db.patch(meal._id, { signupCount: meal.signupCount + 1 });

    return { signupId, mealId: meal.id, name: cleanedName, cancelToken };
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
    return meals.map((meal) => ({
      id: meal.id,
      date: meal.date,
      title: meal.title,
      description: meal.description ?? "",
      closed: meal.closed,
      signupCount: meal.signupCount,
      createdAt: meal.createdAt,
      createdBy: meal.createdBy,
    }));
  },
});

/**
 * Staff query: lists all children's names registered for one meal.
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
      createdAt: item.createdAt,
    }));
  },
});

/**
 * Staff mutation: creates a new meal or updates an existing meal's date, title, or description.
 */
export const save = mutation({
  args: {
    id: v.optional(v.string()),
    date: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
  },
  handler: async (ctx, { id, date, title, description }) => {
    const actor = await requireActor(ctx);
    const cleanedTitle = normalizeMealText(title);
    const cleanedDesc = normalizeMealText(description ?? "");
    if (
      !validDay(date) ||
      date < "2000-01-01" ||
      date > "2100-12-31" ||
      !cleanedTitle ||
      cleanedTitle.length > MEAL_TITLE_MAX ||
      cleanedDesc.length > MEAL_DESC_MAX
    ) {
      throw new ConvexError("Bitte Datum und gültigen Gerichtnamen angeben.");
    }

    if (id !== undefined) {
      const existing = await ctx.db
        .query("meals")
        .withIndex("by_uuid", (q) => q.eq("id", id))
        .unique();
      if (!existing) throw new ConvexError("Dieses Gericht wurde inzwischen gelöscht.");
      await ctx.db.patch(existing._id, {
        date,
        title: cleanedTitle,
        description: cleanedDesc || undefined,
      });
      return { id: existing.id };
    }

    const newId = crypto.randomUUID();
    await ctx.db.insert("meals", {
      id: newId,
      date,
      title: cleanedTitle,
      description: cleanedDesc || undefined,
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
 * Staff mutation: manually adds a person (e.g. a child without a smartphone at the café counter).
 */
export const addSignupForStaff = mutation({
  args: { mealId: v.string(), name: v.string() },
  handler: async (ctx, { mealId, name }) => {
    await requireActor(ctx);
    const cleanedName = normalizeMealName(name);
    if (!cleanedName || cleanedName.length > MEAL_NAME_MAX) {
      throw new ConvexError(`Bitte einen gültigen Namen angeben (höchstens ${MEAL_NAME_MAX} Zeichen).`);
    }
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
 * Staff mutation: clears all children's names for a meal (useful for DSGVO cleanup after cooking).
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
 * Staff mutation: deletes a meal and all of its signups.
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
    await ctx.db.delete(meal._id);
    return null;
  },
});
