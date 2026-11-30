import assert from "node:assert/strict";
import test from "node:test";
import { ConvexError } from "convex/values";
import { errorMessage } from "./errors.ts";

test("errorMessage shows intentional messages and hides technical ones", () => {
  assert.equal(errorMessage(new Error("Die Passwörter stimmen nicht überein."), "x"), "Die Passwörter stimmen nicht überein.");
  assert.equal(errorMessage(new ConvexError("Kein Zugriff."), "x"), "Kein Zugriff.");
  assert.equal(errorMessage(new TypeError("Failed to fetch"), "x"), "x");
  assert.equal(errorMessage(new Error("[CONVEX M(visits:upload)] Server Error"), "x"), "x");
  assert.equal(errorMessage(new Error(""), "x"), "x");
  assert.equal(errorMessage("boom", "x"), "x");
});
