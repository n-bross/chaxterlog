import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { requireActor } from "./auth";

/**
 * Guest link of the Music Assistant party (shown as a QR code in the settings).
 * Fetched live because Music Assistant can hand out a new join code. The token stays on the server.
 */
export const partyUrl = action({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    await requireActor(ctx);
    const base = process.env.MUSIC_ASSISTANT_URL?.replace(/\/+$/, "");
    const token = process.env.MUSIC_ASSISTANT_TOKEN;
    if (!base || !token) throw new ConvexError("Music Assistant ist auf dem Server nicht eingerichtet.");
    let response: Response;
    try {
      response = await fetch(`${base}/api`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ command: "party/url", message_id: "party-url", args: {} }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ConvexError("Music Assistant ist gerade nicht erreichbar.");
    }
    if (!response.ok) throw new ConvexError("Music Assistant hat den Party-Link nicht herausgegeben.");
    const url: unknown = await response.json().catch(() => null);
    if (typeof url !== "string" || !/^https?:\/\/[^\s]+$/.test(url)) throw new ConvexError("Der Party-Modus ist in Music Assistant nicht aktiv.");
    if (!url.startsWith("https://")) throw new ConvexError("Music Assistant hat keine öffentliche Adresse. Der QR-Code ginge nur im WLAN.");
    return url;
  },
});
