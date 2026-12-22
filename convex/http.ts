import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { httpAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { authComponent, createAuth } from "./auth";
import { sha256 } from "./apiTokens";
import { REMOTE_ACTIONS, remoteCommand, remoteQueue, remoteStatus } from "./music";
import { dayKey } from "../lib/tracking";
const http = httpRouter();
authComponent.registerRoutes(http, createAuth);

// Counting API for phone shortcuts and widgets. Every response carries a ready-to-show `text`,
// also for errors, because Apple Shortcuts and HTTP Shortcuts pass non-2xx bodies through unchanged.
// `?format=text` returns only that line, for widget tools that cannot read JSON.
function reply(request: Request, status: number, body: Record<string, unknown> & { text: string }) {
  const headers = { "Cache-Control": "no-store" };
  if (new URL(request.url).searchParams.get("format") === "text") return new Response(body.text, { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  return Response.json(body, { status, headers });
}
const fail = (request: Request, status: number, text: string) => reply(request, status, { error: text, text });
const unauthorized = (request: Request) => fail(request, 401, "Token ungültig oder widerrufen. Neuen Token unter Konto → Handy-Widget & Kurzbefehle erstellen.");

// Header first; the query parameter exists for widget tools that cannot send headers.
async function tokenHash(request: Request, allowQuery: boolean) {
  const header = request.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const token = header ?? (allowQuery ? new URL(request.url).searchParams.get("token") : null);
  return token && /^chx_[0-9a-f]{64}$/.test(token) ? sha256(token) : null;
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const raw = await request.text();
  if (!raw.trim()) return {};
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

// undefined = not supplied, null = supplied but invalid.
function parseGroup(value: unknown) {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  if (key === "u15") return "u15" as const;
  if (["o15", "ü15", "ue15"].includes(key)) return "o15" as const;
  return null;
}
const groupInput = (request: Request, body: Record<string, unknown>) => "group" in body ? body.group : new URL(request.url).searchParams.get("group") ?? undefined;

// Expected errors become 400s, unexpected ones a generic 500; both keep the `text` response format.
function handle(run: (ctx: ActionCtx, request: Request) => Promise<Response>) {
  return httpAction(async (ctx, request) => {
    try { return await run(ctx, request); } catch (error) {
      if (error instanceof ConvexError) return fail(request, 400, String(error.data));
      console.error(error);
      return fail(request, 500, "Serverfehler. Bitte später erneut versuchen.");
    }
  });
}

http.route({ path: "/api/v1/today", method: "GET", handler: handle(async (ctx, request) => {
  const hash = await tokenHash(request, true);
  if (!hash) return unauthorized(request);
  const result = await ctx.runQuery(internal.apiTokens.today, { tokenHash: hash, date: dayKey() });
  return result ? reply(request, 200, result) : unauthorized(request);
}) });

http.route({ path: "/api/v1/visit", method: "POST", handler: handle(async (ctx, request) => {
  const hash = await tokenHash(request, false);
  if (!hash) return unauthorized(request);
  const body = await readBody(request);
  if (!body) return fail(request, 400, "Ungültiger JSON-Inhalt.");
  const group = parseGroup(groupInput(request, body));
  if (!group) return fail(request, 400, "Gruppe fehlt: \"u15\" oder \"o15\" angeben.");
  if (body.id !== undefined && typeof body.id !== "string") return fail(request, 400, "Ungültige Klick-ID.");
  // Forward every supplied ID, also "", so the mutation rejects it instead of counting under a fresh ID.
  const result = await ctx.runMutation(internal.apiTokens.count, { tokenHash: hash, group, ...(typeof body.id === "string" ? { id: body.id } : {}) });
  return result ? reply(request, 200, result) : unauthorized(request);
}) });

http.route({ path: "/api/v1/undo", method: "POST", handler: handle(async (ctx, request) => {
  const hash = await tokenHash(request, false);
  if (!hash) return unauthorized(request);
  const body = await readBody(request);
  if (!body) return fail(request, 400, "Ungültiger JSON-Inhalt.");
  const group = parseGroup(groupInput(request, body));
  if (group === null) return fail(request, 400, "Gruppe muss \"u15\" oder \"o15\" sein.");
  const result = await ctx.runMutation(internal.apiTokens.undo, { tokenHash: hash, ...(group ? { group } : {}) });
  return result ? reply(request, 200, result) : unauthorized(request);
}) });

http.route({ path: "/api/v1/music", method: "GET", handler: handle(async (ctx, request) => {
  const hash = await tokenHash(request, false);
  if (!hash || !await ctx.runQuery(internal.apiTokens.valid, { tokenHash: hash })) return unauthorized(request);
  return reply(request, 200, await remoteStatus());
}) });

http.route({ path: "/api/v1/music/queue", method: "GET", handler: handle(async (ctx, request) => {
  const hash = await tokenHash(request, false);
  if (!hash || !await ctx.runQuery(internal.apiTokens.valid, { tokenHash: hash })) return unauthorized(request);
  return reply(request, 200, await remoteQueue());
}) });

const songId = (value: unknown): value is string => typeof value === "string" && /^[\w-]{1,100}$/.test(value);

http.route({ path: "/api/v1/music", method: "POST", handler: handle(async (ctx, request) => {
  const hash = await tokenHash(request, false);
  if (!hash || !await ctx.runQuery(internal.apiTokens.valid, { tokenHash: hash })) return unauthorized(request);
  const body = await readBody(request);
  if (!body) return fail(request, 400, "Ungültiger JSON-Inhalt.");
  if (body.action === "volume") {
    const level = body.level;
    if (typeof level !== "number" || !Number.isInteger(level) || level < 0 || level > 100) return fail(request, 400, "Lautstärke als ganze Zahl von 0 bis 100 angeben.");
    await remoteCommand({ action: "volume", level });
    return reply(request, 200, { text: `Lautstärke ${level} %` });
  }
  if (body.action === "remove" || body.action === "move") {
    const { action, id, after = null } = body;
    if (!songId(id) || (after !== null && !songId(after)) || after === id) return fail(request, 400, "Lied fehlt oder ist ungültig.");
    await remoteCommand(action === "remove" ? { action, id } : { action, id, after });
    return reply(request, 200, { text: action === "remove" ? "Entfernt." : "Verschoben." });
  }
  const action = REMOTE_ACTIONS.find((known) => known === body.action);
  if (!action) return fail(request, 400, "Aktion fehlt: play, pause, next, previous, volume, remove oder move angeben.");
  await remoteCommand({ action });
  return reply(request, 200, { text: "Erledigt." });
}) });

export default http;
