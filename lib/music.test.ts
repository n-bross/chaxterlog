import assert from "node:assert/strict";
import test from "node:test";
import { blockedAsMixedContent, normalizeMusicUrl, readMusicUrl, MUSIC_URL_KEY } from "./music.ts";

test("music: addresses are normalised and only http(s) is accepted", () => {
  assert.equal(normalizeMusicUrl("192.168.1.13:8095"), "http://192.168.1.13:8095/");
  assert.equal(normalizeMusicUrl(" https://musik.example.de/ma "), "https://musik.example.de/ma");
  assert.equal(normalizeMusicUrl(""), null);
  assert.equal(normalizeMusicUrl("javascript:alert(1)"), null);
  assert.equal(normalizeMusicUrl("ftp://host"), null);
  assert.equal(normalizeMusicUrl("http://user:pw@host"), null);
  assert.equal(readMusicUrl({ getItem: (key) => (key === MUSIC_URL_KEY ? "192.168.1.13:8095" : null) }), "http://192.168.1.13:8095/");
  assert.equal(readMusicUrl({ getItem: () => { throw new Error("blocked"); } }), null);
});

test("music: http inside an https page is blocked", () => {
  assert.equal(blockedAsMixedContent("https:", "http://192.168.1.13:8095/"), true);
  assert.equal(blockedAsMixedContent("http:", "http://192.168.1.13:8095/"), false);
  assert.equal(blockedAsMixedContent("https:", "https://musik.example.de/"), false);
});
