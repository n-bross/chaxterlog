import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
const group = v.union(v.literal("u15"), v.literal("o15"));
export default defineSchema({
  visits: defineTable({ id: v.string(), date: v.string(), timestamp: v.string(), group, order: v.number(), cancelled: v.boolean(), redoAvailable: v.boolean(), undoOrder: v.number(), redoOf: v.optional(v.string()), deviceId: v.optional(v.id("devices")), deviceName: v.optional(v.string()), userId: v.optional(v.string()), username: v.optional(v.string()), legacy: v.boolean(), importedBy: v.optional(v.string()), cancelledBy: v.optional(v.string()), cancelledAt: v.optional(v.string()) })
    .index("uuid", ["id"]).index("date", ["date", "order"]).index("groupActive", ["date", "group", "cancelled", "order"]).index("redo", ["date", "redoAvailable", "undoOrder"]).index("userDate", ["userId", "date"]).index("userActive", ["userId", "date", "cancelled", "order"]),
  dailyCounts: defineTable({ date: v.string(), u15: v.number(), o15: v.number(), cancelled: v.number(), revision: v.number(), updatedAt: v.optional(v.number()) }).index("date", ["date"]),
  dailyHours: defineTable({ date: v.string(), u: v.array(v.number()), o: v.array(v.number()) }).index("date", ["date"]),
  corrections: defineTable({ id: v.string(), visitId: v.id("visits"), date: v.string(), kind: v.union(v.literal("undo"), v.literal("redo")), timestamp: v.string(), order: v.number(), receivedAt: v.string(), userId: v.string(), username: v.string(), deviceId: v.optional(v.id("devices")), deviceName: v.optional(v.string()) }).index("uuid", ["id"]).index("date", ["date", "order"]).index("visit", ["visitId", "order"]),
  devices: defineTable({ id: v.string(), name: v.string(), platform: v.string(), lastSeen: v.number(), lastUser: v.string() }).index("uuid", ["id"]).index("seen", ["lastSeen"]),
  events: defineTable({ id: v.string(), date: v.string(), title: v.string(), description: v.optional(v.string()), createdAt: v.string(), createdBy: v.string() }).index("uuid", ["id"]).index("date", ["date"]),
  support: defineTable({ createdAt: v.number(), userId: v.string(), username: v.string(), payload: v.string(), resolved: v.boolean() }).index("created", ["createdAt"]),
  // Personal tokens for phone shortcuts and widgets; only the SHA-256 hash is stored.
  apiTokens: defineTable({ userId: v.string(), name: v.string(), tokenHash: v.string(), hint: v.string(), deviceId: v.string(), createdAt: v.number(), lastUsedAt: v.optional(v.number()) }).index("hash", ["tokenHash"]).index("user", ["userId"]),
  setup: defineTable({ key: v.literal("admin"), tokenHash: v.string(), expiresAt: v.number(), completed: v.boolean() }).index("key", ["key"]),
  // Getränkekasse below the counting buttons. Amounts in cents; Pfand is kept apart from till money.
  kasseBookings: defineTable({
    id: v.string(),
    day: v.string(),
    createdAt: v.number(),
    all: v.number(),
    water: v.number(),
    extra: v.optional(v.number()),
    given: v.optional(v.number()),
    kasse: v.number(),
    pfand: v.number(),
    userId: v.string(),
    username: v.string(),
    deletedAt: v.optional(v.number()),
    deletedBy: v.optional(v.string()),
  }).index("by_uuid", ["id"]).index("by_day_and_createdAt", ["day", "createdAt"]),
  // Running totals per day for the statistics, updated with every booking and deletion.
  kasseDays: defineTable({ day: v.string(), kasse: v.number(), pfand: v.number(), drinks: v.number(), bookings: v.number() }).index("by_day", ["day"]),
  // Evening count: money in the till minus the change money, compared with the bookings.
  kasseClosings: defineTable({ day: v.string(), counted: v.number(), float: v.number(), booked: v.number(), difference: v.number(), toPfand: v.optional(v.number()), pfandBefore: v.optional(v.number()), createdAt: v.number(), username: v.string() }).index("by_day", ["day"]),
  // One document: Pfand per drink and the change money, the same on every device.
  kasseSettings: defineTable({ key: v.literal("main"), pfand: v.number(), float: v.number(), updatedAt: v.number(), updatedBy: v.string() }).index("by_key", ["key"]),
  // Public meal signups reachable via QR code (/essen) and managed by staff (/essen/verwalten).
  // Music Assistant tokens handed to signed-in staff, so the music panel logs in by itself. One per ChaxterLog user.
  musicTokens: defineTable({ userId: v.string(), token: v.string(), createdAt: v.number() }).index("by_user", ["userId"]),
  meals: defineTable({
    id: v.string(),
    date: v.string(),
    time: v.optional(v.string()),
    price: v.optional(v.string()),
    title: v.string(),
    description: v.optional(v.string()),
    allergens: v.optional(v.string()),
    recipeStorageId: v.optional(v.id("_storage")),
    recipeFileName: v.optional(v.string()),
    recipeContentType: v.optional(v.string()),
    seasonal: v.optional(v.boolean()),
    confirmed: v.optional(v.boolean()),
    notifiedAt: v.optional(v.number()),
    closed: v.boolean(),
    signupCount: v.number(),
    createdAt: v.string(),
    createdBy: v.string(),
  }).index("by_uuid", ["id"]).index("by_date", ["date"]),
  mealSignups: defineTable({
    id: v.string(),
    mealId: v.id("meals"),
    name: v.string(),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    notifiedAt: v.optional(v.number()),
    // Lease held by a running cook-notification action, so overlapping sends never mail the same signup twice.
    notifyClaimUntil: v.optional(v.number()),
    // Kept until delivery succeeds; feeds the provider idempotency key so a retry after a crash is deduplicated.
    notifyKey: v.optional(v.string()),
    cancelTokenHash: v.string(),
    createdAt: v.number(),
  }).index("by_uuid", ["id"]).index("by_mealId", ["mealId"]).index("by_mealId_and_cancelTokenHash", ["mealId", "cancelTokenHash"]).index("by_mealId_and_createdAt", ["mealId", "createdAt"]),
});
