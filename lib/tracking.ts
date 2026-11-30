import { isUuid, isCorrection, type Correction } from "./correction-types.ts";
export type AgeGroup = "u15" | "o15";
export type TrackEvent = {
  id: string;
  group: AgeGroup;
  timestamp: string;
  order?: number;
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  userId?: string;
  username?: string;
  legacy?: boolean;
  redoOf?: string;
  corrections?: Correction[];
};
export type Counts = Record<AgeGroup, number>;
export const STORAGE_PREFIX = "chaxterlog:event:";

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
});

// The café's calendar day, also when the device is set to another time zone.
export function dayKey(date: Date = new Date()): string {
  const parts = dayFormatter.formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
const berlinTime = (date: Date) => timeFormatter.format(date);

// Visits entered later for a past day get no invented clock time: they are stamped 00:00 Berlin
// on that day. The café is never open then, so statistics read hour 0 as "nachgetragen".
export const BACKFILL_HOUR = 0;
export function backfillTime(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  for (const offsetHours of [1, 2]) {
    const candidate = new Date(Date.UTC(year, month - 1, date) - offsetHours * 3_600_000);
    if (dayKey(candidate) === day && berlinTime(candidate) === "00:00:00") return candidate;
  }
  throw new Error("Ungültiges Kalenderdatum");
}

export function isTrackEvent(value: unknown): value is TrackEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Record<string, unknown>;
  return isUuid(event.id)
    && (event.group === "u15" || event.group === "o15")
    && typeof event.timestamp === "string"
    && (event.order === undefined || (typeof event.order === "number" && Number.isFinite(event.order)))
    && Number.isFinite(Date.parse(event.timestamp))
    && ["deviceId", "deviceName", "platform", "userId", "username"].every((key) => event[key] === undefined || (typeof event[key] === "string" && event[key].length <= 100))
    && (event.deviceId === undefined || /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(event.deviceId as string))
    && (event.legacy === undefined || typeof event.legacy === "boolean")
    && (event.redoOf === undefined || isUuid(event.redoOf))
    && (event.corrections === undefined || Array.isArray(event.corrections) && event.corrections.length <= 100 && event.corrections.every(isCorrection));
}

// Only a boolean `true` cancels, matching readRecords in sync-state.
const isActive = (event: TrackEvent) => (event as TrackEvent & { cancelled?: unknown }).cancelled !== true;
// Newest first; equal orders fall back to the ID so the list and both undo targets agree.
export const compareLatest = (a: TrackEvent, b: TrackEvent) => (b.order ?? Date.parse(b.timestamp)) - (a.order ?? Date.parse(a.timestamp)) || b.id.localeCompare(a.id);

// A separate key per click prevents simultaneous tabs from overwriting each other.
export function readDay(storage: Storage, day = dayKey()) {
  const counts: Counts = { u15: 0, o15: 0 };
  let latest: { key: string; event: TrackEvent } | null = null;
  const latestGroup: Record<AgeGroup, { key: string; event: TrackEvent } | null> = { u15: null, o15: null };
  const prefix = `${STORAGE_PREFIX}${day}:`;
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const event: unknown = JSON.parse(raw);
      if (isTrackEvent(event) && isActive(event) && dayKey(new Date(event.timestamp)) === day) {
        counts[event.group]++;
        if (!latest || compareLatest(event, latest.event) < 0) latest = { key, event };
        const current = latestGroup[event.group];
        if (!current || compareLatest(event, current.event) < 0) latestGroup[event.group] = { key, event };
      }
    } catch { /* Ignore malformed entries; never erase saved clicks. */ }
  }
  return { counts, latest, latestGroup };
}

export function readCounts(storage: Storage, day = dayKey()): Counts {
  return readDay(storage, day).counts;
}

export function readEvents(storage: Storage): TrackEvent[] {
  const events: TrackEvent[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(STORAGE_PREFIX)) continue;
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const event: unknown = JSON.parse(raw);
      if (isTrackEvent(event) && isActive(event)) events.push(event);
    } catch { /* Keep corrupt entries untouched; display valid visits. */ }
  }
  return events.sort(compareLatest);
}

// Read again at the moment of undo, so a stale tab does not undo an older click.
export function undoLastClick(storage: Storage, day = dayKey(), correction?: Correction, group?: AgeGroup): TrackEvent | null {
  const { latest, latestGroup } = readDay(storage, day);
  const target = group ? latestGroup[group] : latest;
  if (!target) return null;
  storage.setItem(target.key, JSON.stringify({ ...target.event, cancelled: true, synced: false, ...(correction ? { corrections: [...target.event.corrections ?? [], correction] } : {}) }));
  return target.event;
}
