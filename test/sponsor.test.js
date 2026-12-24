// Run with: npm test. Checks that a `once` sponsor is only in the first draft (server/sponsor.js). No network is used.
const test = require("node:test");
const assert = require("node:assert/strict");
const { sponsorFor } = require("../server/sponsor");

test("a once-only ad runs in its range until a draft has used it", () => {
  assert.equal(sponsorFor(new Date("2026-12-23T12:00:00Z"), []), null);
  const ad = sponsorFor(new Date("2026-12-24T12:00:00Z"), []);
  assert.equal(ad.name, "Valor MMO");
  assert.equal(ad.key, "valor-mmo-2026-12-24");
  assert.equal(sponsorFor(new Date("2026-12-28T12:00:00Z"), [ad.key]), null);
  assert.equal(sponsorFor(new Date("2027-01-07T12:00:00Z"), []), null);
});
