import { ConvexError } from "convex/values";
// Production Convex replaces plain server error messages with "Server Error"; user-facing ones are ConvexError strings.
// Client code throws its German messages as plain `Error`s (name "Error"). Browser and runtime failures
// (TypeError "Failed to fetch", DOMException, RangeError, ...) carry other names and get the fallback.
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ConvexError) return typeof error.data === "string" ? error.data : fallback;
  if (error instanceof Error && error.name === "Error" && error.message && !/\[CONVEX|\[Request ID|Server Error/.test(error.message)) return error.message;
  return fallback;
}
