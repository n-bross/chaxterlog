import { isUuid } from "./correction-types.ts";
export type Device = { id: string; name: string; platform: string };
const DEVICE_STORAGE_KEY = "chaxterlog:device:v1";
export function createId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function detectPlatform(ua: string) {
  if (/Android/i.test(ua)) return "Android";
  if (/iPad|iPhone/i.test(ua)) return "iOS/iPadOS";
  if (/Windows/i.test(ua)) return "Windows";
  if (/Mac/i.test(ua)) return "macOS/iPadOS";
  return "Browser";
}
// Browser-specific tokens first: mobile Edge, Chrome and Firefox also contain "Chrome" or "Safari".
function detectBrowser(ua: string) {
  if (/Edg(e|A|iOS)?\//.test(ua)) return "Edge";
  if (/SamsungBrowser/.test(ua)) return "Samsung Internet";
  if (/Firefox|FxiOS/.test(ua)) return "Firefox";
  if (/Chrome|CriOS/.test(ua)) return "Chrome";
  if (/Safari/.test(ua)) return "Safari";
  return "Browser";
}
export function getDevice(): Device {
  const raw = localStorage.getItem(DEVICE_STORAGE_KEY);
  if (raw) {
    try {
      const value: unknown = JSON.parse(raw);
      const device = value as Partial<Device> | null;
      if (device && typeof device === "object" && isUuid(device.id) && typeof device.name === "string" && typeof device.platform === "string") return device as Device;
    } catch { /* Recover this installation's metadata without touching visits. */ }
  }
  const id = createId();
  const ua = navigator.userAgent;
  const platform = detectPlatform(ua);
  const device = { id, name: `${platform} · ${id.slice(0, 4)}`, platform: `${platform} / ${detectBrowser(ua)}` };
  localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(device));
  return device;
}
export function renameDevice(name: string): Device {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) throw new Error("Gerätename fehlt.");
  const device = { ...getDevice(), name: trimmed };
  localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(device));
  return device;
}
