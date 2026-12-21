import { ConvexError, v } from "convex/values";
import { action, internalAction, internalMutation, internalQuery } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireActor } from "./auth";

/** Calls the Music Assistant API with the server's token (a restricted MA user, never an admin). */
async function callMusicAssistant(command: string, args: Record<string, unknown> = {}): Promise<{ base: string; result: unknown }> {
  const base = process.env.MUSIC_ASSISTANT_URL?.replace(/\/+$/, "");
  const token = process.env.MUSIC_ASSISTANT_TOKEN;
  if (!base || !token) throw new ConvexError("Music Assistant ist auf dem Server nicht eingerichtet.");
  let response: Response;
  try {
    response = await fetch(`${base}/api`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ command, message_id: command, args }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ConvexError("Music Assistant ist gerade nicht erreichbar.");
  }
  if (!response.ok) throw new ConvexError("Music Assistant hat die Anfrage abgelehnt.");
  return { base, result: await response.json().catch(() => null) };
}

/**
 * Guest link of the Music Assistant party (shown as a QR code in the settings).
 * Fetched live because Music Assistant can hand out a new join code. The token stays on the server.
 */
export const partyUrl = action({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    await requireActor(ctx);
    const { result: url } = await callMusicAssistant("party/url");
    if (typeof url !== "string" || !/^https?:\/\/[^\s]+$/.test(url)) throw new ConvexError("Der Party-Modus ist in Music Assistant nicht aktiv.");
    if (!url.startsWith("https://")) throw new ConvexError("Music Assistant hat keine öffentliche Adresse. Der QR-Code ginge nur im WLAN.");
    return url;
  },
});

export const tokenFor = internalQuery({
  args: { userId: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { userId }) => (await ctx.db.query("musicTokens").withIndex("by_user", (q) => q.eq("userId", userId)).unique())?.token ?? null,
});

export const saveToken = internalMutation({
  args: { userId: v.string(), token: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId, token }) => {
    const old = await ctx.db.query("musicTokens").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
    if (old) await ctx.db.patch(old._id, { token, createdAt: Date.now() });
    else await ctx.db.insert("musicTokens", { userId, token, createdAt: Date.now() });
    return null;
  },
});

export const dropToken = internalMutation({
  args: { userId: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const row = await ctx.db.query("musicTokens").withIndex("by_user", (q) => q.eq("userId", userId)).unique();
    if (row) await ctx.db.delete(row._id);
    return null;
  },
});

/**
 * Invalidates a colleague's Music Assistant access when their ChaxterLog account is blocked,
 * reset or deleted: the local token row is dropped and the token is revoked inside Music Assistant,
 * matched by its name "ChaxterLog · <username>". Best effort — never blocks the account action.
 */
export const revokeAccess = internalAction({
  args: { userId: v.string(), username: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId, username }) => {
    await ctx.runMutation(internal.music.dropToken, { userId });
    const base = process.env.MUSIC_ASSISTANT_URL?.replace(/\/+$/, "");
    const token = process.env.MUSIC_ASSISTANT_TOKEN;
    if (!base || !token) return null;
    const api = async (command: string, args: Record<string, unknown> = {}) => {
      try {
        const r = await fetch(`${base}/api`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ command, message_id: command, args }), signal: AbortSignal.timeout(10_000) });
        return r.ok ? await r.json().catch(() => null) : null;
      } catch { return null; }
    };
    const me = await api("auth/me") as { user_id?: string } | null;
    const tokens = await api("auth/tokens", me?.user_id ? { user_id: me.user_id } : {}) as Array<{ token_id?: string; name?: string }> | null;
    for (const t of tokens ?? []) if (t?.token_id && t.name === `ChaxterLog · ${username}`) await api("auth/token/revoke", { token_id: t.token_id });
    return null;
  },
});

/**
 * Music Assistant address with a sign-in token for the signed-in colleague, so the music panel
 * needs no separate Music Assistant password. Each colleague gets an own token (named after
 * them in Music Assistant), all for the restricted shared MA user.
 */
export const sessionUrl = action({
  args: {},
  returns: v.string(),
  handler: async (ctx): Promise<string> => {
    const actor = await requireActor(ctx);
    let token = await ctx.runQuery(internal.music.tokenFor, { userId: actor.id });
    const base = process.env.MUSIC_ASSISTANT_URL?.replace(/\/+$/, "");
    if (!token) {
      const { result } = await callMusicAssistant("auth/token/create", { name: `ChaxterLog · ${actor.username}` });
      if (typeof result !== "string" || result.length < 20) throw new ConvexError("Music Assistant hat keinen Zugang ausgestellt.");
      token = result;
      await ctx.runMutation(internal.music.saveToken, { userId: actor.id, token });
    }
    if (!base) throw new ConvexError("Music Assistant ist auf dem Server nicht eingerichtet.");
    return `${base}/?code=${encodeURIComponent(token)}`;
  },
});
