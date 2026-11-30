import { dayKey, type AgeGroup } from "./tracking.ts";
export type DailyAggregate = { date: string; u15: number; o15: number; u: number[]; o: number[] };
const hourFormatter = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hourCycle: "h23" });
export const berlinHour = (timestamp: string) => Number(hourFormatter.format(new Date(timestamp)));
export function updateAggregate(previous: DailyAggregate | null, timestamp: string, group: AgeGroup, delta: number): DailyAggregate {
  const next = previous ? { ...previous, u: [...previous.u], o: [...previous.o] } : { date: dayKey(new Date(timestamp)), u15: 0, o15: 0, u: Array(24).fill(0), o: Array(24).fill(0) };
  const hours = next[group === "u15" ? "u" : "o"], hour = berlinHour(timestamp);
  // A missing bucket or fractional delta would otherwise store NaN, which passes the `< 0` check.
  if (!Number.isInteger(delta) || hours.length !== 24 || !Number.isFinite(hours[hour])) throw new Error("Ungültiger Zählerstand");
  next[group] += delta;
  hours[hour] += delta;
  if (next[group] < 0 || hours.some((n) => n < 0)) throw new Error("Ungültiger Zählerstand");
  return next;
}
