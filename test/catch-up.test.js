// Run with: npm test. Checks who gets the catch-up email and when (server/catch-up.js). No network is used.
process.env.MJ_CONTACT_LIST_ID = "123";
const test = require("node:test");
const assert = require("node:assert/strict");
const { latestCampaign, isSettled, joinedAfter, isCurrent } = require("../server/catch-up");
const { buildHtml } = require("../server/email");

const sent = { ID: 2, ListID: 123, NewsLetterID: 20, SendStartAt: "2026-12-18T20:29:37Z", SendEndAt: "2026-12-18T20:29:38Z" };
const now = Date.parse("2026-12-18T22:00:00Z");
const HOUR = 3600000;
const game = (id, endsAt = null) => ({ kind: "keep", appId: id, title: `Game ${id}`, note: "Free to keep", url: `https://www.gog.com/en/game/${id}`, endsAt });

test("the campaign is the last one sent to this list, not another newsletter's or a one-off email", () => {
  const older = { ...sent, ID: 1, SendStartAt: "2026-12-14T21:57:47Z" };
  const other = { ...sent, ID: 3, ListID: 456, SendStartAt: "2026-12-18T21:00:00Z" };
  const oneOff = { ...sent, ID: 4, NewsLetterID: 0, SendStartAt: "2026-12-18T21:00:00Z" };
  assert.equal(latestCampaign([older, other, sent, oneOff]).ID, 2);
});

test("it waits until a campaign has finished sending", () => {
  assert.equal(isSettled(sent, Date.parse("2026-12-18T20:35:00Z")), false);
  assert.equal(isSettled(sent, now), true);
});

test("only subscribed people who joined after the send are considered", () => {
  const m = (ContactID, SubscribedAt, over) => ({ ContactID, SubscribedAt, IsActive: true, IsUnsubscribed: false, ...over });
  const members = [m(1, "2026-12-18T20:00:00Z"), m(2, "2026-12-18T21:00:00Z"), m(3, "2026-12-18T21:00:00Z", { IsUnsubscribed: true })];
  assert.deepEqual(joinedAfter(members, sent).map((x) => x.ContactID), [2]);
});

test("the email is current only while all its games are free, with 2 hours left", () => {
  const html = buildHtml([game("11"), game("22")], null);
  assert.equal(isCurrent(html, [game("11"), game("22", now + 3 * HOUR), game("33")], now), true);
  assert.equal(isCurrent(html, [game("11"), game("22", now + HOUR)], now), false);
  assert.equal(isCurrent(html, [game("11")], now), false);
  assert.equal(isCurrent(html, [], now), false);
});

test("an ad isn't taken for one of the games", () => {
  const ad = { title: "Ad", url: "https://www.gog.com/en/game/99?utm_campaign=sponsor-ad" };
  assert.equal(isCurrent(buildHtml([game("11")], ad), [game("11")], now), true);
  assert.equal(isCurrent(buildHtml([], ad), [game("11")], now), false);
});
