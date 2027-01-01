// A page for GOG games people search for, at docs/game/<slug>.html ("is <game> free on GOG"):
// every game GOG gave away more than once, and one-time giveaways of games normally $10 or more.
// It answers that first, then lists every time the game was free, with what the game is (from
// GOG's store data, saved in data/game-info.json). Cheaper one-time giveaways would be thin pages
// with nothing on them the lists don't show, so they have none.
// site.js writes the pages on every build; check-free-games.js looks up new games' details first.
const fs = require("fs");
const path = require("path");
const axios = require("axios");

const INFO_FILE = path.join(__dirname, "..", "data", "game-info.json");
const RETRY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const site = () => require("./site"); // site.js requires this file too

const slugify = (title) =>
  title
    .replace(/[®™]/g, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(\d),(\d)/g, "$1$2")
    .replace(/&/g, " and ")
    .replace(/\+/g, " plus ")
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// "Warhammer 40,000: Gladius", without the ® and ™ some store titles carry.
const clean = (title) => title.replace(/[®™]/g, "").replace(/\s+/g, " ").trim();

// The same game: GOG's product id, or for the few old entries without one, the title.
const gameKey = (g) => g.productId || `title:${g.title.toLowerCase().replace(/[^a-z0-9]/g, "")}`;

const MIN_PRICE = 10; // dollars, for a one-time giveaway to get a page
const dollars = (price) => Number(String(price || "").replace(/[^0-9.]/g, "")) || 0;

// Every game, as key -> its giveaways (newest first).
function byGame(games) {
  const all = new Map();
  for (const g of games) {
    if (!all.has(gameKey(g))) all.set(gameKey(g), []);
    all.get(gameKey(g)).push(g);
  }
  for (const list of all.values()) list.sort((a, b) => b.firstSeen.localeCompare(a.firstSeen));
  return all;
}

// Map of key -> { key, productId, slug, path, title, giveaways (newest first) } for the games with
// a page. The price is GOG's normal one (from info), or what the giveaway was saved with.
function gamePages(games, info = readInfo()) {
  const pages = new Map();
  const slugs = new Set();
  for (const [key, giveaways] of byGame(games)) {
    const price = dollars(info[key]?.price) || Math.max(...giveaways.map((g) => dollars(g.price)));
    if (giveaways.length < 2 && price < MIN_PRICE) continue;
    let slug = slugify(giveaways[0].title) || key;
    if (slugs.has(slug)) slug = `${slug}-${giveaways[0].productId || pages.size}`;
    slugs.add(slug);
    pages.set(key, { key, productId: giveaways[0].productId, slug, path: `/game/${slug}`, title: giveaways[0].title, giveaways });
  }
  return pages;
}

// ---- What the game is, from GOG -----------------------------------------------------------

const tidy = (s = "") =>
  s
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// The first sentences of a description, up to about 300 characters.
function short(s) {
  const text = tidy(s);
  if (text.length <= 320) return text;
  let out = "";
  for (const sentence of text.match(/[^.!?…]+[.!?…]+["'”’)]*\s*/g) || [text]) {
    if (out && (out + sentence).length > 320) break;
    out += sentence;
  }
  return out.length > 320 ? `${out.slice(0, out.lastIndexOf(" ", 300))}…` : out.trim();
}

async function fetchInfo(productId) {
  const res = await axios.get(`https://api.gog.com/v2/games/${productId}`, { params: { locale: "en-US" }, timeout: 10000 });
  const data = res.data;
  if (!data?.description) return null;
  // The normal US price, even during a sale. A game GOG no longer sells has none.
  const prices = await axios
    .get(`https://api.gog.com/products/${productId}/prices`, { params: { countryCode: "US" }, timeout: 10000 })
    .catch(() => null);
  const base = dollars(prices?.data?._embedded?.prices?.find((p) => p.currency?.code === "USD")?.basePrice) / 100;
  return {
    description: short(data.description),
    developer: tidy((data._embedded?.developers || []).map((d) => d.name).join(", ")),
    publisher: tidy(data._embedded?.publisher?.name || ""),
    price: base ? `$${base.toFixed(2)}` : "",
  };
}

const readInfo = () => (fs.existsSync(INFO_FILE) ? JSON.parse(fs.readFileSync(INFO_FILE, "utf8")) : {});

// Looks up every game that isn't saved yet (or wasn't found a month ago) and saves it: every
// game, not just those with a page, since its price decides whether it gets one. Never throws:
// a game that can't be looked up has no description until a later run.
async function updateInfo(games, now = Date.now()) {
  const info = readInfo();
  let changed = false;
  for (const [key, giveaways] of byGame(games)) {
    if (!giveaways[0].productId) continue;
    const saved = info[key];
    if (saved?.description) continue;
    if (saved && now - new Date(saved.checked).getTime() < RETRY_DAYS * DAY_MS) continue;
    let found = null;
    try {
      found = await fetchInfo(giveaways[0].productId);
    } catch {
      found = null;
    }
    info[key] = found || { checked: new Date(now).toISOString().slice(0, 10) };
    changed = true;
  }
  if (changed) {
    const sorted = Object.fromEntries(Object.entries(info).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(INFO_FILE, `${JSON.stringify(sorted, null, 2)}\n`);
  }
  return info;
}

// ---- The page ----------------------------------------------------------------------------

const times = (n) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// "2 giveaways"
const tally = (list) => plural(list.length, "giveaway", "giveaways");

// The longest wait between two of its free dates ("" if under a month).
function longestGap(list) {
  let longest = 0;
  for (let i = 1; i < list.length; i++) longest = Math.max(longest, new Date(list[i - 1].firstSeen) - new Date(list[i].lastSeen));
  const months = Math.floor(longest / (30.44 * DAY_MS));
  if (months >= 24) return `over ${Math.floor(months / 12)} years`;
  return months >= 1 ? plural(months, "month", "months") : "";
}

// Is it free now? A page only changes when the site is rebuilt, so a "yes" with a known end
// also carries what to say once it's over (the script at the bottom swaps it in).
function answer(page, now) {
  const { esc, seen, isLive, localTime } = site();
  const name = esc(clean(page.title));
  const live = page.giveaways.find((g) => isLive(g, now));
  const past = page.giveaways.filter((g) => g !== live);
  const notNow = (list) =>
    list.length === 1
      ? `<strong>Not right now.</strong> GOG gave ${name} away for free once, ${esc(seen(list[0]))}.`
      : `<strong>Not right now.</strong> GOG has given ${name} away for free ${times(list.length)}. The last time was ${esc(seen(list[0]))}.`;
  if (!live) return `<p class="answer">${notNow(page.giveaways)}</p>`;
  const until = live.endsAt ? `, until ${localTime(live.endsAt)}` : "";
  const yes = `<strong>Yes, it's free to keep right now</strong>${until}. Add it to your GOG library before then and it's yours for good, DRM-free.`;
  return `<p class="answer"${live.endsAt ? ` data-until="${new Date(live.endsAt).toISOString()}"` : ""}>${yes}</p>${
    live.endsAt && past.length ? `
      <p class="answer" data-after hidden>${notNow([live, ...past])}</p>` : ""
  }`;
}

function dateRow(g, years) {
  const { esc, seen, yearPath } = site();
  const year = g.firstSeen.slice(0, 4);
  const when = esc(seen(g));
  const label = years.includes(year) ? `<a href="${yearPath(year)}">${when}</a>` : when;
  const details = ["Free to keep", g.price && `normally ${g.price}`].filter(Boolean).join(" · ");
  return `
          <li><span class="name">${label}</span><span class="sub">${esc(details)}</span></li>`;
}

// GOG's pictures can be 2 MB; its image server also has a 639px-wide one of about 40 KB.
const picture = (url = "") => url.replace(/(\/[0-9a-f]{64})(?:_[a-z0-9_]+)?\.(?:png|jpe?g|webp)$/, "$1_product_card_v2_mobile_slider_639.webp");

const monthYear = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

function card(p, info) {
  const { esc, seen } = site();
  const name = clean(p.title);
  const image = p.giveaways.find((g) => g.image)?.image;
  const letter = esc((name.match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase());
  const blurb = info[p.key]?.description;
  return `
        <a class="card" href="${p.path}">
          <span class="pic" aria-hidden="true">${letter}${image ? `<img src="${esc(picture(image))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ""}</span>
          <span class="body">
            <span class="title">${esc(name)}</span>${blurb ? `
            <span class="blurb">${esc(blurb)}</span>` : ""}
            <span class="when">${p.giveaways.length === 1 ? "Free once ·" : `Free ${times(p.giveaways.length)} · last`} ${esc(monthYear(p.giveaways[0].lastSeen))}</span>
          </span>
        </a>`;
}

const storeUrl = (page) => page.giveaways.find((g) => g.url)?.url || "";

function structuredData(page, url, title, description, about) {
  const { SITE } = site();
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url,
        url,
        name: title,
        description,
        inLanguage: "en",
        isPartOf: { "@id": `${SITE}/#website` },
        breadcrumb: { "@id": `${url}#breadcrumb` },
        about: {
          "@type": "VideoGame",
          name: clean(page.title),
          ...(storeUrl(page) ? { url: storeUrl(page) } : {}),
          ...(about?.description ? { description: about.description } : {}),
          ...(about?.developer ? { author: { "@type": "Organization", name: about.developer } } : {}),
          ...(about?.publisher ? { publisher: { "@type": "Organization", name: about.publisher } } : {}),
        },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "Free games", item: `${SITE}/free-games` },
          { "@type": "ListItem", position: 3, name: clean(page.title), item: url },
        ],
      },
    ],
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

// How many other games each page shows: 6 fills the grid on phones (2 across) and wider screens (3 across).
const OTHERS = 6;

function render(page, pages, now, info, years) {
  const { esc, seen, SITE, cssVersion } = site();
  const name = clean(page.title);
  const url = `${SITE}${page.path}`;
  const about = info[page.key]?.description ? info[page.key] : null;
  const price = about?.price || page.giveaways.find((g) => g.kind === "keep" && g.price)?.price || "";
  const image = page.giveaways.find((g) => g.image)?.image || "";
  const store = storeUrl(page);
  const gap = longestGap(page.giveaways);
  const by = about
    ? [about.developer && `By ${about.developer}`, about.publisher && about.publisher !== about.developer && `published by ${about.publisher}`]
        .filter(Boolean)
        .join(", ")
    : "";

  const n = page.giveaways.length;
  const title = n > 1 ? `Is ${name} Free on GOG? All ${n} Giveaway Dates` : `Is ${name} Free on GOG? When It Was Given Away`;
  const description = `${name} has been free on GOG ${times(n)}: ${page.giveaways
    .slice(0, 3)
    .map((g) => seen(g))
    .join("; ")}${page.giveaways.length > 3 ? " and more" : ""}. Whether it's free now, and every date it was free.`;
  const again =
    n > 1
      ? `GOG doesn't announce its giveaways ahead. It has given ${name} away ${times(n)}${gap ? `, and the longest wait between two was ${gap}` : ""}.`
      : `GOG doesn't announce its giveaways ahead, and it rarely gives the same game away twice, so the best way not to miss one is to be told when it starts.`;

  const byNewest = [...pages.values()].sort((a, b) => b.giveaways[0].firstSeen.localeCompare(a.giveaways[0].firstSeen) || a.slug.localeCompare(b.slug));
  const at = byNewest.indexOf(page);
  const others = [...byNewest.slice(at + 1), ...byNewest.slice(0, at)].slice(0, OTHERS);

  return `<!DOCTYPE html>
<!-- Generated by server/site.js and server/game-pages.js. Edit those, not this file. -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${url}" />
    <meta name="robots" content="index, follow" />
    <meta name="theme-color" content="#17121f" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png" />
    <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
    <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
    <link rel="manifest" href="/site.webmanifest" />
    <link href="/styles/output.css?v=${cssVersion()}" rel="stylesheet" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="GOG Free Games Mail" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${esc(image ? picture(image) : `${SITE}/img/og-image.jpg?v=5`)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${esc(image ? picture(image) : `${SITE}/img/og-image.jpg?v=5`)}" />
    <style>
      /* GOG's colours (tailwind.config.js): panel #3b2f4d, raised #2a2238, ink #ebe5f2, text #bdb3cb, muted #9a8fab, link #c39bff. */
      h2 { margin: 36px 0 12px; color: #ebe5f2; font-size: 20px; font-weight: 700; }
      .answer { margin: 12px 0; color: #ebe5f2; font-size: 18px; }
      .answer strong { color: #fff; }
      .hero { display: block; width: 100%; aspect-ratio: 460 / 215; margin: 20px 0 12px; border-radius: 10px; background: #2a2238; object-fit: cover; }
      .about { margin: 0 0 6px; }
      .by { margin: 0 0 16px; color: #9a8fab; font-size: 14px; }
      .store { display: inline-flex; gap: 8px; color: #c39bff; font-weight: 600; text-decoration: underline; }
      .dates { overflow: hidden; border: 1px solid #3b2f4d; border-radius: 12px; background: #2a2238; }
      .dates li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; padding: 12px 16px; }
      .dates li + li { border-top: 1px solid rgba(255, 255, 255, 0.06); }
      .dates .name { color: #ebe5f2; font-weight: 600; }
      .dates a { color: inherit; text-decoration: none; }
      .dates a:hover { color: #c39bff; text-decoration: underline; }
      .dates .sub { color: #9a8fab; font-size: 14px; }
      .others { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 12px; }
      .card { display: flex; flex-direction: column; overflow: hidden; border: 1px solid #3b2f4d; border-radius: 10px; background: #2a2238; color: inherit; text-decoration: none; transition: border-color 0.15s, background-color 0.15s; }
      .card:hover { border-color: #c39bff; background: #33293f; }
      .card:focus-visible { outline: 2px solid #c39bff; outline-offset: 2px; }
      .card .pic { position: relative; display: flex; align-items: center; justify-content: center; aspect-ratio: 460 / 215; background: #3b2f4d; color: #9a8fab; font-size: 24px; font-weight: 700; }
      .card .pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
      .card .body { display: flex; flex: 1; flex-direction: column; gap: 4px; padding: 12px 14px 14px; }
      .card .title { color: #ebe5f2; font-weight: 600; line-height: 1.3; }
      .card:hover .title { color: #c39bff; }
      .card .blurb { display: -webkit-box; overflow: hidden; font-size: 14px; line-height: 1.45; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
      .card .when { margin-top: auto; padding-top: 6px; color: #9a8fab; font-size: 13px; }
      .signup { margin-top: 40px; padding: 20px; border: 1px solid #3b2f4d; border-radius: 8px; }
      .signup a, main > p a, footer a { color: #c39bff; text-decoration: underline; }
    </style>
    ${structuredData(page, url, title, description, about)}
  </head>
  <body class="bg-gog-bg text-gog-text overflow-x-hidden">
    <nav class="border-b border-gog-panel/60 bg-gog-header/40 text-[15px] font-semibold max-[360px]:text-sm" aria-label="Main">
      <div class="mx-auto flex h-16 max-w-screen-sm items-center justify-between gap-3 px-4 max-[360px]:gap-2 max-[360px]:px-3">
        <a href="/" class="flex items-center gap-2 whitespace-nowrap rounded-md font-bold text-gog-ink outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link"><img src="/favicon.svg" alt="" width="24" height="24" class="h-6 w-6 flex-none" /><span class="max-[560px]:sr-only">GOG Free Games Mail</span></a>
        <div class="flex items-center gap-1 max-[360px]:gap-0">
          <a href="/free-games" class="rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 hover:bg-gog-panel hover:text-gog-ink">All free games</a>
          <a href="/advertise" class="rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 hover:bg-gog-panel hover:text-gog-ink">Advertise</a>
          <a href="/#subscribe" class="rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 ml-1 bg-gog-buy text-white hover:bg-[#8a4fd4]">Subscribe</a>
        </div>
      </div>
    </nav>
    <main id="main" class="mx-auto w-full max-w-screen-sm px-4 pb-16 pt-8">
      <h1 class="text-3xl font-bold text-gog-ink">Is ${esc(name)} free on GOG?</h1>
      ${answer(page, now)}
      ${image ? `<img class="hero" src="${esc(picture(image))}" alt="${esc(name)}" decoding="async" onerror="this.remove()">` : ""}
      ${about ? `<p class="about">${esc(about.description)}</p>
      <p class="by">${by ? `${esc(by.replace(/\.$/, ""))}. ` : ""}Description from GOG.</p>` : ""}
      ${price ? `<p>Normally ${esc(price)} on GOG.</p>` : ""}
      ${store ? `<a class="store" href="${esc(store)}" target="_blank" rel="noopener">See ${esc(name)} on GOG <span aria-hidden="true">&rarr;</span></a>` : ""}

      <h2>${n > 1 ? `Every time ${esc(name)} was free on GOG` : `When ${esc(name)} was free on GOG`}</h2>
      <ul class="dates">${page.giveaways.map((g) => dateRow(g, years)).join("")}
      </ul>

      <h2>Will it be free again?</h2>
      <p>${esc(again)}</p>

      <div class="signup">
        <p class="font-bold text-gog-ink">Want the next GOG giveaway in your inbox?</p>
        <p class="mt-1">GOG Free Games Mail checks GOG every 30 minutes and emails you when a paid game is free to keep.</p>
        <a href="/#subscribe" class="mt-2 inline-block">Sign up for free &rarr;</a>
      </div>

      <h2>More games GOG gave away</h2>
      <div class="others">${others.map((p) => card(p, info)).join("")}
      </div>
      <p class="mt-4"><a href="/free-games">See every free GOG game</a></p>

      <footer class="mt-8 text-sm text-gog-muted">
        Dates from our own checks of GOG and, before December 10, 2026, IsThereAnyDeal's giveaway archive. Images and descriptions from GOG.
        Not affiliated with GOG or CD PROJEKT. <a href="/privacy-policy">Privacy Policy</a>
      </footer>
    </main>
    <script src="/times.js" defer></script>
    <script>
      // The page is rebuilt when the site is, not the moment an offer ends, so swap a "yes" for
      // the "not right now" answer once its end has passed.
      var yes = document.querySelector("[data-until]");
      var after = document.querySelector("[data-after]");
      if (yes && after && new Date(yes.dataset.until) <= new Date()) {
        yes.hidden = true;
        after.hidden = false;
      }
    </script>
  </body>
</html>
`;
}

// ---- The home page ------------------------------------------------------------------------

const listOf = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] || "");
const DEFAULT_DESCRIPTION = "See which GOG games are free right now, and get an email when a paid GOG game is free to keep. Giveaways usually last only a few days.";

// The home page's description names what's free now, so search results show it, and structured
// data tells search engines each game is free (a $0 offer) until when. structuredData is "" when
// nothing is free.
function homeHead(live) {
  const { ends } = site();
  if (!live.length) return { description: DEFAULT_DESCRIPTION, structuredData: "" };
  const until = live.find((g) => g.endsAt)?.endsAt;
  const description = `Free to keep on GOG right now: ${listOf(live.map((g) => clean(g.title)))}${until ? `, until ${ends(until).split(",")[0]}` : ""}. Get an email when a paid GOG game is free to keep.`;
  const data = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Free to keep on GOG right now",
    numberOfItems: live.length,
    itemListElement: live.map((g, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "VideoGame",
        name: clean(g.title),
        url: g.url,
        ...(g.image && { image: picture(g.image) }),
        gamePlatform: "PC",
        offers: {
          "@type": "Offer",
          price: "0.00",
          priceCurrency: "USD",
          url: g.url,
          availability: "https://schema.org/InStock",
          validFrom: `${g.firstSeen}T00:00:00Z`,
          ...(g.endsAt && { validThrough: new Date(g.endsAt).toISOString() }),
        },
      },
    })),
  };
  return { description, structuredData: JSON.stringify(data).replace(/</g, "\\u003c") };
}

// On the home page: the games given away most often, then the most valuable, linking to their
// pages so search engines reach them from there. The same panel as "Latest free games" (site.js),
// so no new CSS classes.
const TOP = 8;
function repeatLinks(games, info = readInfo()) {
  const { esc } = site();
  const price = (p) => dollars(info[p.key]?.price) || Math.max(...p.giveaways.map((g) => dollars(g.price)));
  const top = [...gamePages(games, info).values()]
    .sort((a, b) => b.giveaways.length - a.giveaways.length || price(b) - price(a))
    .slice(0, TOP);
  if (!top.length) return "";
  return `
          <div class="mt-6 w-full md:max-w-md">
            <h3 class="font-bold text-gog-ink">Past GOG giveaways</h3>
            <p class="text-sm text-gog-muted">Given away more than once, or worth the most.</p>
            <ul class="mt-3 divide-y divide-white/5 overflow-hidden rounded-xl border border-gog-panel bg-[#251e31]">${top
              .map((p) => `
              <li><a href="${p.path}" class="group flex items-center gap-4 px-3 py-2.5 transition-colors hover:bg-[#2d263b]">
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-semibold text-gog-ink transition-colors group-hover:text-gog-link">${esc(clean(p.title))}</span>
                  <span class="block truncate text-sm text-gog-muted">${p.giveaways.length > 1 ? `Free ${times(p.giveaways.length)}` : `Free once${price(p) ? `, normally $${price(p).toFixed(2)}` : ""}`}</span>
                </span>
              </a></li>`)
              .join("")}
            </ul>
          </div>`;
}

module.exports = { gamePages, gameKey, updateInfo, readInfo, render, slugify, clean, homeHead, repeatLinks, INFO_FILE };
