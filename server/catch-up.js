// Sends the current campaign to people who joined the GOG list after it went out, once each.
// "Current" is the last campaign really sent to the list in Mailjet (never a waiting draft), and only
// while all its games are still free (checked with GOG, live). Someone gets it only if they signed up after it was sent AND
// Mailjet has no record of sending it to them. Also takes people off the list who clicked
// unsubscribe in one of these emails. Run by .github/workflows/catch-up-email.yml.
//
// Usage (from the repo root):
//   node server/catch-up.js                  count who would get it; sends nothing
//   node server/catch-up.js --test [address] send one copy to you (TEST_RECIPIENT)
//   node server/catch-up.js --send           email them, apply unsubscribes
//
// CATCH_UP=on (a repository variable on GitHub) is the on switch: without it --send emails nobody.
// Nearly the same file is in the Epic, Steam and GOG repos: change all three together.
// The repo and its logs are public, so never print an address here; contacts are logged by Mailjet ID.
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });
const Mailjet = require("node-mailjet");
const { fetchFreeToKeep } = require("./gog");

const CONTACT_LIST_ID = Number(process.env.MJ_CONTACT_LIST_ID);
const FROM = { Email: process.env.MJ_FROM_EMAIL, Name: process.env.MJ_FROM_NAME || "GOG Free Games Mail" };
const fetchFree = fetchFreeToKeep;
const GAME_LINK = /href="([^"?]+)\?[^"]*utm_campaign=gog_free"/g; // the games in the email (see withUtm in email.js), not ads
const CAMPAIGN = "gfgm-catch-up";
// All three newsletters share one Mailjet account, so each has its own properties.
const CAUGHT_UP = "gfgm_caught_up"; // contact property in Mailjet: the last campaign sent to them this way
const LEFT_AT = "gfgm_catch_up_left"; // the email whose unsubscribe click was applied, by its send time
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const LOOK_BACK = 14 * 24 * HOUR; // an older campaign is never current
const SETTLE = 15 * MINUTE; // after a campaign is sent, for Mailjet's records of who got it to fill in
const MIN_LEFT = 2 * HOUR; // with less time to claim than this, they wait for the next campaign
const MAX_PER_RUN = 100; // more than this in one go is an import or bots
const PAGE = 1000;

const v3 = { version: "v3" };
const status = (err) => err.statusCode || err.response?.status;
// Only the status: Mailjet's error messages can quote the address.
const reason = (err) => (status(err) ? `Mailjet ${status(err)}` : err.code || "no response");

// Mailjet now and then drops the connection ("socket hang up") or answers with a server error.
// Those requests are tried twice more, but never a send: it may have gone out, and getting an
// email twice is worse than getting it on the next run.
const TRIES = 3;
const isBlip = (err) => !status(err) || status(err) >= 500 || status(err) === 429;
async function withRetries(request) {
  for (let tries = 1; ; tries++) {
    try {
      return await request();
    } catch (err) {
      if (tries >= TRIES || !isBlip(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, tries * 2000));
    }
  }
}
const retrying = (mailjet) => {
  const wrap = (method) => (resource, options) => {
    const req = mailjet[method](resource, options);
    if (resource === "send") return req;
    const request = req.request.bind(req);
    req.request = (...args) => withRetries(() => request(...args));
    return req;
  };
  return { get: wrap("get"), put: wrap("put"), post: wrap("post") };
};

// ---- Who and what (no network; tested in test/catch-up.test.js)

// The last campaign sent to the list. One-off emails, like this script's own, have no NewsLetterID.
const latestCampaign = (campaigns) =>
  campaigns
    .filter((c) => c.ListID === CONTACT_LIST_ID && c.NewsLetterID && !c.IsDeleted && Date.parse(c.SendStartAt))
    .sort((a, b) => Date.parse(b.SendStartAt) - Date.parse(a.SendStartAt))[0];

const isSettled = (campaign, now = Date.now()) => {
  const end = Date.parse(campaign.SendEndAt);
  return end >= Date.parse(campaign.SendStartAt) && now - end >= SETTLE;
};

const joinedAfter = (members, campaign) =>
  members.filter((m) => m.IsActive && !m.IsUnsubscribed && Date.parse(m.SubscribedAt) > Date.parse(campaign.SendStartAt));

// The games in the email. On GOG they're all free to keep.
const gamesIn = (html) => [...new Set([...html.matchAll(GAME_LINK)].map((m) => m[1]))].map((url) => ({ url, kind: "keep" }));

// The end times the email itself gives ("until 21 December at 14:00 UTC"; it leaves out the year).
function deadlinesIn(html, sentAt) {
  return [...html.matchAll(/until (\d{1,2} [A-Z][a-z]+) at (\d{2}:\d{2}) UTC/g)].map(([, day, time]) => {
    const inYear = (year) => Date.parse(`${day} ${year} ${time} UTC`);
    const year = new Date(sentAt).getUTCFullYear();
    return inYear(year) < sentAt - 30 * 24 * HOUR ? inYear(year + 1) : inYear(year);
  });
}

// Every game in the email must be free right now, in the way the email says, and no end time, the
// store's or the email's, may be past or near. With several games, one ending is enough to stop.
function isCurrent(html, free, sentAt, now = Date.now()) {
  const games = gamesIn(html);
  return (
    games.length > 0 &&
    deadlinesIn(html, sentAt).every((end) => end - now >= MIN_LEFT) &&
    games.every(({ url, kind }) => free.some((g) => g.url === url && g.kind === kind && (!g.endsAt || g.endsAt - now >= MIN_LEFT)))
  );
}

// ---- Mailjet

async function all(mailjet, resource, filters) {
  const found = [];
  for (let offset = 0; ; offset += PAGE) {
    const res = await mailjet.get(resource, v3).request({}, { ...filters, Limit: PAGE, Offset: offset });
    found.push(...res.body.Data);
    if (res.body.Data.length < PAGE) return found;
  }
}

const daysAgo = (ms) => Math.floor((Date.now() - ms) / 1000);

const findCampaign = async (mailjet) =>
  latestCampaign(await all(mailjet, "campaign", { FromTS: daysAgo(LOOK_BACK) }));

// The email exactly as it was sent, with any changes made in Mailjet and that day's ad.
async function contentOf(mailjet, campaign) {
  const res = await mailjet.get("campaigndraft", v3).id(campaign.NewsLetterID).action("detailcontent").request();
  const { "Html-part": html, "Text-part": text } = res.body.Data[0];
  if (!html?.includes("[[UNSUB_LINK_EN]]")) throw new Error("The campaign has no unsubscribe link; not sending it");
  return { subject: campaign.Subject, html, text };
}

async function gotCampaign(mailjet, contactId, campaign) {
  const res = await mailjet.get("message", v3).request({}, { Contact: contactId, Campaign: campaign.ID, Limit: 1 });
  return res.body.Data.length > 0;
}

async function property(mailjet, id, name) {
  const res = await mailjet.get("contactdata", v3).id(id).request();
  return (res.body.Data[0]?.Data || []).find((d) => d.Name === name)?.Value;
}

const setProperty = (mailjet, id, name, value) =>
  mailjet.put("contactdata", v3).id(id).request({ Data: [{ Name: name, Value: value }] });

async function ensureProperties(mailjet) {
  const res = await mailjet.get("contactmetadata", v3).request({}, { Limit: 1000 });
  for (const Name of [CAUGHT_UP, LEFT_AT])
    if (!res.body.Data.some((d) => d.Name === Name))
      await mailjet.post("contactmetadata", v3).request({ Datatype: "str", Name, NameSpace: "static" });
}

const contactOf = async (mailjet, id) => (await mailjet.get("contact", v3).id(id).request()).body.Data[0];

const sendTo = (mailjet, email, { subject, html, text }, campaign = CAMPAIGN) =>
  mailjet.post("send", { version: "v3.1" }).request({
    Messages: [
      {
        From: FROM,
        To: [{ Email: email }],
        Subject: subject,
        HTMLPart: html,
        ...(text && { TextPart: text }),
        TemplateLanguage: true, // lets Mailjet fill in [[UNSUB_LINK_EN]]
        CustomCampaign: campaign,
      },
    ],
  });

// The unsubscribe link in an email sent one at a time isn't tied to a list: Mailjet records the
// click but leaves the person subscribed. So take them off here. Each email's click is applied
// once (LEFT_AT), so someone who signs up again later stays on.
async function applyUnsubscribes(mailjet, members, send) {
  const res = await mailjet.get("campaign", v3).request({}, { CustomCampaign: CAMPAIGN, Limit: 10 });
  const campaign = res.body.Data.find((c) => c.CustomValue === CAMPAIGN);
  const left = new Set();
  if (!campaign) return { left, failed: 0 };
  const byContact = new Map(members.map((m) => [m.ContactID, m]));
  const clicks = new Map(); // contact -> send time of the newest email they unsubscribed from
  for (const m of await all(mailjet, "message", { Campaign: campaign.ID, MessageStatus: "unsub" })) {
    const member = byContact.get(m.ContactID);
    if (member && !member.IsUnsubscribed && !(clicks.get(m.ContactID) >= m.ArrivedAt)) clicks.set(m.ContactID, m.ArrivedAt);
  }
  let failed = 0;
  for (const [id, sentAt] of clicks) {
    try {
      if ((await property(mailjet, id, LEFT_AT)) >= sentAt) continue;
      left.add(id);
      if (!send) continue;
      const { Email } = await contactOf(mailjet, id);
      await mailjet.post("contactslist", v3).id(CONTACT_LIST_ID).action("managecontact").request({ Email, Action: "unsub" });
      await setProperty(mailjet, id, LEFT_AT, sentAt);
      console.log(`unsubscribed contact ${id}`);
    } catch (err) {
      left.add(id); // don't email them while this is unsure
      failed++;
      console.error(`unsubscribing contact ${id} failed: ${reason(err)}`);
    }
  }
  return { left, failed };
}

async function main() {
  const { MJ_APIKEY_PUBLIC, MJ_APIKEY_PRIVATE, CATCH_UP } = process.env;
  if (!MJ_APIKEY_PUBLIC || !MJ_APIKEY_PRIVATE) throw new Error("MJ_APIKEY_PUBLIC / MJ_APIKEY_PRIVATE missing");
  if (!CONTACT_LIST_ID || !FROM.Email) throw new Error("MJ_CONTACT_LIST_ID / MJ_FROM_EMAIL missing");
  const mailjet = retrying(Mailjet.apiConnect(MJ_APIKEY_PUBLIC, MJ_APIKEY_PRIVATE));
  const args = process.argv.slice(2);

  if (args.includes("--test")) {
    const campaign = await findCampaign(mailjet);
    if (!campaign) throw new Error("No campaign was sent in the last 14 days");
    const to = args.find((a) => a.includes("@")) || process.env.TEST_RECIPIENT || "hello@erindhoxha.dev";
    const email = await contentOf(mailjet, campaign);
    const res = await sendTo(mailjet, to, { ...email, subject: `[TEST] ${email.subject}` }, `${CAMPAIGN}-test`);
    return console.log(`test of "${email.subject}": ${res.body.Messages[0].Status}`);
  }

  const send = args.includes("--send");
  const members = await all(mailjet, "listrecipient", { ContactsList: CONTACT_LIST_ID });
  // Also when it's switched off: people can still click the link in one they already have.
  const { left, failed: unsubFailed } = await applyUnsubscribes(mailjet, members, send);
  if (unsubFailed) process.exitCode = 1;

  if (send && CATCH_UP !== "on") return console.log("CATCH_UP is not on, so nobody was emailed.");
  const campaign = await findCampaign(mailjet);
  if (!campaign) return console.log("no campaign in the last 14 days");
  console.log(`last campaign: "${campaign.Subject}", sent ${campaign.SendStartAt}`);
  if (!isSettled(campaign)) return console.log("it was only just sent; waiting for Mailjet's records");

  const joined = joinedAfter(members, campaign).filter((m) => !left.has(m.ContactID));
  if (!joined.length) return console.log("nobody joined since");

  const email = await contentOf(mailjet, campaign);
  const current = isCurrent(email.html, await fetchFree(), Date.parse(campaign.SendStartAt));
  if (!current) {
    console.log("its games are over, or nearly; new people wait for the next campaign");
    if (send) return;
  }

  const waiting = [];
  for (const { ContactID } of joined) {
    if ((await property(mailjet, ContactID, CAUGHT_UP)) === String(campaign.NewsLetterID)) continue;
    if (await gotCampaign(mailjet, ContactID, campaign)) continue;
    waiting.push(ContactID);
  }
  console.log(`${joined.length} joined since, ${waiting.length} of them didn't get it`);
  if (!send || !waiting.length) return;
  if (waiting.length > MAX_PER_RUN)
    throw new Error(`${waiting.length} at once is over the limit of ${MAX_PER_RUN}, so nothing was sent. Was it an import, or bots?`);

  await ensureProperties(mailjet);
  let failed = 0;
  for (const id of waiting) {
    let marked = false;
    try {
      const contact = await contactOf(mailjet, id);
      if (contact.IsExcludedFromCampaigns || contact.IsSpamComplaining) continue;
      // Marked first: if the run dies here, someone misses this email rather than getting it twice.
      await setProperty(mailjet, id, CAUGHT_UP, String(campaign.NewsLetterID));
      marked = true;
      await sendTo(mailjet, contact.Email, email);
      console.log(`sent to contact ${id}`);
    } catch (err) {
      failed++;
      console.error(`contact ${id} failed: ${reason(err)}`);
      // Mailjet refused it, so it wasn't sent: try again next run. With no answer, or a server
      // error, it may have been.
      if (marked && status(err) >= 400 && status(err) < 500) await setProperty(mailjet, id, CAUGHT_UP, "").catch(() => {});
    }
  }
  if (failed) throw new Error(`${failed} of ${waiting.length} failed`);
}

if (require.main === module)
  main().catch((err) => {
    console.error(status(err) ? reason(err) : err.message);
    process.exit(1);
  });

module.exports = { latestCampaign, isSettled, joinedAfter, gamesIn, isCurrent };
