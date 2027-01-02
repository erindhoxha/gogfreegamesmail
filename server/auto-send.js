// Sends a finished campaign draft to the list right away, without anyone clicking Send. The test
// copy goes out just before it, and the reminder says it was sent.
// The repo variable AUTO_SEND=off goes back to drafts that wait for you to send them.
// Same file in the Epic, Steam and GOG repos.

const autoSend = (env = process.env) => (env.AUTO_SEND || "").toLowerCase() !== "off";

// Returns when it was sent.
async function sendNow(mailjet, id, now = Date.now()) {
  await mailjet.post("campaigndraft", { version: "v3" }).id(id).action("send").request({});
  return new Date(now);
}

const timeLabel = (at) => `${at.toISOString().slice(11, 16)} UTC`;

module.exports = { autoSend, sendNow, timeLabel };
