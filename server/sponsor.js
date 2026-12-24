// Paid sponsor spots for the GOG email. One sponsored card per email, below the games,
// labelled "Sponsored".
//
// GOG emails go out whenever a game turns free, not on a fixed day, so a sponsor books a
// date range instead of one send: their card is in every email drafted from `from` to
// `until` (YYYY-MM-DD, both included, UTC). Outside every range the email has no ad.
//
// Example:
//   {
//     from: "2026-12-14",
//     until: "2026-12-20",
//     name: "Starfall Studio",            // who paid; used in the tracking tag
//     title: "Starfall Tactics",          // card heading, keep it under ~60 characters
//     description: "A turn-based space strategy game. Out now on GOG, DRM-free.",
//     image: "https://example.com/banner.jpg", // 1104x620 or similar (shown 552px wide)
//     url: "https://www.gog.com/en/game/starfall_tactics",
//     cta: "Get it on GOG",               // button text, optional (default "Learn more")
//   },
const SPONSORS = [
  // A free extra run for the Epic sponsor, in whichever emails go out before Jan 7.
  {
    from: "2026-12-24",
    until: "2027-01-06",
    name: "Valor MMO",
    title: "Valor MMO — Face the Ice Colossus",
    description:
      "Team up to fight the Ice Colossus, race boats or build a home in a shared medieval world. Play the free pre-alpha on Windows and Linux.",
    image: "https://epicfreegamesmail.com/img/sponsors/valor-mmo.jpg",
    url: "https://www.valormmo.com/?utm_content=epic-free-games-mail#download",
    cta: "Play the free pre-alpha",
  },
];

const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// Tags the sponsor's link so its clicks can be told apart from the games' clicks.
function withUtm(url, sponsor) {
  const u = new URL(url);
  u.searchParams.set("utm_source", "gogfreegamesmail");
  u.searchParams.set("utm_medium", "email");
  u.searchParams.set("utm_campaign", `sponsor-${slug(sponsor.name || sponsor.title)}-${sponsor.from}`);
  return u.toString();
}

// The sponsor whose range includes `now`, or null.
function sponsorFor(now = new Date()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const entry = SPONSORS.find((s) => s.from <= today && today <= s.until);
  if (!entry) return null;
  for (const field of ["from", "until", "title", "url"]) {
    if (!entry[field]) throw new Error(`Sponsor starting ${entry.from || "?"} is missing "${field}"`);
  }
  return { ...entry, url: withUtm(entry.url, entry) };
}

module.exports = { sponsorFor, SPONSORS };
