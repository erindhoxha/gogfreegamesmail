// Sends the welcome email to people who just signed up to the GOG list, once each.
// Started every 10 minutes by cron-job.org (.github/workflows/welcome-email.yml).
//
// Usage (from the repo root):
//   node server/send-welcome.js                  count who would get it; sends nothing
//   node server/send-welcome.js --test [address] send one copy to you (TEST_RECIPIENT)
//   node server/send-welcome.js --send           email the new subscribers, apply unsubscribes
//
// WELCOME_SINCE (an ISO date, a repository variable on GitHub) is the on switch: only signups
// after it get the email, and without it nobody does. The repo and its logs are public, so
// never print an address here; contacts are logged by their Mailjet ID.
require("dotenv").config();

const Mailjet = require("node-mailjet");
const { readHistory } = require("./history");
const { isLive, ends } = require("./site");
const { buildWelcomeHtml, buildWelcomeText } = require("./email");

const CONTACT_LIST_ID = process.env.MJ_CONTACT_LIST_ID || 10608265; // GOGFreeGamesMail
const FROM = {
  Email: process.env.MJ_FROM_EMAIL || "hello@gogfreegamesmail.com",
  Name: process.env.MJ_FROM_NAME || "GOG Free Games Mail",
};
const SUBJECT = "You're subscribed to GOG Free Games Mail";
const WELCOMED = "gfgm_welcomed"; // contact property in Mailjet: when the welcome email was sent
const CAMPAIGN = "gfgm-welcome";
const LEFT = "unsubscribed"; // the same property, once their unsubscribe click has been applied
const LOOK_BACK = 3 * 24 * 60 * 60 * 1000; // signups older than this are left alone
const MAX_PER_RUN = 100; // a busy day fits; more than this in one go is an import or bots
const PAGE = 1000;
// freegamesmail.com adds people to this list too, and sends its own welcome email for all the
// stores they picked. They're skipped here, so signing up there means one email, not four.
const COMBINED_SUBJECT = "Welcome to Free Games Mail";
const MIN_AGE = 60 * 1000; // gives that email time to show up in Mailjet before we look for it

const status = (err) => err.statusCode || err.response?.status;
// Only the status: Mailjet's error messages can quote the address.
const reason = (err) => (status(err) ? `Mailjet ${status(err)}` : err.code || "no response");

const v3 = { version: "v3" };

async function listMembers(mailjet) {
  const found = [];
  for (let offset = 0; ; offset += PAGE) {
    const res = await mailjet
      .get("listrecipient", v3)
      .request({}, { ContactsList: CONTACT_LIST_ID, Limit: PAGE, Offset: offset });
    found.push(...res.body.Data);
    if (res.body.Data.length < PAGE) break;
  }
  return found;
}

const recentSignups = (members, since) =>
  members.filter((r) => {
    const at = Date.parse(r.SubscribedAt);
    return r.IsActive && !r.IsUnsubscribed && at >= since && at <= Date.now() - MIN_AGE;
  });

// The unsubscribe link in an email sent one at a time, like this one, isn't tied to a list:
// Mailjet records the click but leaves the person subscribed. So take them off the list here.
// Each click is applied once (see LEFT), so someone who signs up again later stays on.
async function clickedUnsubscribe(mailjet, members) {
  const campaigns = await mailjet.get("campaign", v3).request({}, { CustomCampaign: CAMPAIGN, Limit: 10 });
  const campaign = campaigns.body.Data.find((c) => c.CustomValue === CAMPAIGN);
  if (!campaign) return [];
  const byContact = new Map(members.map((r) => [r.ContactID, r]));
  const found = new Set();
  for (let offset = 0; ; offset += PAGE) {
    const res = await mailjet
      .get("message", v3)
      .request({}, { Campaign: campaign.ID, MessageStatus: "unsub", Limit: PAGE, Offset: offset });
    for (const m of res.body.Data) {
      const member = byContact.get(m.ContactID);
      if (member && !member.IsUnsubscribed) found.add(m.ContactID);
    }
    if (res.body.Data.length < PAGE) break;
  }
  const leaving = [];
  for (const id of found) if ((await welcomeMark(mailjet, id)) !== LEFT) leaving.push(id);
  return leaving;
}

async function unsubscribe(mailjet, id) {
  const contact = (await mailjet.get("contact", v3).id(id).request()).body.Data[0];
  await mailjet
    .post("contactslist", v3)
    .id(CONTACT_LIST_ID)
    .action("managecontact")
    .request({ Email: contact.Email, Action: "unsub" });
  await setWelcomed(mailjet, id, LEFT);
}

async function gotCombinedWelcome(mailjet, { ContactID, SubscribedAt }) {
  const from = Math.floor(Date.parse(SubscribedAt) / 1000) - 5 * 60;
  const res = await mailjet
    .get("message", v3)
    .request({}, { Contact: ContactID, ShowSubject: true, FromTS: from, Limit: 100 });
  return res.body.Data.some((m) => m.Subject === COMBINED_SUBJECT);
}

async function welcomeMark(mailjet, id) {
  const res = await mailjet.get("contactdata", v3).id(id).request();
  return (res.body.Data[0]?.Data || []).find((d) => d.Name === WELCOMED)?.Value;
}

const setWelcomed = (mailjet, id, value) =>
  mailjet.put("contactdata", v3).id(id).request({ Data: [{ Name: WELCOMED, Value: value }] });

async function ensureProperty(mailjet) {
  const res = await mailjet.get("contactmetadata", v3).request({}, { Limit: 1000 });
  if (res.body.Data.some((d) => d.Name === WELCOMED)) return;
  await mailjet.post("contactmetadata", v3).request({ Datatype: "str", Name: WELCOMED, NameSpace: "static" });
}

const sendTo = (mailjet, email, items, subject = SUBJECT) =>
  mailjet.post("send", { version: "v3.1" }).request({
    Messages: [
      {
        From: FROM,
        To: [{ Email: email }],
        Subject: subject,
        HTMLPart: buildWelcomeHtml(items),
        TextPart: buildWelcomeText(items),
        TemplateLanguage: true, // lets Mailjet fill in [[UNSUB_LINK_EN]]
        CustomCampaign: subject === SUBJECT ? CAMPAIGN : `${CAMPAIGN}-test`,
      },
    ],
  });

// What's free right now, from the list the checker keeps.
const liveGames = (now = Date.now()) =>
  readHistory()
    .filter((g) => isLive(g, now))
    .map((g) => ({ ...g, note: g.endsAt ? `Free to keep until ${ends(g.endsAt)}` : "Free to keep for a limited time" }));

(async () => {
  const { MJ_APIKEY_PUBLIC, MJ_APIKEY_PRIVATE, WELCOME_SINCE } = process.env;
  if (!MJ_APIKEY_PUBLIC || !MJ_APIKEY_PRIVATE) throw new Error("MJ_APIKEY_PUBLIC / MJ_APIKEY_PRIVATE missing");
  const mailjet = Mailjet.apiConnect(MJ_APIKEY_PUBLIC, MJ_APIKEY_PRIVATE);

  const args = process.argv.slice(2);
  if (args.includes("--test")) {
    const to = args.find((a) => a.includes("@")) || process.env.TEST_RECIPIENT || "hello@erindhoxha.dev";
    const res = await sendTo(mailjet, to, liveGames(), `[TEST] ${SUBJECT}`);
    console.log(`test: ${res.body.Messages[0].Status}`);
    return;
  }

  const send = args.includes("--send");
  const members = await listMembers(mailjet);
  let failed = 0;

  // Also when welcome emails are off: people can still click the link in one they already have.
  const leaving = await clickedUnsubscribe(mailjet, members);
  if (leaving.length) console.log(`${leaving.length} clicked unsubscribe`);
  for (const id of send ? leaving : []) {
    try {
      await unsubscribe(mailjet, id);
      console.log(`unsubscribed contact ${id}`);
    } catch (err) {
      failed++;
      console.error(`unsubscribing contact ${id} failed: ${reason(err)}`);
    }
  }
  if (failed) process.exitCode = 1;

  if (!WELCOME_SINCE) return console.log("WELCOME_SINCE is not set, so welcome emails are off.");
  const start = Date.parse(WELCOME_SINCE);
  if (Number.isNaN(start)) throw new Error("WELCOME_SINCE is not a date, e.g. 2026-12-14T18:00:00Z");

  const recent = recentSignups(members, Math.max(start, Date.now() - LOOK_BACK));
  const waiting = [];
  for (const r of recent) if (!leaving.includes(r.ContactID) && !(await welcomeMark(mailjet, r.ContactID))) waiting.push(r);
  console.log(`${recent.length} recent signups, ${waiting.length} not welcomed yet`);
  if (!send || waiting.length === 0) return;
  if (waiting.length > MAX_PER_RUN)
    throw new Error(
      `${waiting.length} at once is over the limit of ${MAX_PER_RUN}, so nothing was sent. ` +
        "If it was an import, set WELCOME_SINCE to a time after it.",
    );

  await ensureProperty(mailjet);
  const items = liveGames();
  failed = 0;
  for (const signup of waiting) {
    const id = signup.ContactID;
    let marked = false;
    try {
      const contact = (await mailjet.get("contact", v3).id(id).request()).body.Data[0];
      if (contact.IsExcludedFromCampaigns || contact.IsSpamComplaining) continue;
      if (await gotCombinedWelcome(mailjet, signup)) {
        await setWelcomed(mailjet, id, "freegamesmail.com");
        console.log(`contact ${id} was welcomed by freegamesmail.com`);
        continue;
      }
      // Marked first: if the run dies here, someone misses a welcome email rather than getting it twice.
      await setWelcomed(mailjet, id, new Date().toISOString());
      marked = true;
      await sendTo(mailjet, contact.Email, items);
      console.log(`welcomed contact ${id}`);
    } catch (err) {
      failed++;
      console.error(`contact ${id} failed: ${reason(err)}`);
      // Mailjet refused it, so it wasn't sent: try again next run. With no answer it may have been.
      if (marked && status(err)) await setWelcomed(mailjet, id, "").catch(() => {});
    }
  }
  if (failed) throw new Error(`${failed} of ${waiting.length} failed`);
})().catch((err) => {
  console.error(status(err) ? reason(err) : err.message);
  process.exit(1);
});
