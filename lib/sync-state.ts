import { dayKey, isTrackEvent, STORAGE_PREFIX, type TrackEvent } from "./tracking.ts";

export type VisitRecord = TrackEvent & { cancelled: boolean; synced?: boolean; baseline?: number; activeRevision?: number; confirmed?: { cancelled: boolean; revision: number } };
export const eventKey = (event: TrackEvent) => `${STORAGE_PREFIX}${dayKey(new Date(event.timestamp))}:${event.id}`;

export function isVisitRecord(value: unknown): value is VisitRecord {
  return isTrackEvent(value) && typeof (value as VisitRecord).cancelled === "boolean";
}

const isRevision = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
// One normalization for reading and acknowledging: older local-only records lack `cancelled`,
// and malformed sync metadata is dropped instead of turning counts into NaN.
export function toVisitRecord(value: unknown): VisitRecord | null {
  if (!isTrackEvent(value)) return null;
  const { baseline, activeRevision, confirmed, ...event } = value as VisitRecord;
  const ack = confirmed as unknown as Record<string, unknown> | null | undefined;
  return {
    ...event, cancelled: event.cancelled === true, synced: event.synced === true,
    ...(baseline === 0 || baseline === 1 ? { baseline } : {}),
    ...(isRevision(activeRevision) ? { activeRevision } : {}),
    ...(ack && typeof ack === "object" && typeof ack.cancelled === "boolean" && isRevision(ack.revision) ? { confirmed: { cancelled: ack.cancelled, revision: ack.revision } } : {}),
  };
}

// Older local-only records become pending uploads automatically, with their original IDs.
export function readRecords(storage: Storage): VisitRecord[] {
  const records = new Map<string, VisitRecord>();
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(STORAGE_PREFIX)) continue;
    try {
      const record = toVisitRecord(JSON.parse(storage.getItem(key) ?? "null"));
      if (record) records.set(record.id, record);
    } catch { /* Never remove invalid or unrelated storage. */ }
  }
  return [...records.values()];
}

// A cancellation is a permanent tombstone: delayed uploads must never revive it.
// Earlier acknowledgements stay attached so a re-queued visit is still subtracted from snapshots that include it.
export function queueVisit(storage: Storage, event: TrackEvent, cancelled = false) {
  const key = eventKey(event);
  const previous = storage.getItem(key);
  const value = previous ? toVisitRecord(JSON.parse(previous)) : null;
  storage.setItem(key, JSON.stringify({ ...event, baseline: value?.baseline ?? (value?.synced && !value.cancelled ? 1 : 0), activeRevision: value?.activeRevision, confirmed: value?.confirmed, cancelled: cancelled || value?.cancelled === true, synced: false }));
}
