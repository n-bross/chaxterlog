import { fetchQuery } from "convex/nextjs";
import { getToken } from "@/lib/auth-server";
import { api } from "@/convex/_generated/api";
import { csv, monthlyRows, validDay } from "@/lib/export";
import { dayKey } from "@/lib/tracking";
export const runtime = "nodejs";
type Row = Record<string, unknown>;
const time = (timestamp: unknown) => new Date(String(timestamp)).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour12: false });
const date = (timestamp: unknown) => dayKey(new Date(String(timestamp)));
const columns = {
  daily: ["Datum (Europe/Berlin)", "U15", "Ü15", "Gesamt"],
  monthly: ["Monat", "Öffnungstage", "U15", "Ü15", "Gesamt", "Ø Besuche pro Öffnungstag"],
  csv: ["ID", "Datum (Berlin)", "Uhrzeit (Berlin)", "Zeitpunkt (UTC)", "Gruppe", "Status", "Benutzer", "Geräte-ID", "Gerätename beim Klick", "System / Browser", "Altbestand", "Importiert von", "Storniert von", "Storniert um (UTC)", "Redo von Besuchs-ID"],
};
function cells(format: "csv" | "daily", row: Row) {
  if (format === "daily") return [row.date, row.u15, row.o15, Number(row.u15) + Number(row.o15)];
  return [row.id, date(row.timestamp), time(row.timestamp), row.timestamp, row.group === "u15" ? "U15" : "Ü15", row.cancelled ? "storniert" : "gezählt", row.username, row.deviceId, row.deviceName, row.platform, row.legacy ? "ja" : "nein", row.importedBy, row.cancelledBy, row.cancelledAt, row.redoOf];
}
// Daily and monthly reports both read the daily totals; JSON carries visits and the correction log.
const sources = { csv: ["visits"], daily: ["daily"], monthly: ["daily"], json: ["visits", "corrections"] } as const;
type Format = keyof typeof sources;
const failed = () => Response.json({ error: "Export fehlgeschlagen. Bitte erneut versuchen." }, { status: 500 });

export async function GET(request: Request) {
  // One JWT for the whole download: fetching a token per page would hit the auth rate limit on large exports.
  let token: string | undefined, actor: { role: string } | null;
  try {
    token = await getToken();
    if (!token) return new Response(null, { status: 401 });
    actor = await fetchQuery(api.auth.currentUser, {}, { token });
  } catch (error) { console.error("export: auth lookup failed", error); return failed(); }
  if (!actor) return new Response(null, { status: 401 });
  const params = new URL(request.url).searchParams;
  const from = params.get("from") || "2000-01-01", to = params.get("to") || "2100-12-31";
  const format = (params.get("format") || "csv") as Format;
  if (!validDay(from) || !validDay(to) || from > to || !Object.hasOwn(sources, format)) return Response.json({ error: "Ungültiger Zeitraum oder Dateityp." }, { status: 400 });
  if (actor.role !== "admin" && format !== "daily" && format !== "monthly") return new Response(null, { status: 403 });

  // Pages are fetched only as fast as the client reads them, and stop when it disconnects.
  async function* chunks(): AsyncGenerator<string> {
    const kinds = sources[format];
    const monthDays: { date: string; u15: number; o15: number }[] = [];
    if (format === "json") yield `{"exportedAt":${JSON.stringify(new Date().toISOString())},"timezone":"Europe/Berlin","from":${JSON.stringify(from)},"to":${JSON.stringify(to)},"records":[`;
    else yield csv([columns[format]]);
    for (let index = 0; index < kinds.length; index++) {
      let cursor: string | null = null, first = true;
      if (format === "json" && index) yield '],"corrections":[';
      do {
        if (request.signal.aborted) return;
        const page: { page: Row[]; isDone: boolean; continueCursor: string } = await fetchQuery(api.exports.page, { kind: kinds[index], from, to, paginationOpts: { cursor, numItems: 100 } }, { token });
        let out = "";
        for (const row of page.page) {
          if (format === "json") { out += `${first ? "" : ","}${JSON.stringify(row)}`; first = false; }
          else if (format === "monthly") monthDays.push({ date: String(row.date), u15: Number(row.u15), o15: Number(row.o15) });
          else out += csv([cells(format, row)]).slice(1);
        }
        if (out) yield out;
        cursor = page.isDone ? null : page.continueCursor;
      } while (cursor);
    }
    if (format === "json") yield "]}";
    if (format === "monthly") for (const row of monthlyRows(monthDays)) yield csv([row]).slice(1);
  }
  const encoder = new TextEncoder();
  const iterator = chunks();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) {
          // An aborted request must not end with closing delimiters that make a partial file look complete.
          if (request.signal.aborted) controller.error(new Error("Export abgebrochen."));
          else controller.close();
        } else controller.enqueue(encoder.encode(next.value));
      } catch (error) { console.error("export failed", error); controller.error(error); }
    },
    async cancel() { await iterator.return(undefined); },
  });
  return new Response(stream, { headers: { "Content-Type": format === "json" ? "application/json; charset=utf-8" : "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="chaxterlog-${format}-${from}-${to}.${format === "json" ? "json" : "csv"}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
