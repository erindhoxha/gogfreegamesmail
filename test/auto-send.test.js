// Checks the automatic send of Mailjet drafts (auto-send.js). No network: Mailjet is faked.
const test = require("node:test");
const assert = require("node:assert/strict");
const { autoSend, sendTime, scheduleSend, timeLabel, SEND_DELAY_MINUTES } = require("../server/auto-send");

test("drafts go out on their own unless AUTO_SEND is off", () => {
  assert.equal(autoSend({}), true);
  assert.equal(autoSend({ AUTO_SEND: "" }), true);
  assert.equal(autoSend({ AUTO_SEND: "on" }), true);
  assert.equal(autoSend({ AUTO_SEND: "off" }), false);
  assert.equal(autoSend({ AUTO_SEND: "OFF" }), false);
});

test("a draft is scheduled 30 minutes ahead, on a whole minute", async () => {
  assert.equal(SEND_DELAY_MINUTES, 30);
  const now = Date.parse("2027-01-07T16:17:42.500Z");
  assert.equal(sendTime(now).toISOString(), "2027-01-07T16:47:00.000Z");
  const calls = [];
  const mailjet = { post: (resource, opts) => ({ id: (id) => ({ action: (action) => ({ request: async (body) => calls.push({ resource, opts, id, action, body }) }) }) }) };
  const at = await scheduleSend(mailjet, 123, now);
  assert.deepEqual(calls, [{ resource: "campaigndraft", opts: { version: "v3" }, id: 123, action: "schedule", body: { Date: "2027-01-07T16:47:00Z" } }]);
  assert.equal(timeLabel(at), "16:47 UTC");
});
