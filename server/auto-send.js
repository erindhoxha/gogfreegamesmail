// Sends a finished campaign draft to the list without anyone clicking Send: it's scheduled
// SEND_DELAY_MINUTES ahead, so the test copy and the reminder arrive first, and there's time to
// cancel it in Mailjet (Campaigns > Scheduled) if something looks wrong.
// The repo variable AUTO_SEND=off goes back to drafts that wait for you to send them.
// Same file in the Epic, Steam and GOG repos.

const SEND_DELAY_MINUTES = 30;
const autoSend = (env = process.env) => (env.AUTO_SEND || "").toLowerCase() !== "off";

// The send time, a whole minute, as Mailjet wants it (2027-01-07T16:47:00Z).
function sendTime(now = Date.now()) {
  const at = new Date(now + SEND_DELAY_MINUTES * 60 * 1000);
  at.setUTCSeconds(0, 0);
  return at;
}

async function scheduleSend(mailjet, id, now = Date.now()) {
  const at = sendTime(now);
  await mailjet.post("campaigndraft", { version: "v3" }).id(id).action("schedule").request({ Date: at.toISOString().replace(/\.\d{3}Z$/, "Z") });
  return at;
}

const timeLabel = (at) => `${at.toISOString().slice(11, 16)} UTC`;

module.exports = { SEND_DELAY_MINUTES, autoSend, sendTime, scheduleSend, timeLabel };
