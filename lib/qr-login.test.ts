import assert from "node:assert/strict";
import test from "node:test";
import { tokenFromQr } from "./qr-login.ts";

const token = "user_123.abcdefghijklmnopqrstuvwxyz";
const origin = "https://chaxterlog.example";

test("tokenFromQr accepts a bare token and this app's login URL", () => {
  assert.equal(tokenFromQr(` ${token} `, origin), token);
  assert.equal(tokenFromQr(`${origin}/login/qr#${token}`, origin), token);
});

test("tokenFromQr rejects other sites, other pages and malformed tokens", () => {
  assert.equal(tokenFromQr(`https://evil.example/login/qr#${token}`, origin), null);
  assert.equal(tokenFromQr(`${origin}/konto#${token}`, origin), null);
  assert.equal(tokenFromQr(`${origin}/login/qr#short`, origin), null);
  assert.equal(tokenFromQr("hello world", origin), null);
});
