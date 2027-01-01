// Run with: npm test. Checks the pages in other languages (server/i18n.js). No network is used.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { LANGS, CODES, missingPhrases, seenIn } = require("../server/i18n");

test("every language has every string English has", () => {
  for (const code of CODES) {
    assert.deepEqual(Object.keys(LANGS[code]).sort(), Object.keys(LANGS.en).sort(), code);
    assert.deepEqual(Object.keys(LANGS[code].home).sort(), Object.keys(LANGS.en.home).sort(), `${code} home`);
  }
});

test("every English text of the home page is still in docs/index.html, so it gets translated", () => {
  assert.deepEqual(missingPhrases(fs.readFileSync(path.join(__dirname, "..", "docs", "index.html"), "utf8")), []);
});

test("plurals and dates follow each language", () => {
  assert.equal(LANGS.pl.games(23), "23 gry");
  assert.equal(seenIn("ja", { firstSeen: "2026-12-18", lastSeen: "2026-12-20" }), "2026年12月18日～12月20日");
});

test("the game pages have every string in every language", () => {
  const { GG } = require("../server/game-i18n");
  for (const code of CODES) assert.deepEqual(Object.keys(GG[code]).sort(), Object.keys(GG.en).sort(), code);
});
