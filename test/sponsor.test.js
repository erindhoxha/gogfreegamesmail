// Run with: npm test. Checks that a `once` sponsor is only in the first draft (server/sponsor.js). No network is used.
const test = require("node:test");
const assert = require("node:assert/strict");
const { sponsorFor, SPONSORS } = require("../server/sponsor");

test("a once-only ad runs in its range until a draft has used it", () => {
  const booking = { from: "2030-03-01", until: "2030-03-07", once: true, name: "Starfall Studio", title: "Starfall Tactics", url: "https://example.com/" };
  SPONSORS.push(booking);
  try {
    assert.equal(sponsorFor(new Date("2030-02-28T12:00:00Z"), []), null);
    const ad = sponsorFor(new Date("2030-03-01T12:00:00Z"), []);
    assert.equal(ad.name, "Starfall Studio");
    assert.equal(ad.key, "starfall-studio-2030-03-01");
    assert.equal(sponsorFor(new Date("2030-03-04T12:00:00Z"), [ad.key]), null);
    assert.equal(sponsorFor(new Date("2030-03-08T12:00:00Z"), []), null);
  } finally {
    SPONSORS.splice(SPONSORS.indexOf(booking), 1);
  }
});
