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
