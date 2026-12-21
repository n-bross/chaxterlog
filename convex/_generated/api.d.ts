/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as apiTokens from "../apiTokens.js";
import type * as auth from "../auth.js";
import type * as corrections from "../corrections.js";
import type * as devices from "../devices.js";
import type * as events from "../events.js";
import type * as exports from "../exports.js";
import type * as http from "../http.js";
import type * as kasse from "../kasse.js";
import type * as meals from "../meals.js";
import type * as music from "../music.js";
import type * as priceWatch from "../priceWatch.js";
import type * as qrLogin from "../qrLogin.js";
import type * as setup from "../setup.js";
import type * as stats from "../stats.js";
import type * as support from "../support.js";
import type * as visits from "../visits.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  apiTokens: typeof apiTokens;
  auth: typeof auth;
  corrections: typeof corrections;
  devices: typeof devices;
  events: typeof events;
  exports: typeof exports;
  http: typeof http;
  kasse: typeof kasse;
  meals: typeof meals;
  music: typeof music;
  priceWatch: typeof priceWatch;
  qrLogin: typeof qrLogin;
  setup: typeof setup;
  stats: typeof stats;
  support: typeof support;
  visits: typeof visits;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
};
