// Fills data/past.json with GOG giveaways from before our own checks began (Dec 10, 2026),
// from IsThereAnyDeal's giveaway archive: https://docs.isthereanydeal.com (their terms ask for a
// link, which is on the list page). Each one is looked up in GOG's catalog for its name, picture
// and link. Run by hand, once; the checks and the website don't use it.
// Usage: ITAD_API_KEY=... node server/import-past.js
const fs = require("fs");
const path = require("path");
const axios = require("axios");

const OUT = path.join(__dirname, "..", "data", "past.json");
const OUR_CHECKS_BEGAN = "2026-12-10"; // from here on, data/history.json has them
const REPEAT_DAYS = 14; // the same game listed twice this close together is one giveaway
const MAX_DAYS = 35; // longer than this, the archive's end date is wrong, so only the start date is kept

// Not a paid game that was free to keep: always-free games, goodie packs, and keys from elsewhere.
const SKIP = /gwent|free games collection|fallout: london|cave story|bloody hell|south scrimshaw|norco goodie|digital comic|digerati/i;
// Only for people who already owned the game, on Steam (GOG Connect) or on GOG.
const OWNERS_ONLY = /gog connect|only for owners|requires? ownership/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (iso) => new Date(iso).toISOString().slice(0, 10);
const unescape = (s) => s.replace(/&#0?39;/g, "'").replace(/&#34;|&quot;/g, '"').replace(/&amp;/g, "&");
const plain = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

async function retry(fn, tries = 4) {
  try {
    return await fn();
  } catch (error) {
    const status = error.response?.status;
    if (tries <= 1 || (status && status < 500 && status !== 429)) throw error;
    await sleep(status === 429 ? 30000 : 3000);
    return retry(fn, tries - 1);
  }
}

async function archive() {
  const all = [];
  for (let offset = 0; ; offset += 50) {
    const { data } = await retry(() =>
      axios.get("https://api.isthereanydeal.com/giveaways/v1", {
        params: { expired: true, limit: 50, offset, sort: "-publish" },
        headers: { "ITAD-API-Key": process.env.ITAD_API_KEY },
        timeout: 20000,
      }),
    );
    all.push(...data);
    if (data.length < 50) return all;
    await sleep(350);
  }
}

// Links go through an affiliate redirect, with GOG's own address inside.
function link(url) {
  try {
    return decodeURIComponent(url || "");
  } catch {
    return url || "";
  }
}

async function search(title) {
  const { data } = await retry(() =>
    axios.get("https://catalog.gog.com/v1/catalog", {
      params: { limit: 48, query: `like:${title}`, countryCode: "US", locale: "en-US", currencyCode: "USD" },
      timeout: 20000,
    }),
  );
  await sleep(400);
  return data?.products || [];
}

// The game in GOG's catalog: by its address if the archive has one, otherwise by its exact name.
async function onGog(title, slug) {
  const dashed = slug?.replace(/_/g, "-");
  const queries = [title, title.split(/ [-/|] |:/)[0]].map((q) => q.replace(/[™®]/g, "").trim());
  for (const q of new Set(queries)) {
    const products = await search(q);
    const match =
      products.find((p) => dashed && p.slug?.replace(/_/g, "-") === dashed) || products.find((p) => plain(p.title) === plain(title));
    if (match) return match;
  }
  return null;
}

async function main() {
  if (!process.env.ITAD_API_KEY) throw new Error("ITAD_API_KEY is not set");
  const found = (await archive())
    .filter((g) => g.shop?.name === "GOG" || /\bgog\b/i.test(g.title) || /gog\.com/.test(link(g.url)))
    .filter((g) => day(g.publish) < OUR_CHECKS_BEGAN && !SKIP.test(g.title) && !OWNERS_ONLY.test(`${g.title} ${g.note || ""}`))
    .sort((a, b) => a.publish.localeCompare(b.publish));

  const past = [];
  for (const g of found) {
    const from = day(g.publish);
    const days = g.expiry ? (Date.parse(g.expiry) - Date.parse(g.publish)) / 864e5 : Infinity;
    const until = days > MAX_DAYS ? from : day(g.expiry);
    // A few giveaways were several games at once: one entry each.
    const several = g.games.filter((x) => x.type === "game" || x.type === "package");
    const games = several.length ? several : [g.games[0] || { title: g.title.replace(/\s*-*\s*free (on|from) gog.*$/i, "") }];
    const slug = games.length === 1 ? link(g.url).match(/gog\.com\/(?:[a-z]{2}\/)?game\/([a-z0-9_]+)/)?.[1] : null;
    for (const game of games) {
      const name = unescape(game.title).split(" | ")[0].trim();
      const repeat = past.find((p) => plain(p.archiveName) === plain(name) && Date.parse(from) - Date.parse(p.lastSeen) < REPEAT_DAYS * 864e5);
      if (repeat) {
        if (until > repeat.lastSeen) repeat.lastSeen = until;
        continue;
      }
      const product = await onGog(name, slug);
      if (!product) console.log(`not in GOG's catalog: ${from} ${name} (${slug || "no address"})`);
      else if (plain(product.title) !== plain(name)) console.log(`name differs: ${name} -> ${product.title}`);
      if (product?.productType === "dlc") {
        console.log(`left out (dlc): ${product.title}`);
        continue;
      }
      past.push({
        kind: "keep",
        productId: product ? String(product.id) : "",
        title: (product?.title || name).trim(),
        image: product?.coverHorizontal || "",
        url: product?.storeLink || `https://www.gog.com/en/games?query=${encodeURIComponent(name)}`,
        firstSeen: from,
        lastSeen: until,
        archiveName: name,
      });
    }
  }
  for (const p of past) delete p.archiveName;
  past.sort((a, b) => b.firstSeen.localeCompare(a.firstSeen) || a.title.localeCompare(b.title));
  fs.writeFileSync(OUT, `${JSON.stringify(past, null, 2)}\n`);
  const years = {};
  for (const p of past) years[p.firstSeen.slice(0, 4)] = (years[p.firstSeen.slice(0, 4)] || 0) + 1;
  console.log(`${past.length} games, ${past.filter((p) => !p.image).length} without a picture`, years);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
