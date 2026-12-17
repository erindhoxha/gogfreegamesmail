// Builds the parts of the website that come from data/history.json:
//   docs/free-games.html             the latest free GOG games, with links to each year and search
//   docs/free-gog-games-<year>.html   one page per year, by month. Giveaways from before our own checks
//                                    began are in data/past.json (see import-past.js)
//   docs/games-index.json            names, dates and links of every game, loaded when someone searches
//   docs/index.html        the "Free on GOG right now" section (also on docs/welcome.html), between the
//                          <!-- free-now:start --> and <!-- free-now:end --> markers
// Runs after every check (check-free-games.js), and only writes a file when its content
// changed, so the workflow commits only when something on the site is different.
// Uses the site's Tailwind classes (gog-*), so run `npm run site:css` after changing them.
// Usage: node server/site.js
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { readHistory, dayOf } = require("./history");
const { buildWelcomeHtml, buildWelcomeText } = require("./email");

const DOCS = path.join(__dirname, "..", "docs");
const SITE = "https://gogfreegamesmail.com";
const PAST_FILE = path.join(__dirname, "..", "data", "past.json");
const DAY_MS = 24 * 60 * 60 * 1000;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = MONTHS.map((m) => m.slice(0, 3));

// The stylesheet's address changes when it does, so browsers don't show new pages with an old copy.
const cssVersion = () => crypto.createHash("md5").update(fs.readFileSync(path.join(DOCS, "styles", "output.css"))).digest("hex").slice(0, 8);

const yearPath = (year) => `/free-gog-games-${year}`;
const LATEST_MONTHS = 3; // months shown on /free-games
const MIN_INDEXED = 3; // a year with fewer games has a page, but search engines are told to skip it

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const LABEL = { keep: "Free to keep" };

// "Dec 9" from "2026-12-09"
const short = (day) => `${SHORT[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

// "Dec 9, 2026" or "Dec 4 – Dec 7, 2026"
function seen(g) {
  const from = g.firstSeen.slice(0, 4);
  const year = g.lastSeen.slice(0, 4);
  if (g.firstSeen === g.lastSeen) return `${short(g.firstSeen)}, ${year}`;
  return `${short(g.firstSeen)}${from === year ? "" : `, ${from}`} – ${short(g.lastSeen)}, ${year}`;
}

// "Dec 10, 6 PM UTC"
function ends(ms) {
  const d = new Date(ms);
  const h = d.getUTCHours();
  return `${SHORT[d.getUTCMonth()]} ${d.getUTCDate()}, ${h % 12 || 12} ${h < 12 ? "AM" : "PM"} UTC`;
}

// Free now: seen by today's or yesterday's check (the checker runs every 30 minutes, so a game
// that stopped being free stops being seen), and its end time, if known, hasn't passed.
const isLive = (g, now) => g.lastSeen >= dayOf(now - DAY_MS) && (!g.endsAt || g.endsAt > now);

// GOG's full-size pictures are about 2 MB. Its server also has a 256px version, about 10 KB.
const small = (url) => url.replace(/(\/[0-9a-f]{64})(?:_product_card_v2_mobile_slider_639)?\.(?:png|jpe?g|webp)$/, "$1_product_tile_256.webp");

const thumb = (g, size) => {
  const letter = esc((g.title.match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase());
  const img = g.image ? `<img src="${esc(small(g.image))}" alt="" loading="lazy" class="absolute inset-0 h-full w-full object-cover" onerror="this.remove()" />` : "";
  return `<span class="relative flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-md bg-gog-panel font-bold text-gog-muted" aria-hidden="true">${letter}${img}</span>`;
};

// ---- Home page section -----------------------------------------------------------------

const BUTTON =
  "mt-4 inline-flex items-center gap-2 rounded-md border border-gog-panel bg-gog-header/60 px-4 py-2 font-semibold text-gog-ink hover:border-gog-link hover:bg-gog-panel/60";

function homeRow(g) {
  const detail = g.endsAt ? `Until ${esc(ends(g.endsAt))}` : "For a limited time";
  return `
          <a href="${esc(g.url)}" target="_blank" rel="noopener" class="group mt-4 flex w-full md:max-w-md items-center gap-4 rounded-lg border border-gog-panel bg-gog-header/60 p-3 hover:border-gog-link">
            ${thumb(g, "h-[52px] w-[112px]")}
            <span class="min-w-0 flex-1">
              <span class="block truncate font-bold text-gog-ink">${esc(g.title)}</span>
              <span class="block text-sm text-gog-muted">${LABEL[g.kind] || "Free"} · ${detail}</span>
              ${g.kind === "keep" && g.price ? `<span class="block text-sm"><span class="text-gog-muted line-through">${esc(g.price)}</span>&nbsp; <strong class="text-gog-ink">Free</strong></span>` : ""}
            </span>
            <span class="hidden shrink-0 pr-2 text-sm font-semibold text-gog-link group-hover:underline sm:inline">Claim &rarr;</span>
          </a>`;
}

const LIST_BUTTON = `
          <a href="/free-games" class="${BUTTON}">Every free game we've found <span aria-hidden="true">&rarr;</span></a>`;

// A panel linking to each year's page, with how many games it has, so visitors and search engines
// can reach them from the home page. Latest 12 only, to fill three rows; /free-games links to the rest.
function yearGrid(games) {
  const count = (year) => games.filter((g) => yearOf(g) === year).length;
  const years = yearsOf(games).filter((year) => count(year) >= MIN_INDEXED).slice(0, 12);
  return `
          <nav aria-labelledby="by-year" class="mt-6 w-full md:max-w-md">
            <h3 id="by-year" class="font-bold text-gog-ink">Past free games by year</h3>
            <div class="mt-3 grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-gog-panel bg-gog-panel text-center">${years
              .map((year) => `
              <a href="${yearPath(year)}" class="bg-gog-header py-2 hover:bg-gog-bg"><span class="block font-bold text-gog-ink">${year}</span> <span class="block text-xs text-gog-muted">${count(year)} games</span></a>`)
              .join("")}
            </div>
            <a href="/free-games" class="mt-3 inline-block text-sm text-gog-link underline">See the latest and search them all</a>
          </nav>`;
}

// games: every game, for the links by year (home page only; the welcome page has a button instead).
function renderHome(history, now, games) {
  const live = history
    .filter((g) => isLive(g, now))
    .sort((a, b) => b.firstSeen.localeCompare(a.firstSeen));
  const body = live.length
    ? live.map(homeRow).join("")
    : `
          <p class="mt-4 w-full md:max-w-md">Nothing is free on GOG right now. Giveaways come at random and usually last only a few days, which is what the email is for.</p>`;
  return `<!-- free-now:start (generated by server/site.js, don't edit by hand) -->
        <div>
          <h2 class="text-xl font-bold text-gog-ink">GOG free games right now</h2>
          <p class="mt-1 text-sm text-gog-muted">Checked every 30 minutes.</p>${body}${games ? yearGrid(games) : LIST_BUTTON}
        </div>
        <!-- free-now:end -->`;
}

// ---- List page --------------------------------------------------------------------------

function listRow(g, now) {
  const live = isLive(g, now);
  return `
            <li data-name="${esc(g.title.toLowerCase())}">
              <a class="flex items-center gap-4 rounded-lg p-2 hover:bg-gog-panel/50" href="${esc(g.url)}" target="_blank" rel="noopener">
                ${thumb(g, "h-[45px] w-[96px]")}
                <span class="min-w-0 flex-1">
                  <span class="block font-semibold text-gog-ink">${esc(g.title)}${live ? ` <span class="ml-1 whitespace-nowrap rounded border border-gog-link px-1.5 text-xs font-semibold text-gog-link">Free now</span>` : ""}</span>
                  <span class="block text-sm text-gog-muted">${LABEL[g.kind] || "Free"} · ${esc(seen(g))}${g.kind === "keep" && g.price ? ` · normally ${esc(g.price)}` : ""}</span>
                </span>
                <span class="text-gog-muted" aria-hidden="true">&rarr;</span>
              </a>
            </li>`;
}

// Structured data for the list page: a collection page within the site, and a breadcrumb trail
// (Home > Free games) that Google can show in search results. "<" is escaped so a game name can't
// close the script tag.
function structuredData(url, name, description, year) {
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": url,
        url,
        name,
        description,
        inLanguage: "en",
        isPartOf: { "@id": `${SITE}/#website` },
        breadcrumb: { "@id": `${url}#breadcrumb` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
          { "@type": "ListItem", position: 2, name: "Free games", item: `${SITE}/free-games` },
          ...(year ? [{ "@type": "ListItem", position: 3, name: year, item: url }] : []),
        ],
      },
    ],
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

// Every game, newest first: our own finds and the older archive.
const allGames = (history, past) =>
  [...history, ...past].sort((a, b) => b.firstSeen.localeCompare(a.firstSeen) || a.title.localeCompare(b.title));

const yearOf = (g) => g.firstSeen.slice(0, 4);
const monthOf = (g) => g.firstSeen.slice(0, 7);
const yearsOf = (games) => [...new Set(games.map(yearOf))];

// One year's page, or without a year the main page with the latest months.
function renderList(games, now, year) {
  const years = yearsOf(games);
  const latest = [...new Set(games.map(monthOf))].slice(0, LATEST_MONTHS);
  const shown = games.filter((g) => (year ? yearOf(g) === year : latest.includes(monthOf(g))));
  const months = new Map();
  for (const g of shown) {
    if (!months.has(monthOf(g))) months.set(monthOf(g), []);
    months.get(monthOf(g)).push(g);
  }
  // Free now first within each month; the rest keep their order (newest first).
  for (const list of months.values()) list.sort((a, b) => isLive(b, now) - isLive(a, now));
  const firstYear = years[years.length - 1] || "";
  const updated = new Date(now).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

  const sections = [...months.entries()]
    .map(
      ([key, list]) => `
        <details class="month border-b border-gog-panel" open>
          <summary class="-mx-2 my-1 flex cursor-pointer list-none items-baseline justify-between gap-3 rounded-lg p-3 text-lg font-bold text-gog-ink hover:bg-gog-panel/50">
            <span>${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}</span>
            <span class="text-sm font-normal text-gog-muted">${list.length} ${list.length === 1 ? "game" : "games"}</span>
          </summary>
          <ul class="mb-3">${list.map((g) => listRow(g, now)).join("")}
          </ul>
        </details>`,
    )
    .join("");

  // The same buttons as the Epic site.
  const yearButton = (href, label, current) =>
    `<a href="${href}"${current ? ' aria-current="page"' : ""} class="rounded-md border px-2.5 py-1 text-sm ${current ? "border-gog-link font-semibold text-gog-ink" : "border-gog-panel bg-gog-header/60 hover:border-gog-link hover:text-gog-ink"}">${label}</a>`;
  const yearLinks = [
    yearButton("/free-games", "Latest", !year),
    ...years.map((y) => yearButton(yearPath(y), y, y === year)),
  ].join("\n        ");

  const soFar = year === years[0] ? " so far" : "";
  const count = `${shown.length} ${shown.length === 1 ? "game" : "games"}`;
  const url = `${SITE}${year ? yearPath(year) : "/free-games"}`;
  const title = year
    ? `Free GOG Games ${year}: List of Past Giveaways by Month`
    : "Past Free GOG Games: Latest Giveaways and Lists by Year";
  const description = year
    ? `${count} we know of that ${shown.length === 1 ? "was" : "were"} free on GOG in ${year}${soFar}, month by month, with the dates of each giveaway.`
    : `The latest paid GOG games that were free, with dates, and a list for every year since ${firstYear}: ${games.length} games in all. Updated when a new one appears.`;
  const h1 = year ? `Free GOG games in ${year}` : "Past and current free GOG games";

  return `<!DOCTYPE html>
<!-- Generated by server/site.js from data/history.json and data/past.json. Edit those, not this file. -->
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${url}" />
    <meta name="robots" content="${year && shown.length < MIN_INDEXED ? "noindex" : "index"}, follow" />
    <meta name="theme-color" content="#17121f" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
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
    <meta property="og:image" content="${SITE}/img/og-image.jpg?v=2" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="GOG Free Games Mail: email alerts for free GOG games" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${SITE}/img/og-image.jpg?v=2" />
    <meta name="twitter:image:alt" content="GOG Free Games Mail: email alerts for free GOG games" />
    <style>
      summary::-webkit-details-marker { display: none; }
      summary::before { content: "+"; width: 16px; color: #9a8fab; font-weight: 400; }
      details[open] > summary::before { content: "\\2212"; }
      summary > span:first-child { flex: 1; }
    </style>
    ${structuredData(url, title, description, year)}
  </head>
  <body class="bg-gog-bg text-gog-text overflow-x-hidden">
    <nav class="border-b border-gog-panel/60 bg-gog-header/40 text-[15px] font-semibold max-[360px]:text-sm" aria-label="Main">
      <div class="mx-auto flex h-16 max-w-screen-sm items-center justify-between gap-3 px-4 max-[360px]:gap-2 max-[360px]:px-3">
        <a href="/" class="flex items-center gap-2 whitespace-nowrap rounded-md font-bold text-gog-ink outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link"><img src="/favicon.svg" alt="" width="24" height="24" class="h-6 w-6 flex-none" /><span class="max-[560px]:sr-only">GOG Free Games Mail</span></a>
        <div class="flex items-center gap-1 max-[360px]:gap-0">
          <a href="/free-games"${year ? "" : ' aria-current="page"'} class="rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 bg-gog-panel text-gog-ink">Free games</a>
          <a href="/advertise" class="rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 hover:bg-gog-panel hover:text-gog-ink">Advertise</a>
          <a href="/#subscribe" class="rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 ml-1 bg-gog-buy text-white hover:bg-[#8a4fd4]">Subscribe</a>
        </div>
      </div>
    </nav>
    <main id="main" class="mx-auto w-full max-w-screen-sm px-4 pb-16 pt-8">
      <h1 class="text-3xl font-bold text-gog-ink">${h1}</h1>
      <p class="mt-3">
        Paid GOG games that were free to keep, through a giveaway or a 100% discount.
        ${year ? `${count} in ${year}${soFar}, month by month.` : `These are the latest. Pick a year for older ones: ${games.length} games in all, back to ${firstYear}.`}
      </p>
      <p class="mt-2 text-sm text-gog-muted">Updated ${updated}</p>
      <nav class="mt-4 flex flex-wrap gap-1.5" aria-label="Free games by year">
        ${yearLinks}
      </nav>

      <div class="sticky top-0 z-10 -mx-4 mb-2 mt-7 border-b border-gog-panel bg-gog-bg px-4 py-3"${games.length ? "" : " hidden"}>
        <input id="q" type="search" placeholder="Search all ${games.length} games" aria-label="Search games from every year"
          class="h-10 w-full rounded-lg border border-gog-panel bg-gog-header/60 px-3 text-gog-ink placeholder:text-gog-muted focus:border-gog-link focus:outline-none" />
      </div>
      <p id="empty" class="text-gog-muted" role="status" hidden></p>
      <ul id="results" hidden></ul>
      <div id="list">${sections}
      </div>

      <div class="mt-10 rounded-lg border border-gog-panel p-5">
        <p class="font-bold text-gog-ink">Want the next one in your inbox?</p>
        <p class="mt-1">GOG giveaways usually last only a few days. GOG Free Games Mail emails you when one appears.</p>
        <a href="/" class="mt-2 inline-block text-gog-link underline">Sign up for free &rarr;</a>
      </div>
      <p class="mt-8 text-sm text-gog-muted">Not affiliated with GOG or CD PROJEKT. Images from GOG.</p>
    </main>
    <script>
      // Search covers every year. The list of names is fetched once, on the first search.
      var q = document.getElementById("q");
      var empty = document.getElementById("empty");
      var results = document.getElementById("results");
      var list = document.getElementById("list");
      var index;
      function load() {
        if (!index) index = fetch("/games-index.json").then(function (r) {
          if (!r.ok) throw new Error(r.status);
          return r.json();
        }).catch(function (e) { index = null; throw e; });
        return index;
      }
      function row(g) {
        var li = document.createElement("li");
        var a = document.createElement("a");
        a.href = g.url;
        a.target = "_blank";
        a.rel = "noopener";
        a.className = "block rounded-lg p-2 hover:bg-gog-panel/50";
        [[g.title, "block font-semibold text-gog-ink"], [g.info, "block text-sm text-gog-muted"]].forEach(function (x) {
          var span = document.createElement("span");
          span.className = x[1];
          span.textContent = x[0];
          a.appendChild(span);
        });
        li.appendChild(a);
        return li;
      }
      function say(text) {
        empty.textContent = text;
        empty.hidden = !text;
      }
      function search() {
        var term = q.value.trim().toLowerCase();
        list.hidden = !!term;
        results.hidden = !term;
        if (!term) return say("");
        load().then(function (games) {
          if (q.value.trim().toLowerCase() !== term) return;
          var found = games.filter(function (g) { return g.title.toLowerCase().indexOf(term) !== -1; });
          results.textContent = "";
          found.forEach(function (g) { results.appendChild(row(g)); });
          say(found.length ? "" : "No games match that search.");
        }).catch(function () {
          results.textContent = "";
          say("Search isn't working right now. Please try again.");
        });
      }
      q.addEventListener("focus", function () { load().catch(function () {}); });
      q.addEventListener("input", search);
    </script>
  </body>
</html>
`;
}

// Writes the file only if it changed. The list page shows "Updated <date>", which would
// change every day on its own, so that line is ignored when comparing.
function writeIfChanged(file, content) {
  const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const strip = (s) => s.replace(/Updated [A-Z][a-z]+ \d+, \d{4}/, "");
  if (strip(old) === strip(content)) return false;
  fs.writeFileSync(file, content);
  return true;
}

// What's free right now, from the list the checker keeps.
const liveGames = (now = Date.now()) =>
  readHistory()
    .filter((g) => isLive(g, now))
    .map((g) => ({ ...g, note: g.endsAt ? `Free to keep until ${ends(g.endsAt)}` : "Free to keep for a limited time" }));

// The welcome email, ready to send except for the unsubscribe link. The signup service
// (worker/index.js in the freegamesmail repo) fetches it from the site for each new subscriber.
// It isn't used after validUntil, when the first of its games stops being free.
function welcomeEmail(now) {
  const games = liveGames(now);
  const ends = games.map((g) => g.endsAt).filter(Boolean);
  const email = { validUntil: ends.length ? Math.min(...ends) : null, html: buildWelcomeHtml(games), text: buildWelcomeText(games) };
  return `${JSON.stringify(email)}\n`;
}

function buildSite(now = Date.now()) {
  const history = readHistory();
  const past = fs.existsSync(PAST_FILE) ? JSON.parse(fs.readFileSync(PAST_FILE, "utf8")) : [];
  const games = allGames(history, past);
  const listChanged = writeIfChanged(path.join(DOCS, "free-games.html"), renderList(games, now));
  const pages = { "/free-games": listChanged };
  for (const year of yearsOf(games)) {
    const changed = writeIfChanged(path.join(DOCS, `${yearPath(year)}.html`), renderList(games, now, year));
    if (games.filter((g) => yearOf(g) === year).length >= MIN_INDEXED) pages[yearPath(year)] = changed;
  }
  const index = games.map((g) => ({ title: g.title, url: g.url, info: `${LABEL[g.kind] || "Free"} · ${seen(g)}` }));
  writeIfChanged(path.join(DOCS, "games-index.json"), `${JSON.stringify(index)}\n`);

  const indexFile = path.join(DOCS, "index.html");
  const home = fs.readFileSync(indexFile, "utf8");
  if (!home.includes("<!-- free-now:start")) throw new Error("free-now markers missing from docs/index.html");
  const homeChanged = writeIfChanged(indexFile, home.replace(/<!-- free-now:start[\s\S]*?<!-- free-now:end -->/, renderHome(history, now, games)));

  // The welcome page (shown after signing up) has the same section.
  const welcomeFile = path.join(DOCS, "welcome.html");
  if (fs.existsSync(welcomeFile)) {
    const welcome = fs.readFileSync(welcomeFile, "utf8");
    writeIfChanged(welcomeFile, welcome.replace(/<!-- free-now:start[\s\S]*?<!-- free-now:end -->/, renderHome(history, now)));
  }

  writeIfChanged(path.join(DOCS, "welcome-email.json"), welcomeEmail(now));

  updateSitemap({ ...pages, "/": homeChanged }, now);
  return { listChanged, homeChanged };
}

// Tells search engines when the generated pages last changed. Only the pages that just
// changed get today's date, so a quiet day leaves the sitemap (and the repo) alone.
function updateSitemap(changed, now) {
  const file = path.join(DOCS, "sitemap.xml");
  const day = dayOf(now);
  let xml = fs.readFileSync(file, "utf8");
  for (const [page, didChange] of Object.entries(changed)) {
    const loc = `${SITE}${page}`;
    const entry = new RegExp(`(<loc>${loc.replace(/\./g, "\\.")}</loc><lastmod>)[^<]*(</lastmod>)`);
    if (!entry.test(xml)) {
      xml = xml.replace("</urlset>", `  <url><loc>${loc}</loc><lastmod>${day}</lastmod></url>\n</urlset>`);
      continue;
    }
    if (!didChange) continue;
    xml = xml.replace(entry, `$1${day}$2`);
  }
  fs.writeFileSync(file, xml);
}

module.exports = { buildSite, liveGames };

if (require.main === module) {
  const { listChanged, homeChanged } = buildSite();
  console.log(`free-games.html ${listChanged ? "updated" : "unchanged"}, index.html ${homeChanged ? "updated" : "unchanged"}`);
}
