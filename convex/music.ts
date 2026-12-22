import { ConvexError, v } from "convex/values";
import { action, internalAction, internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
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
  const result = await response.json().catch(() => null);
  // Music Assistant answers command errors with HTTP 200 and an error_code in the body.
  if (result && typeof result === "object" && "error_code" in result) {
    const code = (result as { error_code?: number }).error_code;
    if (code === 10) throw new ConvexError("Es läuft gerade kein Abspielgerät. Öffne Music Assistant auf dem Gerät, das die Musik spielt.");
    throw new ConvexError("Music Assistant hat die Anfrage abgelehnt.");
  }
  return { base, result };
}

/** The Music Assistant player the party queue plays on; the only player the server token may touch. */
function partyPlayer(): string {
  return process.env.MUSIC_PARTY_PLAYER_ID?.trim() || "pIGUaAX1gk8elyYzvih-iSxWr7R7JW_q03d4JBgpClM";
}

type MaImage = { path?: unknown; remotely_accessible?: unknown };
/** Music Assistant hands out cover images as a remotely reachable CDN URL; only pass real https links on. */
function imageUrl(image: unknown, images: unknown): string | null {
  const pick = (image as MaImage) ?? (Array.isArray(images) ? (images[0] as MaImage) : undefined);
  const path = pick?.path;
  return typeof path === "string" && path.startsWith("https://") ? path : null;
}
function artistNames(artists: unknown): string {
  if (!Array.isArray(artists)) return "";
  return artists.map((a) => (a && typeof a === "object" ? String((a as { name?: unknown }).name ?? "") : "")).filter(Boolean).join(", ");
}
function mapItem(item: unknown): { id: string; name: string; artist: string; image: string | null } {
  const it = (item ?? {}) as Record<string, unknown>;
  const media = (it.media_item ?? null) as Record<string, unknown> | null;
  const metadata = (media?.metadata ?? null) as { images?: unknown } | null;
  return {
    id: String(it.queue_item_id ?? ""),
    name: String(media?.name ?? it.name ?? "Unbekannt"),
    artist: artistNames(media?.artists),
    image: imageUrl(it.image, metadata?.images),
  };
}

const musicItem = v.object({ id: v.string(), name: v.string(), artist: v.string(), image: v.union(v.string(), v.null()) });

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

/**
 * Live state of the party player for the staff control panel: what is playing now, what comes next,
 * whether a device is actually playing, and the volume. Any signed-in colleague may read it; the
 * server token only ever sees the party player, never the home speakers. Polled by the panel.
 */
export const status = action({
  args: {},
  returns: v.object({
    available: v.boolean(),
    playing: v.boolean(),
    volume: v.union(v.number(), v.null()),
    position: v.number(),
    duration: v.union(v.number(), v.null()),
    nowPlaying: v.union(musicItem, v.null()),
    queue: v.array(musicItem),
  }),
  handler: async (ctx) => {
    await requireActor(ctx);
    const queueId = partyPlayer();
    const [queue, items, player] = await Promise.all([
      callMusicAssistant("player_queues/get", { queue_id: queueId }).then((r) => r.result as Record<string, unknown> | null),
      callMusicAssistant("player_queues/items", { queue_id: queueId, limit: 60 }).then((r) => r.result),
      callMusicAssistant("players/get", { player_id: queueId }).then((r) => r.result as Record<string, unknown> | null),
    ]);
    // player_queues/items returns the queue in play order; the queue's current_index points at the
    // position of the song playing now. (The per-item `index` field stays 0 while the queue is idle.)
    const list = (Array.isArray(items) ? items : []) as Array<Record<string, unknown>>;
    const currentIndex = typeof queue?.current_index === "number" && queue.current_index >= 0 ? queue.current_index : 0;
    const current = list[currentIndex] ?? null;
    const upcoming = list.slice(currentIndex + 1, currentIndex + 1 + 40);
    return {
      available: Boolean(queue?.available),
      playing: String(queue?.state ?? "idle") === "playing",
      volume: typeof player?.volume_level === "number" ? player.volume_level : null,
      position: typeof queue?.elapsed_time === "number" ? queue.elapsed_time : 0,
      duration: typeof current?.duration === "number" ? (current.duration as number) : null,
      nowPlaying: current ? mapItem(current) : null,
      queue: upcoming.map(mapItem),
    };
  },
});

/** Searches Music Assistant for playable tracks to add to the party queue. */
export const search = action({
  args: { query: v.string() },
  returns: v.array(v.object({ uri: v.string(), name: v.string(), artist: v.string(), image: v.union(v.string(), v.null()), duration: v.union(v.number(), v.null()) })),
  handler: async (ctx, { query }) => {
    await requireActor(ctx);
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];
    const { result } = await callMusicAssistant("music/search", { search_query: trimmed, media_types: ["track"], limit: 24 });
    const tracks = (result as { tracks?: unknown } | null)?.tracks;
    if (!Array.isArray(tracks)) return [];
    return tracks
      .filter((t) => t && typeof t === "object" && typeof (t as { uri?: unknown }).uri === "string" && (t as { is_playable?: unknown }).is_playable !== false)
      .map((t) => {
        const track = t as Record<string, unknown>;
        const metadata = (track.metadata ?? null) as { images?: unknown } | null;
        return {
          uri: String(track.uri),
          name: String(track.name ?? "Unbekannt"),
          artist: artistNames(track.artists),
          image: imageUrl(undefined, metadata?.images),
          duration: typeof track.duration === "number" ? track.duration : null,
        };
      });
  },
});

/** Adds a track to the party queue (at the end, or right after the current song when playNext). */
export const enqueue = action({
  args: { uri: v.string(), playNext: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { uri, playNext }) => {
    await requireActor(ctx);
    if (!/^[a-z0-9_]+:\/\/.+/i.test(uri)) throw new ConvexError("Ungültiger Titel.");
    await callMusicAssistant("player_queues/play_media", { queue_id: partyPlayer(), media: uri, option: playNext ? "next" : "add" });
    return null;
  },
});

async function queueCommand(ctx: ActionCtx, command: string): Promise<null> {
  await requireActor(ctx);
  await callMusicAssistant(command, { queue_id: partyPlayer() });
  return null;
}

/** Transport controls for the party player. All need a device actually playing (otherwise a clear message). */
export const playPause = action({ args: {}, returns: v.null(), handler: (ctx) => queueCommand(ctx, "player_queues/play_pause") });
export const next = action({ args: {}, returns: v.null(), handler: (ctx) => queueCommand(ctx, "player_queues/next") });
export const previous = action({ args: {}, returns: v.null(), handler: (ctx) => queueCommand(ctx, "player_queues/previous") });

/** Sets the party player's volume (0–100). */
export const setVolume = action({
  args: { level: v.number() },
  returns: v.null(),
  handler: async (ctx, { level }) => {
    await requireActor(ctx);
    const volume = Math.max(0, Math.min(100, Math.round(level)));
    await callMusicAssistant("players/cmd/volume_set", { player_id: partyPlayer(), volume_level: volume });
    return null;
  },
});

/** Removes a song from the party queue by its queue item id. */
export const removeItem = action({
  args: { id: v.string() },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    await requireActor(ctx);
    if (!id) throw new ConvexError("Kein Titel angegeben.");
    await callMusicAssistant("player_queues/delete_item", { queue_id: partyPlayer(), item_id_or_index: id });
    return null;
  },
});

// As many as fit below the keys in an unfolded notification.
const NEXT_SONGS = 5;

/**
 * What the phone app shows on the lock screen. Without a device that plays, or with Music Assistant
 * out of reach, `available` is false and the app hides its controls.
 * Callers must have checked the personal API token (see convex/http.ts).
 */
export async function remoteStatus() {
  const queueId = partyPlayer();
  const off = (text: string) => ({ available: false, playing: false, title: null, artist: null, next: [], position: 0, duration: null, volume: null, text });
  let queue: Record<string, unknown> | null, player: Record<string, unknown> | null, upcoming: unknown = [];
  try {
    [queue, player] = await Promise.all([
      callMusicAssistant("player_queues/get", { queue_id: queueId }).then((r) => r.result as Record<string, unknown> | null),
      callMusicAssistant("players/get", { player_id: queueId }).then((r) => r.result as Record<string, unknown> | null),
    ]);
    // Read from the current song on: during an evening the queue grows far beyond one page.
    if (queue?.available && typeof queue.current_index === "number") {
      upcoming = (await callMusicAssistant("player_queues/items", { queue_id: queueId, limit: NEXT_SONGS, offset: queue.current_index + 1 })).result;
    }
  } catch (error) {
    if (error instanceof ConvexError) return off(String(error.data));
    throw error;
  }
  const current = queue?.current_item as Record<string, unknown> | null | undefined;
  if (!queue?.available || !current) return off("Gerade läuft keine Musik.");
  const item = mapItem(current), playing = queue.state === "playing";
  const duration = typeof current.duration === "number" ? current.duration : null;
  // Music Assistant notes the position only now and then, together with the time of that note.
  const noted = typeof queue.elapsed_time === "number" ? queue.elapsed_time : 0;
  const since = playing && typeof queue.elapsed_time_last_updated === "number" ? Math.max(0, Date.now() / 1000 - queue.elapsed_time_last_updated) : 0;
  return {
    available: true, playing, title: item.name, artist: item.artist,
    next: (Array.isArray(upcoming) ? upcoming : []).map(mapItem).map(({ name, artist }) => ({ title: name, artist })),
    position: Math.min(noted + since, duration ?? Infinity), duration,
    volume: typeof player?.volume_level === "number" ? player.volume_level : null,
    text: `${playing ? "Läuft" : "Pausiert"}: ${[item.artist, item.name].filter(Boolean).join(" – ")}`,
  };
}

// Longer than any evening; the app shows and changes only these.
const QUEUE_SONGS = 200;

/**
 * The songs after the current one. `fixed` ones are already loaded by the player, so Music Assistant
 * refuses to move or remove them (`last_locked_index`).
 */
async function upcomingSongs() {
  const queue = (await callMusicAssistant("player_queues/get", { queue_id: partyPlayer() })).result as Record<string, unknown> | null;
  if (!queue?.available || typeof queue.current_index !== "number") return null;
  const first = queue.current_index + 1;
  const { result } = await callMusicAssistant("player_queues/items", { queue_id: partyPlayer(), limit: QUEUE_SONGS, offset: first });
  const locked = typeof queue.last_locked_index === "number" ? queue.last_locked_index : -1;
  const items = (Array.isArray(result) ? result : []).map(mapItem).map(({ id, name, artist }, index) => ({ id, title: name, artist, fixed: first + index <= locked }));
  return { current: queue.current_item ? mapItem(queue.current_item) : null, items };
}

/** The whole upcoming list for the phone app's editor; same token rule as remoteStatus. */
export async function remoteQueue() {
  const songs = await upcomingSongs();
  if (!songs) return { available: false, title: null, artist: null, items: [], text: "Gerade läuft keine Musik." };
  return { available: true, title: songs.current?.name ?? null, artist: songs.current?.artist ?? null, items: songs.items, text: `${songs.items.length} Lieder in der Liste` };
}

// Play and pause instead of a toggle: with several phones, a toggle on an outdated screen does the opposite.
export const REMOTE_ACTIONS = ["play", "pause", "next", "previous"] as const;
export type RemoteCommand =
  | { action: typeof REMOTE_ACTIONS[number] }
  | { action: "volume"; level: number }
  | { action: "remove"; id: string }
  /** Puts a song behind another one; without `after` it plays next. */
  | { action: "move"; id: string; after: string | null };

/** Steers the party player for the phone app; same token rule as remoteStatus. */
export async function remoteCommand(command: RemoteCommand) {
  if (command.action === "volume") await callMusicAssistant("players/cmd/volume_set", { player_id: partyPlayer(), volume_level: command.level });
  else if (command.action === "remove" || command.action === "move") await editQueue(command);
  else await callMusicAssistant(`player_queues/${command.action}`, { queue_id: partyPlayer() });
}

async function editQueue(command: Extract<RemoteCommand, { action: "remove" | "move" }>) {
  const items = (await upcomingSongs())?.items ?? [];
  const from = items.findIndex((item) => item.id === command.id);
  if (from < 0) throw new ConvexError("Dieses Lied ist nicht mehr in der Liste.");
  if (items[from].fixed) throw new ConvexError("Dieses Lied kommt gleich und lässt sich nicht mehr ändern.");
  if (command.action === "remove") {
    await callMusicAssistant("player_queues/delete_item", { queue_id: partyPlayer(), item_id_or_index: command.id });
    return;
  }
  // Names the neighbour instead of a position: guests may have added or skipped songs since the phone last looked.
  const after = command.after === null ? -1 : items.findIndex((item) => item.id === command.after);
  if (command.after !== null && after < 0) throw new ConvexError("Die Liste hat sich geändert. Bitte noch einmal verschieben.");
  const front = items.findIndex((item) => !item.fixed);
  const to = Math.max(front, after < from ? after + 1 : after);
  // A shift of 0 means "to the front" in Music Assistant, not "stay".
  if (to !== from) await callMusicAssistant("player_queues/move_item", { queue_id: partyPlayer(), queue_item_id: command.id, pos_shift: to - from });
}
