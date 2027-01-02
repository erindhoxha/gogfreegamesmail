// Checks the automatic send of Mailjet drafts (auto-send.js). No network: Mailjet is faked.
const test = require("node:test");
const assert = require("node:assert/strict");
const { autoSend, sendNow, timeLabel } = require("../server/auto-send");

test("drafts go out on their own unless AUTO_SEND is off", () => {
  assert.equal(autoSend({}), true);
  assert.equal(autoSend({ AUTO_SEND: "" }), true);
  assert.equal(autoSend({ AUTO_SEND: "on" }), true);
  assert.equal(autoSend({ AUTO_SEND: "off" }), false);
  assert.equal(autoSend({ AUTO_SEND: "OFF" }), false);
});

test("a finished draft is sent to the list right away", async () => {
  const calls = [];
  const mailjet = { post: (resource, opts) => ({ id: (id) => ({ action: (action) => ({ request: async (body) => calls.push({ resource, opts, id, action, body }) }) }) }) };
  const at = await sendNow(mailjet, 123, Date.parse("2027-01-07T16:17:42Z"));
  assert.deepEqual(calls, [{ resource: "campaigndraft", opts: { version: "v3" }, id: 123, action: "send", body: {} }]);
  assert.equal(timeLabel(at), "16:17 UTC");
});

test("a second run doesn't make or send the same email again", async () => {
  const { createDraft, madeRecently, titleFor } = require("../server/draft-digest");
  const now = Date.parse("2027-01-07T17:20:00Z");
  const games = [{ title: "Game A" }, { title: "Game B" }];
  const earlier = (title, hoursAgo) => ({ ID: 7, Title: title, CreatedAt: new Date(now - hoursAgo * 3600e3).toISOString() });
  const fake = (data, posts = []) => ({ get: () => ({ request: async () => ({ body: { Data: data } }) }), post: () => { posts.push(1); throw new Error("should not post"); } });
  assert.equal(titleFor(games, false, new Date(now)), "GOG 2027-01-07: Game A, Game B");
  // Made an hour ago, or yesterday evening with yesterday's date: the same email.
  assert.equal((await madeRecently(fake([earlier("GOG 2027-01-07: Game A, Game B", 1)]), titleFor(games, false, new Date(now)), now)).ID, 7);
  assert.equal((await madeRecently(fake([earlier("GOG 2027-01-06: Game A, Game B", 23)]), titleFor(games, false, new Date(now)), now)).ID, 7);
  // Older than a day, other games, or the urgent one: a new email.
  assert.equal(await madeRecently(fake([earlier("GOG 2027-01-06: Game A, Game B", 25)]), titleFor(games), now), null);
  assert.equal(await madeRecently(fake([earlier("GOG 2027-01-07: Game C", 1)]), titleFor(games, false, new Date(now)), now), null);
  assert.equal(await madeRecently(fake([earlier("URGENT GOG 2027-01-07: Game A, Game B", 1)]), titleFor(games, false, new Date(now)), now), null);
  // createDraft stops before making anything.
  const posts = [];
  const recent = [{ ID: 9, Title: titleFor(games), CreatedAt: new Date().toISOString() }];
  assert.equal(await createDraft(fake(recent, posts), { subject: "s", html: "h", text: "t", games }), null);
  assert.equal(posts.length, 0);
});
