import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireActor } from "./auth";
import { validDay } from "../lib/export";
import { dayKey } from "../lib/tracking";
import { split, validCounts } from "../lib/kasse";

const DAY_LIMIT = 500;

/** Books one sale. The client picks the id, so a retried request never books twice. */
export const book = mutation({
  args: { id: v.string(), all: v.number(), water: v.number(), given: v.optional(v.number()) },
  handler: async (ctx, { id, all, water, given }) => {
    const actor = await requireActor(ctx);
    if (!id || id.length > 64 || !validCounts(all, water, given)) throw new ConvexError("Ungültige Buchung.");
    const old = await ctx.db.query("kasseBookings").withIndex("by_uuid", (q) => q.eq("id", id)).unique();
    if (old) return null;
    const now = Date.now();
    // Totals come from the counts on the server, never from the client.
    const { kasse, pfand } = split({ all, water });
    await ctx.db.insert("kasseBookings", { id, day: dayKey(new Date(now)), createdAt: now, all, water, ...(given ? { given } : {}), kasse, pfand, userId: actor.id, username: actor.username });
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
    return {
      bookings: active.map(({ id, createdAt, all, water, given, kasse, pfand, username }) => ({ id, createdAt, all, water, given: given ?? null, kasse, pfand, username })),
      kasse: active.reduce((sum, row) => sum + row.kasse, 0),
      pfand: active.reduce((sum, row) => sum + row.pfand, 0),
      drinks: active.reduce((sum, row) => sum + row.all + row.water, 0),
      truncated: rows.length === DAY_LIMIT,
    };
  },
});
