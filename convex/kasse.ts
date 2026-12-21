import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireActor } from "./auth";
import { validDay } from "../lib/export";
import { dayKey } from "../lib/tracking";
import { closingDifference, DEFAULT_SETTINGS, MAX_COUNTED, split, validCounts, validSettings, type KasseSettings } from "../lib/kasse";

const DAY_LIMIT = 500;
/** Longest range the statistics may ask for: a bit more than a year of days. */
const RANGE_DAYS = 400;

async function readSettings(ctx: QueryCtx): Promise<KasseSettings> {
  const doc = await ctx.db.query("kasseSettings").withIndex("by_key", (q) => q.eq("key", "main")).unique();
  return doc ? { pfand: doc.pfand, float: doc.float } : DEFAULT_SETTINGS;
}

/** Keeps the per-day totals for the statistics in step with a booking being added (+1) or deleted (-1). */
async function addToDay(ctx: MutationCtx, day: string, row: { kasse: number; pfand: number; all: number; water: number }, sign: 1 | -1) {
  const old = await ctx.db.query("kasseDays").withIndex("by_day", (q) => q.eq("day", day)).unique();
  const delta = { kasse: sign * row.kasse, pfand: sign * row.pfand, drinks: sign * (row.all + row.water), bookings: sign };
  if (old) await ctx.db.patch(old._id, { kasse: old.kasse + delta.kasse, pfand: old.pfand + delta.pfand, drinks: old.drinks + delta.drinks, bookings: old.bookings + delta.bookings });
  else await ctx.db.insert("kasseDays", { day, ...delta });
}

/**
 * What still has to come off the counted cash for the Pfandkasse transfers: `toPfand` is all that
 * was moved today (it counts towards the Pfand), `pfandBefore` the part already moved when the
 * cash was counted, which that count no longer contains.
 */
function countAdjust(closing: { toPfand?: number; pfandBefore?: number }) {
  return (closing.toPfand ?? 0) - (closing.pfandBefore ?? 0);
}

export const settings = query({
  args: {},
  handler: async (ctx) => {
    await requireActor(ctx);
    return await readSettings(ctx);
  },
});

/** Pfand and change money apply to every device, so only admins change them. */
export const saveSettings = mutation({
  args: { pfand: v.number(), float: v.number() },
  handler: async (ctx, args) => {
    const actor = await requireActor(ctx, true);
    if (!validSettings(args)) throw new ConvexError("Pfand höchstens 5 € und Wechselgeld höchstens 500 €.");
    const old = await ctx.db.query("kasseSettings").withIndex("by_key", (q) => q.eq("key", "main")).unique();
    const doc = { key: "main" as const, ...args, updatedAt: Date.now(), updatedBy: actor.username };
    if (old) await ctx.db.replace(old._id, doc);
    else await ctx.db.insert("kasseSettings", doc);
    return null;
  },
});

/** Books one sale. The client picks the id, so a retried request never books twice. */
export const book = mutation({
  args: { id: v.string(), all: v.number(), water: v.number(), extra: v.optional(v.number()), given: v.optional(v.number()) },
  handler: async (ctx, { id, all, water, extra = 0, given }) => {
    const actor = await requireActor(ctx);
    if (!id || id.length > 64 || !validCounts(all, water, given, extra)) throw new ConvexError("Ungültige Buchung.");
    const old = await ctx.db.query("kasseBookings").withIndex("by_uuid", (q) => q.eq("id", id)).unique();
    if (old) return null;
    const now = Date.now();
    const day = dayKey(new Date(now));
    // Totals come from the counts and the current Pfand on the server, never from the client.
    const { kasse, pfand } = split({ all, water, extra }, (await readSettings(ctx)).pfand);
    await ctx.db.insert("kasseBookings", { id, day, createdAt: now, all, water, ...(extra ? { extra } : {}), ...(given ? { given } : {}), kasse, pfand, userId: actor.id, username: actor.username });
    await addToDay(ctx, day, { kasse, pfand, all, water }, 1);
    return null;
  },
});

/** Undo right after booking and deleting later are the same: the booking stays on record, marked deleted. */
export const remove = mutation({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const actor = await requireActor(ctx);
    const old = await ctx.db.query("kasseBookings").withIndex("by_uuid", (q) => q.eq("id", id)).unique();
    if (!old || old.deletedAt) return null;
    await ctx.db.patch(old._id, { deletedAt: Date.now(), deletedBy: actor.username });
    await addToDay(ctx, old.day, old, -1);
    return null;
  },
});

/**
 * Saves the evening count for today; a later count replaces an earlier one. Money already moved
 * to or from the Pfandkasse stays moved: it keeps counting towards the Pfand, and the new count
 * (taken after the move) is not adjusted for it again.
 */
export const close = mutation({
  args: { counted: v.number() },
  handler: async (ctx, { counted }) => {
    const actor = await requireActor(ctx);
    if (!Number.isInteger(counted) || counted < 0 || counted > MAX_COUNTED) throw new ConvexError("Ungültiger Betrag.");
    const day = dayKey();
    const { float } = await readSettings(ctx);
    const totals = await ctx.db.query("kasseDays").withIndex("by_day", (q) => q.eq("day", day)).unique();
    const booked = totals?.kasse ?? 0;
    const old = await ctx.db.query("kasseClosings").withIndex("by_day", (q) => q.eq("day", day)).unique();
    const moved = old?.toPfand ?? 0;
    const doc = { day, counted, float, booked, difference: closingDifference(counted, float, booked).difference, ...(moved ? { toPfand: moved, pfandBefore: moved } : {}), createdAt: Date.now(), username: actor.username };
    if (old) await ctx.db.replace(old._id, doc);
    else await ctx.db.insert("kasseClosings", doc);
    return null;
  },
});

/**
 * Settles today's count against the Pfandkasse: the remaining difference is moved
 * (surplus into the Pfandkasse, a shortfall taken out of it). `undo` takes it back.
 */
export const balance = mutation({
  args: { undo: v.optional(v.boolean()) },
  handler: async (ctx, { undo }) => {
    await requireActor(ctx);
    const day = dayKey();
    const closing = await ctx.db.query("kasseClosings").withIndex("by_day", (q) => q.eq("day", day)).unique();
    if (!closing) throw new ConvexError("Bitte zuerst das Geld zählen.");
    const totals = await ctx.db.query("kasseDays").withIndex("by_day", (q) => q.eq("day", day)).unique();
    const toPfand = undo ? 0 : (closing.toPfand ?? 0) + closingDifference(closing.counted, closing.float, totals?.kasse ?? 0, countAdjust(closing)).difference;
    if (Math.abs(toPfand) > MAX_COUNTED) throw new ConvexError("Ungültiger Betrag.");
    await ctx.db.patch(closing._id, { toPfand });
    return null;
  },
});

export const day = query({
  args: { day: v.string() },
  handler: async (ctx, args) => {
    await requireActor(ctx);
    if (!validDay(args.day)) throw new ConvexError("Ungültiger Tag.");
    const rows = await ctx.db.query("kasseBookings").withIndex("by_day_and_createdAt", (q) => q.eq("day", args.day)).order("desc").take(DAY_LIMIT);
    const active = rows.filter((row) => !row.deletedAt);
    const totals = await ctx.db.query("kasseDays").withIndex("by_day", (q) => q.eq("day", args.day)).unique();
    const closing = await ctx.db.query("kasseClosings").withIndex("by_day", (q) => q.eq("day", args.day)).unique();
    return {
      bookings: active.map(({ id, createdAt, all, water, extra, given, kasse, pfand, username }) => ({ id, createdAt, all, water, extra: extra ?? 0, given: given ?? null, kasse, pfand, username })),
      kasse: totals?.kasse ?? 0,
      pfand: (totals?.pfand ?? 0) + (closing?.toPfand ?? 0),
      drinks: totals?.drinks ?? 0,
      // The difference follows bookings added or deleted after the count, so it is worked out again here.
      closing: closing ? { counted: closing.counted, float: closing.float, toPfand: closing.toPfand ?? 0, adjust: countAdjust(closing), difference: closingDifference(closing.counted, closing.float, totals?.kasse ?? 0, countAdjust(closing)).difference, createdAt: closing.createdAt, username: closing.username } : null,
      settings: await readSettings(ctx),
      truncated: rows.length === DAY_LIMIT,
    };
  },
});

/** Per-day takings, Pfand and closing difference (against the current bookings) for the statistics. */
export const range = query({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, { from, to }) => {
    await requireActor(ctx);
    if (!validDay(from) || !validDay(to) || from > to) throw new ConvexError("Ungültiger Zeitraum.");
    const days = await ctx.db.query("kasseDays").withIndex("by_day", (q) => q.gte("day", from).lte("day", to)).take(RANGE_DAYS);
    const closings = await ctx.db.query("kasseClosings").withIndex("by_day", (q) => q.gte("day", from).lte("day", to)).take(RANGE_DAYS);
    const byDay = new Map(closings.map((c) => [c.day, c]));
    const keys = [...new Set([...days.map((d) => d.day), ...closings.map((c) => c.day)])].sort();
    const totals = new Map(days.map((d) => [d.day, d]));
    return keys
      .map((key) => {
        const t = totals.get(key);
        const c = byDay.get(key);
        return { day: key, kasse: t?.kasse ?? 0, pfand: (t?.pfand ?? 0) + (c?.toPfand ?? 0), drinks: t?.drinks ?? 0, bookings: t?.bookings ?? 0, counted: c?.counted ?? null, float: c?.float ?? null, difference: c ? closingDifference(c.counted, c.float, t?.kasse ?? 0, countAdjust(c)).difference : null };
      })
      .filter((row) => row.bookings > 0 || row.counted !== null);
  },
});
