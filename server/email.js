// Builds the digest email as HTML, rendered in code because campaign drafts can't use
// `var:items` loops. Same layout as the Epic Free Games Mail email (epic_free_games/email-v2):
// one card per game, small tags, a button, a short P.S. and a plain footer, in the site's purple.
//
// Light is the default (inline styles). Dark mode comes from a prefers-color-scheme
// <style> block, which Apple Mail, iOS Mail and Outlook (mac/iOS) honour.
// Gmail ignores that block and auto-darkens light emails on its own, which looks fine;
// a dark-first email is what Gmail inverts into white, so don't go back to that.

// Colours from gogfreegamesmail.com: dark purple background, soft lavender text, purple button.
const LIGHT = {
  page: "#FFFFFF",
  card: "#FFFFFF",
  border: "#E6E1EE",
  ink: "#1A1424",
  text: "#2F2838",
  muted: "#6E6680",
  btnBg: "#7A3FC4", // site "Subscribe" purple
  btnText: "#FFFFFF",
  link: "#6B33B5",
  tagBg: "#F1EDF6",
};

const DARK = {
  page: "#1F1929", // site background
  card: "#251E31",
  border: "#3B2F4D",
  ink: "#EBE5F2", // same as the site's headings
  text: "#BDB3CB",
  muted: "#9A8FAB",
  btnBg: "#7A3FC4",
  btnText: "#FFFFFF",
  link: "#C39BFF", // site link colour
  tagBg: "#352A45",
};

const C = LIGHT;
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const SITE_URL = "https://gogfreegamesmail.com";
const EPIC_URL = "https://epicfreegamesmail.com/?utm_source=gfgm&utm_medium=email&utm_campaign=crosspromo";
const STEAM_URL = "https://steamfreegamesmail.com/?utm_source=gfgm&utm_medium=email&utm_campaign=crosspromo";
const FGM_URL = "https://freegamesmail.com/?only=roundup&utm_source=gfgm&utm_medium=email&utm_campaign=crosspromo#email"; // signup with only "Any other game" ticked
const COFFEE_URL = "https://www.buymeacoffee.com/erindhoxha";
const ADVERTISE_URL = "https://gogfreegamesmail.com/advertise";
const { sponsorFor } = require("./sponsor");

const withUtm = (url) => `${url}?utm_source=gfgm&utm_medium=email&utm_campaign=gog_free`;

// Each class swaps one colour in dark mode. Outlook's phone apps mark dark mode with
// [data-ogsc] (text colours) and [data-ogsb] (backgrounds), so the rules are repeated for both.
const darkRules = (p = "") => `
  ${p}.bg { background:${DARK.page} !important; }
  ${p}.card { background:${DARK.card} !important; border-color:${DARK.border} !important; }
  ${p}.rule { border-color:${DARK.border} !important; }
  ${p}.ink, ${p}.ink a { color:${DARK.ink} !important; }
  ${p}.txt { color:${DARK.text} !important; }
  ${p}.muted, ${p}.muted a { color:${DARK.muted} !important; }
  ${p}.tag { background:${DARK.tagBg} !important; color:${DARK.text} !important; }
  ${p}.btn { background:${DARK.btnBg} !important; }
  ${p}.btn a { color:${DARK.btnText} !important; }
  ${p}a.link { color:${DARK.link} !important; }`;

const STYLE = `<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (prefers-color-scheme: dark) {${darkRules()}
  }
  ${darkRules("[data-ogsc] ")}
  ${darkRules("[data-ogsb] ")}
  /* Gmail only (u + .body): keeps white button text white in Gmail's own dark mode.
     The button colour itself is protected by background-image, which Gmail doesn't recolour. */
  u + .body .gm-screen { background:#000; mix-blend-mode:screen; display:inline-block; }
  u + .body .gm-diff { background:#000; mix-blend-mode:difference; display:inline-block; }
  @media (max-width: 480px) { .pad { padding-left:20px !important; padding-right:20px !important; } }
</style>`;

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const truncate = (text, max = 170) => {
  if (!text || text.length <= max) return text || "";
  return `${text.slice(0, text.lastIndexOf(" ", max)).replace(/[,.;:]$/, "")}…`;
};

// Every GOG find is free to keep (GOG has no free weekends).
function buildSubject(games) {
  return games.length === 1 ? `Free on GOG: ${games[0].title}` : `${games.length} free GOG games to claim`;
}

const p = (html, { cls = "txt", size = 15, color = C.text, margin = "0 0 12px", extra = "" } = {}) =>
  `<p class="${cls}" style="margin:${margin};font-family:${FONT};font-size:${size}px;line-height:1.55;color:${color};${extra}">${html}</p>`;

const link = (href, label, cls = "link", color = C.link) =>
  `<a class="${cls}" href="${esc(href)}" target="_blank" style="color:${color};text-decoration:underline;text-underline-offset:2px;">${label}</a>`;

const button = (href, label) => `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td class="btn" bgcolor="${C.btnBg}" style="border-radius:6px;background:${C.btnBg};background-image:linear-gradient(${C.btnBg},${C.btnBg});">
      <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:15px;font-weight:600;color:${C.btnText};text-decoration:none;"><span class="gm-screen"><span class="gm-diff">${label}&nbsp;&rarr;</span></span></a>
    </td>
  </tr></table>`;

// Small neutral label (pill).
const tag = (label) =>
  `<span class="tag" style="display:inline-block;padding:3px 8px;border-radius:4px;background:${C.tagBg};font-family:${FONT};font-size:12px;font-weight:600;color:${C.text};">${label}</span>`;

function priceLine(game) {
  if (game.kind !== "keep" || !game.price) return "";
  return p(
    `<span class="muted" style="text-decoration:line-through;color:${C.muted};">${esc(game.price)}</span>&nbsp;&nbsp;<strong class="ink" style="color:${C.ink};">Free</strong>`,
    { margin: "0 0 18px" },
  );
}

function gameCard(game) {
  const href = withUtm(game.url);
  const img = game.image
    ? `<tr><td><a href="${esc(href)}" target="_blank"><img src="${esc(game.image)}" width="552" alt="${esc(game.title)}" style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:8px 8px 0 0;"></a></td></tr>`
    : "";
  return `
  <tr><td style="padding:0 0 20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="card" bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.border};border-radius:8px;">
      ${img}
      <tr><td class="pad" style="padding:20px 24px 24px;">
        <p style="margin:0 0 10px;">${tag("Free to keep")}</p>
        ${p(esc(game.title), { cls: "ink", size: 20, color: C.ink, margin: "0 0 4px", extra: "font-weight:700;line-height:1.3;" })}
        ${p(esc(game.note), { cls: "muted", size: 14, color: C.muted, margin: "0 0 12px" })}
        ${game.description ? p(esc(truncate(game.description)), { margin: "0 0 16px" }) : ""}
        ${priceLine(game)}
        ${button(href, "Claim on GOG")}
      </td></tr>
    </table>
  </td></tr>`;
}

// Paid spot (see sponsor.js). Same card as a game, with a "Sponsored" tag, so it's clearly
// an ad without looking out of place.
function sponsorCard(s) {
  const img = s.image
    ? `<tr><td><a href="${esc(s.url)}" target="_blank"><img src="${esc(s.image)}" width="552" alt="${esc(s.title)}" style="display:block;width:100%;max-width:552px;height:auto;border:0;border-radius:8px 8px 0 0;"></a></td></tr>`
    : "";
  return `
  <tr><td style="padding:0 0 20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="card" bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.border};border-radius:8px;">
      ${img}
      <tr><td class="pad" style="padding:20px 24px 24px;">
        <p style="margin:0 0 10px;">${tag("Sponsored")}</p>
        ${p(esc(s.title), { cls: "ink", size: 20, color: C.ink, margin: "0 0 8px", extra: "font-weight:700;line-height:1.3;" })}
        ${s.description ? p(esc(truncate(s.description)), { margin: "0 0 16px" }) : ""}
        ${button(s.url, esc(s.cta || "Learn more"))}
      </td></tr>
    </table>
  </td></tr>`;
}

const heading = () => ["Free to keep on GOG", "Claim before the offer ends and the game stays in your GOG library, DRM-free."];

const psNote = () => `
  <tr><td style="padding:12px 4px 8px;">
    ${p(`<strong class="ink" style="color:${C.ink};">P.S.</strong> I also run an ${link(EPIC_URL, "Epic version")} that emails you the free Epic Games Store games every Thursday, and a ${link(STEAM_URL, "Steam version")} for Steam games that go 100% off or are free for the weekend. Sign up if you play there too. For free games on itch.io, IndieGala and other stores, there's ${link(FGM_URL, "Free Games Mail")}.`, { margin: "0 0 14px" })}
    ${p(`If these emails save you some money, you can ${link(COFFEE_URL, "buy me a coffee")}. Thanks for reading!`, { margin: "0 0 4px" })}
    ${p("Erind", { cls: "ink", color: C.ink, margin: "0", extra: "font-weight:600;" })}
  </td></tr>`;

const footer = () => `
  <tr><td style="padding:24px 4px 0;"><div class="rule" style="border-top:1px solid ${C.border};font-size:0;line-height:0;">&nbsp;</div></td></tr>
  <tr><td style="padding:16px 4px 0;">
    ${p(`You're getting this because you signed up at ${link(SITE_URL, "gogfreegamesmail.com", "muted", C.muted)}.`, { cls: "muted", size: 12, color: C.muted, margin: "0 0 4px" })}
    ${p(link("[[UNSUB_LINK_EN]]", "Unsubscribe", "muted", C.muted), { cls: "muted", size: 12, color: C.muted, margin: "0 0 4px" })}
    ${p(`Not affiliated with GOG or CD PROJEKT. ${link(ADVERTISE_URL, "Advertise in this email", "muted", C.muted)}`, { cls: "muted", size: 12, color: C.muted, margin: "0" })}
  </td></tr>`;

// The page around the rows: styles, hidden preview text and the 552px column.
function page(preheader, rows) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">
<title>GOG Free Games Mail</title>
${STYLE}
</head>
<body class="body bg" style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="bg" bgcolor="${C.page}" style="background:${C.page};"><tr><td align="center" style="padding:32px 16px 40px;">
  <table role="presentation" width="552" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:552px;">
${rows}  </table>
</td></tr></table>
</body></html>
`;
}

function buildHtml(games, sponsor = sponsorFor()) {
  const [title, intro] = heading();
  const preheader = `${title}: ${games.map((g) => g.title).join(", ")}`;

  return page(
    preheader,
    `    <tr><td style="padding:0 4px 24px;">
      ${p("GOG Free Games Mail", { cls: "muted", size: 13, color: C.muted, margin: "0 0 14px", extra: "font-weight:600;" })}
      ${p(esc(title), { cls: "ink", size: 26, color: C.ink, margin: "0 0 8px", extra: "font-weight:700;line-height:1.25;letter-spacing:-0.3px;" })}
      ${p(esc(intro), { cls: "muted", color: C.muted, margin: "0" })}
    </td></tr>
    ${games.map(gameCard).join("")}
    ${sponsor ? sponsorCard(sponsor) : ""}
    ${psNote()}
    ${footer()}
`,
  );
}

function buildText(games, sponsor = sponsorFor()) {
  const block = (g) =>
    [g.title, g.description, g.kind === "keep" ? `${g.price ? `${g.price} -> ` : ""}Free` : "", g.note, withUtm(g.url)]
      .filter(Boolean)
      .join("\n");
  return [
    `FREE TO KEEP ON GOG\n\n${games.map(block).join("\n\n")}`,
    sponsor ? [`SPONSORED: ${sponsor.title}`, sponsor.description && truncate(sponsor.description), sponsor.url].filter(Boolean).join("\n") : "",
    `P.S. I also run an Epic version that emails you the free Epic Games Store games every Thursday, and a Steam version for Steam games that go 100% off or are free for the weekend:\nEpic: ${EPIC_URL}\nSteam: ${STEAM_URL}\nitch.io, IndieGala and more: ${FGM_URL}`,
    `Buy me a coffee: ${COFFEE_URL}\nErind`,
    "Unsubscribe: [[UNSUB_LINK_EN]]",
    `Advertise in this email: ${ADVERTISE_URL}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

// The welcome email for a new subscriber (send-welcome.js), with the games that are free right
// now. Often there are none, and then it links to the website's list instead.
const WELCOME_HEADING = "Thanks for signing up to GOG Free Games Mail";
const WELCOME_INTRO =
  "You'll get an email when a paid GOG game turns free to keep, at most once a day. Nothing on days without a giveaway.";

function buildWelcomeHtml(games) {
  return page(
    games.length ? `Free on GOG right now: ${games.map((g) => g.title).join(", ")}` : "Here's what to expect",
    `
    <tr><td style="padding:0 4px 24px;">
      ${p(WELCOME_HEADING, { cls: "ink", size: 20, color: C.ink, margin: "0 0 12px", extra: "font-weight:600;line-height:1.35;" })}
      ${p(WELCOME_INTRO, { margin: "0" })}
    </td></tr>
    <tr><td style="padding:0 4px 16px;">
      ${
        games.length
          ? p("Free right now:", { margin: "0" })
          : p("Nothing is free on GOG right now, so the next giveaway will be your first email.", { margin: "0 0 16px" }) +
            button(`${SITE_URL}/free-games`, "See past free games")
      }
    </td></tr>
    ${games.map(gameCard).join("")}
    ${psNote()}
    ${footer()}
`,
  );
}

function buildWelcomeText(games) {
  return [
    WELCOME_HEADING,
    WELCOME_INTRO,
    games.length
      ? `Free right now:\n\n${games.map((g) => [g.title, g.note, withUtm(g.url)].join("\n")).join("\n\n")}`
      : `Nothing is free on GOG right now, so the next giveaway will be your first email.\nPast free games: ${SITE_URL}/free-games`,
    `I also run an Epic version: ${EPIC_URL}\nand a Steam version: ${STEAM_URL}`,
    "Erind",
    "Unsubscribe: [[UNSUB_LINK_EN]]",
  ].join("\n\n");
}

module.exports = { buildSubject, buildHtml, buildText, buildWelcomeHtml, buildWelcomeText };
