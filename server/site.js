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
const gamePages = require("./game-pages");
const i18n = require("./i18n");
const pageI18n = require("./page-i18n");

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

// The same, as HTML: docs/times.js changes it to the visitor's own time zone.
const localTime = (ms) => `<time datetime="${new Date(ms).toISOString()}" data-local>${ends(ms)}</time>`;

// Free now: seen by today's or yesterday's check (the checker runs every 30 minutes, so a game
// that stopped being free stops being seen), and its end time, if known, hasn't passed.
const isLive = (g, now) => g.lastSeen >= dayOf(now - DAY_MS) && (!g.endsAt || g.endsAt > now);

// GOG's full-size pictures are about 2 MB. Its server also has a 256px version, about 10 KB.
const small = (url) => url.replace(/(\/[0-9a-f]{64})(?:_product_card_v2_mobile_slider_639)?\.(?:png|jpe?g|webp)$/, "$1_product_tile_256.webp");

const thumb = (g, size) => {
  const letter = esc((g.title.match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase());
  const img = g.image ? `<img src="${esc(small(g.image))}" alt="${esc(g.title)}" aria-hidden="true" loading="lazy" class="absolute inset-0 h-full w-full object-cover" onerror="this.remove()" />` : "";
  return `<span class="relative flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-md bg-gog-panel font-bold text-gog-muted" aria-hidden="true">${letter}${img}</span>`;
};

// Words for the pages in other languages (i18n.js); English is the same words as before.
const T = (lang) => i18n.LANGS[lang];
const localTimeIn = (ms, lang) => (lang === "en" ? localTime(ms) : `<time datetime="${new Date(ms).toISOString()}" data-local>${i18n.endsIn(lang, ms)}</time>`);
const dayIn = (ms, lang) => (lang === "en" ? ends(ms).split(",")[0] : i18n.dayIn(lang, ms));
const seenLang = (g, lang) => (lang === "en" ? seen(g) : i18n.seenIn(lang, g));
const arrowFor = (lang) => (T(lang).dir === "rtl" ? "&larr;" : "&rarr;");

// ---- Home page section -----------------------------------------------------------------

const BUTTON =
  "mt-4 inline-flex items-center gap-2 rounded-md border border-gog-panel bg-gog-header/60 px-4 py-2 font-semibold text-gog-ink hover:border-gog-link hover:bg-gog-panel/60";

// In the corner of the game's card. What it sends; docs/share.js opens the share menu.
function shareButton(g, lang = "en") {
  const text = T(lang).share(g.title, true, g.endsAt ? dayIn(g.endsAt, lang) : "");
  return `<button type="button" data-share="${esc(text)}" data-url="${SITE}${T(lang).prefix}/?utm_source=share" aria-label="Share ${esc(g.title)}" hidden class="text-gog-ink"></button>`;
}

function homeRow(g, lang = "en") {
  const t = T(lang);
  const detail = g.endsAt ? t.untilLong(localTimeIn(g.endsAt, lang)) : esc(t.limited);
  return `
          <div class="relative mt-4 w-full md:max-w-md">
          <a href="${esc(g.url)}" target="_blank" rel="noopener" class="group flex w-full items-center gap-4 rounded-lg border border-gog-panel bg-gog-header/60 p-3 hover:border-gog-link">
            ${thumb(g, "h-[52px] w-[112px]")}
            <span class="min-w-0 flex-1">
              <span class="block truncate font-bold text-gog-ink" style="padding-right: 28px">${esc(g.title)}</span>
              <span class="block text-sm text-gog-muted">${detail}</span>
              <span class="flex text-sm"><span>${g.kind === "keep" && g.price ? `<span class="text-gog-muted line-through">${esc(i18n.priceIn(lang, g.price))}</span>&nbsp; ` : ""}<strong class="text-gog-ink">${esc(t.label[g.kind] || t.free)}</strong></span><span class="hidden shrink-0 font-semibold text-gog-link group-hover:underline sm:inline" style="margin-left: auto">${esc(t.claim)} ${arrowFor(lang)}</span></span>
            </span>
          </a>
          ${shareButton(g, lang)}
          </div>`;
}

const LIST_BUTTON = `
          <a href="/free-games" class="${BUTTON}">Every free game we've found <span aria-hidden="true">&rarr;</span></a>`;

// A panel linking to each year's page, with how many games it has, so visitors and search engines
// can reach them from the home page. Latest 12 only, to fill three rows; /free-games links to the rest.
function yearGrid(games, lang = "en") {
  const t = T(lang);
  const count = (year) => games.filter((g) => yearOf(g) === year).length;
  const years = yearsOf(games).filter((year) => count(year) >= MIN_INDEXED).slice(0, 12);
  return `
          <nav aria-labelledby="by-year" class="mt-6 w-full md:max-w-md">
            <h3 id="by-year" class="font-bold text-gog-ink">${esc(t.yearsTitle)}</h3>
            <div class="mt-3 grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-gog-panel bg-gog-panel text-center">${years
              .map((year) => `
              <a href="${t.prefix}${yearPath(year)}" class="bg-gog-header py-2 hover:bg-gog-bg"><span class="block font-bold text-gog-ink">${year}</span> <span class="block text-xs text-gog-muted">${esc(t.games(count(year)))}</span></a>`)
              .join("")}
            </div>
            <a href="${t.prefix}/free-games" class="mt-3 inline-block text-sm text-gog-link underline">${esc(t.seeLatest)}</a>
          </nav>`;
}

// Where a free game would be, when there's none.
const emptyCard = (lang = "en") => `
          <div class="mt-4 w-full rounded-lg border border-dashed border-gog-muted/30 px-5 py-6 text-center md:max-w-md">
            <svg width="26" height="26" class="mx-auto text-gog-link" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="M3.5 8.5h17v4h-17zM5 12.5h14v8H5zM12 8.5v12M12 8.5C9 8.5 7 7.3 7 5.6 7 4.500 7.900 3.500 9 3.500c1.800 0 3 2.200 3 5 0-2.800 1.200-5 3-5 1.100 0 2 1 2 2.100 0 1.700-2 2.900-5 2.900z" /></svg>
            <p class="mt-2 font-bold text-gog-ink">${esc(T(lang).nothing)}</p>
            <p class="mx-auto mt-0.5 max-w-[360px] text-sm text-gog-muted">${esc(T(lang).nothingText)}</p>
          </div>`;

// The latest games that are over, so the home page shows something even when nothing is free. This
// month's, topped up with earlier ones to at least 4.
function latestGames(games, now, lang = "en") {
  const t = T(lang);
  // "Dec 4 – 7" without the year, in English; the other languages keep theirs.
  const when = (g) => (lang === "en" ? seen(g).replace(/, \d{4}$/, "").replace(/^(\w+) (\d+) – \1 /, "$1 $2 – ") : seenLang(g, lang));
  const over = games.filter((g) => g.kind !== "demo" && !isLive(g, now));
  const month = over.filter((g) => monthOf(g) === dayOf(now).slice(0, 7));
  const picked = (month.length >= 4 ? month : over).slice(0, month.length >= 4 ? 5 : 4);
  if (!picked.length) return "";
  return `
          <div class="mt-6 w-full md:max-w-md">
            <h3 class="font-bold text-gog-ink">${esc(t.latestTitle)}</h3>
            <p class="text-sm text-gog-muted">${esc(t.latestText)}</p>
            <ul class="mt-3 divide-y divide-white/5 overflow-hidden rounded-xl border border-gog-panel bg-[#251e31]">${picked
              .map((g) => `
              <li><a href="${esc(g.url)}" target="_blank" rel="noopener" class="group flex items-center gap-4 px-3 py-2.5 transition-colors hover:bg-[#2d263b]">
                ${thumb(g, "h-[45px] w-[96px]")}
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-semibold text-gog-ink transition-colors group-hover:text-gog-link">${esc(g.title)}</span>
                  <span class="block truncate text-sm text-gog-muted">${esc(when(g))}</span>
                </span>
              </a></li>`)
              .join("")}
            </ul>
          </div>`;
}

const SHARE_SCRIPT = `
          <script src="/share.js" defer></script>`;
const TIMES_SCRIPT = `
          <script src="/times.js" defer></script>`;

// withYears: adds the links by year (home page only; the welcome page has a button instead).
function renderHome(history, now, games, withYears, lang = "en") {
  const t = T(lang);
  const live = history
    .filter((g) => isLive(g, now))
    .sort((a, b) => b.firstSeen.localeCompare(a.firstSeen));
  const body = live.length
    ? live.map((g) => homeRow(g, lang)).join("")
    : emptyCard(lang);
  return `<!-- free-now:start (generated by server/site.js, don't edit by hand) -->
        <div>
          <h2 class="text-xl font-bold text-gog-ink">${esc(t.nowTitle)}</h2>
          <p class="mt-1 text-sm text-gog-muted">${esc(t.checked)}</p>${body}${live.length ? SHARE_SCRIPT + TIMES_SCRIPT : ""}${latestGames(games, now, lang)}${withYears ? `${yearGrid(games, lang)}${gamePages.repeatLinks(games, undefined, lang)}` : LIST_BUTTON}
        </div>
        <!-- free-now:end -->`;
}

// ---- List page --------------------------------------------------------------------------

// A past giveaway of a game with its own page links there; one that's free now links to GOG.
function listRow(g, now, pages, lang = "en") {
  const t = T(lang);
  const live = isLive(g, now);
  const page = !live && pages?.get(gamePages.gameKey(g));
  const link = page ? `href="${t.prefix}${page.path}"` : `href="${esc(g.url)}" target="_blank" rel="noopener"`;
  return `
            <li data-name="${esc(g.title.toLowerCase())}">
              <a class="flex items-center gap-4 px-4 py-2.5" ${link}>
                ${thumb(g, "h-[45px] w-[96px]")}
                <span class="min-w-0 flex-1">
                  <span class="name block font-semibold text-gog-ink">${t.dir === "rtl" ? `<bdi>${esc(g.title)}</bdi>` : esc(g.title)}${live ? ` <span class="ml-1 whitespace-nowrap rounded border border-gog-link px-1.5 text-xs font-semibold text-gog-link">${esc(t.freeNow)}</span>` : ""}</span>
                  <span class="block text-sm text-gog-muted">${esc(t.label[g.kind] || t.free)} · ${esc(seenLang(g, lang))}${g.kind === "keep" && g.price ? ` · ${esc(t.normally(i18n.priceIn(lang, g.price)))}` : ""}</span>
                </span>
                <span class="go text-gog-muted" aria-hidden="true">&rarr;</span>
              </a>
            </li>`;
}

// Structured data for the list page: a collection page within the site, and a breadcrumb trail
// (Home > Free games) that Google can show in search results. "<" is escaped so a game name can't
// close the script tag.
function structuredData(url, name, description, year, lang = "en") {
  const t = T(lang);
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": url,
        url,
        name,
        description,
        inLanguage: t.hreflang,
        isPartOf: { "@id": `${SITE}/#website` },
        breadcrumb: { "@id": `${url}#breadcrumb` },
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: t.homeCrumb, item: `${SITE}${t.prefix}/` },
          { "@type": "ListItem", position: 2, name: t.freeGames, item: `${SITE}${t.prefix}/free-games` },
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

const TAB_YEARS = 4; // years with their own tab; the older ones are in a menu

// One year's page, or without a year the main page with the latest months.
function renderList(games, now, year, lang = "en") {
  const t = T(lang);
  const years = yearsOf(games);
  const pages = gamePages.gamePages(games);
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
  const updated = i18n.longDate(lang, now);

  const sections = [...months.entries()]
    .map(
      ([key, list]) => `
        <details class="month mt-4 overflow-hidden rounded-xl border border-gog-panel bg-[#251e31]" open>
          <summary class="flex items-baseline gap-3 bg-[#2d253c] px-4 py-3 text-[15px] font-bold text-gog-ink">
            <span>${lang === "en" ? `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}` : esc(i18n.monthName(lang, key))}</span>
            <span class="count">${esc(t.games(list.length))}</span>
          </summary>
          <ul>${list.map((g) => listRow(g, now, pages, lang)).join("")}
          </ul>
        </details>`,
    )
    .join("");

  // Tabs for the newest years and a menu for the rest, the same as on the Epic site.
  const yearLink = (href, label, current) => `<a href="${t.prefix}${href}"${current ? ' aria-current="page"' : ""}>${label}</a>`;
  const older = years.slice(TAB_YEARS);
  const yearLinks = [
    yearLink("/free-games", esc(t.latest), !year),
    ...years.slice(0, TAB_YEARS).map((y) => yearLink(yearPath(y), y, y === year)),
    older.length
      ? `<details><summary${older.includes(year) ? ' class="current"' : ""}>${older.includes(year) ? year : esc(t.older)}</summary><div>${older.map((y) => yearLink(yearPath(y), y, y === year)).join("")}</div></details>`
      : "",
  ].join("\n        ");

  const soFar = year === years[0] ? " so far" : "";
  const count = t.games(shown.length);
  const path = year ? yearPath(year) : "/free-games";
  const url = `${SITE}${t.prefix}${path}`;
  const title = year ? t.titleYear(year) : t.titleAll;
  const description = year ? t.descYear(year, count, !!soFar) : t.descAll(firstYear, games.length);
  const h1 = year ? t.h1Year(year) : t.h1All;

  return `<!DOCTYPE html>
<!-- Generated by server/site.js from data/history.json and data/past.json. Edit those, not this file. -->
<html lang="${t.hreflang}"${t.dir === "rtl" ? ' dir="rtl"' : ""}>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${url}" />
    ${i18n.alternates(SITE, path)}
    <meta name="robots" content="${year && shown.length < MIN_INDEXED ? "noindex" : "index"}, follow" />
    <meta name="theme-color" content="#17121f" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png" />
    <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png" />
    <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
    <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
    <link rel="manifest" href="/site.webmanifest" />
    <link href="/styles/output.css?v=${cssVersion()}" rel="stylesheet" />
    <link href="/styles/lang-menu.css" rel="stylesheet" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="GOG Free Games Mail" />
    <meta property="og:locale" content="${t.og}" />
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
      /* Years: one row of tabs, with the older ones in a menu. */
      .years { display: flex; margin-top: 24px; border-bottom: 1px solid #3b2f4d; font-size: 15px; font-weight: 600; }
      .years a, .years summary { color: #9a8fab; text-decoration: none; white-space: nowrap; cursor: pointer; transition: color 0.15s, background-color 0.15s; }
      .years > a, .years summary { margin-bottom: -1px; padding: 10px 14px; border-bottom: 2px solid transparent; }
      .years > a:first-child { padding-left: 2px; }
      .years a:hover, .years summary:hover, .years [open] summary { color: #efe9f7; }
      .years > a[aria-current], .years summary.current { border-color: #c39bff; color: #efe9f7; }
      .years details { position: relative; margin-left: auto; }
      .years summary { display: flex; align-items: center; gap: 8px; padding-right: 4px; list-style: none; }
      .years summary::-webkit-details-marker { display: none; }
      .years summary::after { content: ""; width: 6px; height: 6px; border: solid currentColor; border-width: 0 2px 2px 0; transform: translateY(-2px) rotate(45deg); }
      .years details > div { position: absolute; z-index: 20; top: calc(100% + 8px); right: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; width: 232px; padding: 8px; border: 1px solid #3b2f4d; border-radius: 10px; background: #251e31; box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35); }
      .years details a { padding: 8px 0; border-radius: 6px; text-align: center; }
      .years details a:hover, .years details a[aria-current] { background: #382e49; color: #efe9f7; }
      .years a:focus-visible, .years summary:focus-visible { outline: 2px solid #c39bff; outline-offset: -2px; border-radius: 4px; }
      @media (max-width: 480px) { .years > a, .years summary { padding-left: 9px; padding-right: 9px; } .years > a:first-child { padding-left: 2px; } .years summary { padding-right: 4px; } }
      @media (max-width: 360px) { .years { font-size: 14px; } .years > a, .years summary { padding-left: 5px; padding-right: 5px; } }
      /* How many games: a pill. */
      .count { flex: none; align-self: center; min-width: 24px; padding: 2px 9px; border-radius: 99px; background: rgba(195, 155, 255, 0.13); color: #cfc5dd; font-size: 12px; font-weight: 600; line-height: 18px; text-align: center; }
      /* Each month is one panel. Its arrow turns and its games slide open (browsers without
         ::details-content just open it). */
      .month { interpolate-size: allow-keywords; }
      .month summary { list-style: none; cursor: pointer; transition: background-color 0.15s; }
      .month summary::-webkit-details-marker { display: none; }
      .month summary:hover { background: #382e49; }
      .month summary > span:first-child { flex: 1; }
      .month summary::after { content: ""; flex: none; align-self: center; width: 8px; height: 8px; margin: 0 4px 0 6px; border: solid #9a8fab; border-width: 0 2px 2px 0; transform: translateY(-2px) rotate(45deg); transition: transform 0.2s, border-color 0.15s; }
      .month[open] summary::after { transform: translateY(2px) rotate(-135deg); }
      .month summary:hover::after { border-color: #c39bff; }
      .month::details-content { block-size: 0; overflow: clip; transition: block-size 0.25s ease, content-visibility 0.25s allow-discrete; }
      .month[open]::details-content { block-size: auto; }
      .month li + li { border-top: 1px solid rgba(255, 255, 255, 0.06); }
      .month summary:focus-visible, .month a:focus-visible { outline: 2px solid #c39bff; outline-offset: -2px; }
      .month a, .month .name, .month .go { transition: background-color 0.15s, color 0.15s, transform 0.15s; }
      .month a:hover { background: #2d263b; }
      .month a:hover .name, .month a:hover .go { color: #c39bff; }
      .month a:hover .go { transform: translateX(3px); }
      @media (prefers-reduced-motion: reduce) { .month *, .month::details-content, .month summary::after { transition: none; } }
      /* Arabic is written right to left: mirror what points or sits on one side. */
      [dir="rtl"] .go { transform: scaleX(-1); }
      [dir="rtl"] .month a:hover .go { transform: scaleX(-1) translateX(3px); }
      [dir="rtl"] .years > a:first-child { padding-left: 14px; padding-right: 2px; }
      [dir="rtl"] .years details { margin-left: 0; margin-right: auto; }
      [dir="rtl"] .years details > div { right: auto; left: 0; }
      [dir="rtl"] .month summary::after { margin: 0 6px 0 4px; }
    </style>
    ${structuredData(url, title, description, year, lang)}
  </head>
  <body class="bg-gog-bg text-gog-text overflow-x-hidden">
    <nav class="border-b border-gog-panel/60 bg-gog-header/40 text-[15px] font-semibold max-[360px]:text-sm" aria-label="Main">
      <div class="mx-auto flex h-16 max-w-screen-sm items-center justify-between gap-3 px-4 max-[360px]:gap-2 max-[360px]:px-3">
        <a href="${t.prefix}/" class="flex items-center gap-2 whitespace-nowrap rounded-md font-bold text-gog-ink outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link"><svg viewBox="0 0 512 512" width="24" height="24" class="h-6 w-6 flex-none" aria-hidden="true" focusable="false"><rect width="512" height="512" fill="#1F1929"/><path fill="none" stroke="#F1F4F8" stroke-width="64" d="M370 144H234a56 56 0 0 0-56 56v112a56 56 0 0 0 56 56h48a56 56 0 0 0 56-56v-56h-80"/></svg><span class="max-[560px]:sr-only">GOG Free Games Mail</span></a>
        <div class="flex items-center gap-1 max-[360px]:gap-0">
          <a href="${t.prefix}/free-games"${year ? "" : ' aria-current="page"'} class="rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 bg-gog-panel text-gog-ink">${esc(t.navAll)}</a>
          <a href="${t.prefix}/advertise" class="site-nav-advertise rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 hover:bg-gog-panel hover:text-gog-ink">${esc(t.navAdvertise)}</a>
          <a href="${t.prefix}/#subscribe" class="rounded-md px-2.5 py-1.5 whitespace-nowrap outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gog-link max-[560px]:px-2 max-[360px]:px-1.5 ml-1 bg-gog-buy text-white hover:bg-[#8a4fd4]">${esc(t.navSubscribe)}</a>
          ${i18n.switcher(path, lang)}
        </div>
      </div>
    </nav>
    <main id="main" class="mx-auto w-full max-w-screen-sm px-4 pb-16 pt-8">
      <h1 class="text-3xl font-bold text-gog-ink">${h1}</h1>
      <p class="mt-3">
        ${esc(t.intro)}
        ${esc(year ? t.introYear(count, year, !!soFar) : t.introAll(games.length, firstYear))}
      </p>
      <p class="mt-2 text-sm text-gog-muted" data-updated>${esc(t.updated(updated))}</p>
      <nav class="years" aria-label="${esc(t.byYear)}">
        ${yearLinks}
      </nav>

      <div class="sticky top-0 z-10 -mx-4 mb-2 mt-3 border-b border-gog-panel bg-gog-bg px-4 py-3"${games.length ? "" : " hidden"}>
        <input id="q" type="search" placeholder="${esc(t.search(games.length))}" aria-label="${esc(t.searchLabel)}"
          class="h-10 w-full rounded-lg border border-gog-panel bg-gog-header/60 px-3 text-gog-ink placeholder:text-gog-muted focus:border-gog-link focus:outline-none" />
      </div>
      <p id="empty" class="text-gog-muted" role="status" hidden></p>
      <ul id="results" hidden></ul>
      <div id="list">${sections}
      </div>

      <div class="mt-10 rounded-lg border border-gog-panel p-5">
        <p class="font-bold text-gog-ink">${esc(t.signupTitle)}</p>
        <p class="mt-1">${esc(t.signupText)}</p>
        <a href="${t.prefix}/#subscribe" class="mt-2 inline-block text-gog-link underline">${esc(t.signupLink)} ${arrowFor(lang)}</a>
      </div>
      <p class="mt-8 text-sm text-gog-muted">${esc(t.footerLead)} <a class="text-gog-link underline" href="https://freegamesmail.com${t.prefix}/free-games">${esc(t.footerLink)}</a>.</p>
      <p class="mt-2 text-sm text-gog-muted">${esc(t.credits)}</p>
      <p class="mt-2 text-sm text-gog-muted">${i18n.otherSites("https://gogfreegamesmail.com", lang, ' class="text-gog-link underline"')}</p>
    </main>
    <script>
      // The menu of older years closes on a click elsewhere or Escape.
      var older = document.querySelector(".years details");
      if (older) {
        document.addEventListener("pointerdown", function (e) { if (!older.contains(e.target)) older.open = false; }); // not "click": iPhones send none for a tap on the page itself
        document.addEventListener("keydown", function (e) { if (e.key === "Escape") older.open = false; });
      }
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
          say(found.length ? "" : ${JSON.stringify(t.noMatch)});
        }).catch(function () {
          results.textContent = "";
          say(${JSON.stringify(t.searchBroken)});
        });
      }
      q.addEventListener("focus", function () { load().catch(function () {}); });
      q.addEventListener("input", search);
    </script>
  </body>
</html>
`;
}

// Writes the file only if it changed. The list pages show "Updated <date>" (in their language),
// which would change every day on its own, so that line is ignored when comparing.
// Pages get a title short enough for search results (page-i18n.js fitTitle).
function writeIfChanged(file, content) {
  if (file.endsWith(".html")) content = pageI18n.fitTitle(content);
  const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const strip = (s) => s.replace(/<p [^>]*data-updated>[^<]*<\/p>|Updated [A-Z][a-z]+ \d+, \d{4}/, "");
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
  // The same pages in other languages, in a folder each (docs/es/free-games.html and so on).
  for (const lang of i18n.CODES.filter((c) => c !== "en")) {
    const { prefix } = i18n.LANGS[lang];
    const dir = path.join(DOCS, prefix.slice(1));
    fs.mkdirSync(dir, { recursive: true });
    pages[`${prefix}/free-games`] = writeIfChanged(path.join(dir, "free-games.html"), renderList(games, now, undefined, lang));
    for (const year of yearsOf(games)) {
      const changed = writeIfChanged(path.join(dir, `${yearPath(year).slice(1)}.html`), renderList(games, now, year, lang));
      if (games.filter((g) => yearOf(g) === year).length >= MIN_INDEXED) pages[`${prefix}${yearPath(year)}`] = changed;
    }
  }
  const index = games.map((g) => ({ title: g.title, url: g.url, info: `${LABEL[g.kind] || "Free"} · ${seen(g)}` }));
  writeIfChanged(path.join(DOCS, "games-index.json"), `${JSON.stringify(index)}\n`);
  Object.assign(pages, writeGamePages(games, now));
  Object.assign(pages, writeOtherPages((lang) => renderHome(history, now, games, false, lang)));

  const indexFile = path.join(DOCS, "index.html");
  const home = fs.readFileSync(indexFile, "utf8");
  if (!home.includes("<!-- free-now:start")) throw new Error("free-now markers missing from docs/index.html");
  const english = localHome(home, history, now, games, "en");
  const homeChanged = writeIfChanged(indexFile, english);
  const missing = i18n.missingPhrases(english);
  if (missing.length) console.warn(`::warning::docs/index.html changed: translate ${missing.join(", ")} in server/i18n.js`);
  for (const lang of i18n.CODES.filter((c) => c !== "en")) {
    const { prefix } = i18n.LANGS[lang];
    pages[`${prefix}/`] = writeIfChanged(path.join(DOCS, prefix.slice(1), "index.html"), translatedHome(english, history, now, games, lang));
  }

  // The welcome page (shown after signing up) has the same section.
  const welcomeFile = path.join(DOCS, "welcome.html");
  if (fs.existsSync(welcomeFile)) {
    const welcome = fs.readFileSync(welcomeFile, "utf8");
    writeIfChanged(welcomeFile, welcome.replace(/<!-- free-now:start[\s\S]*?<!-- free-now:end -->/, renderHome(history, now, games)));
  }

  writeIfChanged(path.join(DOCS, "welcome-email.json"), welcomeEmail(now));

  updateSitemap({ ...pages, "/": homeChanged }, now);
  return { listChanged, homeChanged };
}

// Writes docs/game/<slug>.html for each game with a page and removes pages of games that no
// longer have one. Returns the pages for the sitemap: a game page counts as changed when its
// file did.
const GAME_DIR = path.join(DOCS, "game");
// The signup form from docs/index.html (the one shown when Mailjet's is blocked), in a language:
// the same swaps as the translated home pages (LANGS[lang].home). Game pages show it under the answer.
function signupForm(lang) {
  const block = fs.readFileSync(path.join(DOCS, "index.html"), "utf8").match(/<div id="backup" hidden>[\s\S]*?<\/div>\s*(?=<script src="\/signup\.js")/)?.[0];
  if (!block) throw new Error("signup form (#backup) missing from docs/index.html");
  let html = block.trim();
  if (lang !== "en") for (const [key, text] of Object.entries(i18n.LANGS.en.home)) html = html.replace(i18n.phrase(text), () => i18n.LANGS[lang].home[key]);
  return html;
}

function writeGamePages(games, now) {
  const info = gamePages.readInfo();
  const pages = gamePages.gamePages(games, info);
  const years = yearsOf(games).filter((y) => games.filter((g) => yearOf(g) === y).length >= MIN_INDEXED);
  const changed = {};
  // English in docs/game/, the other languages in docs/<prefix>/game/.
  const forms = Object.fromEntries(i18n.CODES.map((c) => [c, signupForm(c)]));
  for (const lang of i18n.CODES) {
    const { prefix } = i18n.LANGS[lang];
    const dir = path.join(DOCS, prefix.slice(1), "game");
    fs.mkdirSync(dir, { recursive: true });
    const keep = new Set();
    for (const page of pages.values()) {
      keep.add(`${page.slug}.html`);
      changed[`${prefix}${page.path}`] = writeIfChanged(path.join(dir, `${page.slug}.html`), gamePages.render(page, pages, now, info, years, lang, forms[lang]));
    }
    for (const file of fs.readdirSync(dir)) if (file.endsWith(".html") && !keep.has(file)) fs.unlinkSync(path.join(dir, file));
  }
  return changed;
}

// The parts of the home page that depend on the language: the free games section, the
// description (and its copies for sharing), the structured data for what's free now (in the
// <script id="free-now-data"> before </head>, game-pages.js), the language menu and the hreflang links.
function localHome(html, history, now, games, lang) {
  const head = gamePages.homeHead(history.filter((g) => isLive(g, now)), lang);
  const quoted = esc(head.description);
  return html
    .replace(/<!-- free-now:start[\s\S]*?<!-- free-now:end -->/, renderHome(history, now, games, true, lang))
    .replace(/<!-- lang-menu:start -->[\s\S]*?<!-- lang-menu:end -->/, `<!-- lang-menu:start -->${i18n.switcher("/", lang)}<!-- lang-menu:end -->`)
    .replace(/(<meta name="description" content=")[^"]*"/, `$1${quoted}"`)
    .replace(/(<meta property="og:description" content=")[^"]*"/, `$1${quoted}"`)
    .replace(/(<meta name="twitter:description" content=")[^"]*"/, `$1${quoted}"`)
    .replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*" \/>/g, "")
    .replace(/(<link rel="canonical" href="[^"]*" \/>)/, `$1\n    ${i18n.alternates(SITE, "/")}`)
    .replace(/\s*<script type="application\/ld\+json" id="free-now-data">[\s\S]*?<\/script>/, "")
    .replace("</head>", head.structuredData ? `    <script type="application/ld+json" id="free-now-data">${head.structuredData}</script>\n  </head>` : "</head>");
}

// The home page in another language: each English text of docs/index.html swapped for the
// language's (i18n.js), its language, address and links set, our own signup form (signup.js,
// translated) instead of Mailjet's English one, and the free games section in that language.
// A text that's missing is left in English and reported, so the build still works.
// The other pages, hand-written in English (docs/advertise.html...) and translated with
// server/pages-i18n.json into docs/<prefix>/advertise.html and so on (page-i18n.js, the same as
// on the Epic site). /confirm and /welcome are opened after signing up on a page in that language
// (signup.js), so they aren't in the sitemap; the welcome page's free games section is the
// language's own (live). Returns the pages for the sitemap.
const OTHER_PAGES = [
  { path: "/advertise" }, { path: "/privacy-policy", legal: true }, { path: "/terms-and-conditions", legal: true },
  { path: "/confirm", hidden: true, menu: false }, { path: "/welcome", hidden: true },
];
const PAGE_NAMES = [["GOG Free Games Mail", "{site}"], ["GOGFreeGamesMail", "{siteId}"], ["gogfreegamesmail.com", "{domain}"]];
function writeOtherPages(live) {
  const opts = {
    SITE, LANGS: i18n.LANGS, CODES: i18n.CODES, switcher: i18n.switcher, names: PAGE_NAMES,
    dict: pageI18n.readDict(path.join(__dirname, "pages-i18n.json")), missing: new Set(),
    translated: (p) => !/^\/admin/.test(p) && !/\.\w+$/.test(p),
    navEnd: /<\/div>(?=\s*<\/div>\s*<\/nav>)/, legalClass: "mt-2 text-sm text-gog-muted",
  };
  const changed = {};
  for (const { path: p, legal, menu, hidden } of OTHER_PAGES) {
    const file = path.join(DOCS, `${p.slice(1)}.html`);
    let english = pageI18n.localize(fs.readFileSync(file, "utf8"), p, "en", { ...opts, menu });
    if (!english.includes("lang-menu.css")) english = english.replace("</head>", '  <link href="/styles/lang-menu.css" rel="stylesheet" />\n  </head>');
    const wrote = writeIfChanged(file, english);
    if (!hidden) changed[p] = wrote;
    for (const code of i18n.CODES.filter((c) => c !== "en")) {
      const { prefix } = i18n.LANGS[code];
      const done = writeIfChanged(path.join(DOCS, prefix.slice(1), `${p.slice(1)}.html`), pageI18n.page(english, p, code, { ...opts, legal, menu, live }));
      if (!hidden) changed[`${prefix}${p}`] = done;
    }
  }
  if (opts.missing.size) console.warn(`::warning::translate in server/pages-i18n.json: ${[...opts.missing].join(" | ")}`);
  return changed;
}

function translatedHome(english, history, now, games, lang) {
  const t = i18n.LANGS[lang];
  const url = `${SITE}${t.prefix}/`;
  let html = english;
  for (const [key, text] of Object.entries(i18n.LANGS.en.home)) html = html.replace(i18n.phrase(text), () => t.home[key]);
  html = html
    .replace(/\s*<iframe[^>]*>[\s\S]*?<\/iframe>/, "")
    .replace(/\s*<script type="text\/javascript" src="https:\/\/app\.mailjet\.com\/[^"]*"[^>]*><\/script>/, "")
    .replace('<div id="backup" hidden>', '<div id="backup">')
    .replace('<html lang="en">', `<html lang="${t.hreflang}"${t.dir === "rtl" ? ' dir="rtl"' : ""}>`)
    .replace('content="en_US"', `content="${t.og}"`)
    .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${url}"`)
    .replace(/(property="og:url" content=")[^"]*"/, `$1${url}"`)
    .replace(/href="\/(free-games|advertise|privacy-policy|terms-and-conditions)"/g, `href="${t.prefix}/$1"`)
    .replace(/href="\/#subscribe"/g, `href="${t.prefix}/#subscribe"`)
    .replace(/(<a href="https:\/\/(?:(?:epic|steam|gog)free|free)gamesmail\.com)\/(?=["?])/g, `$1${t.prefix}/`) // the other sites, in this language
    .replace('<a href="/" aria-current="page"', `<a href="${t.prefix}/" aria-current="page"`)
    .replace(/"@id": "https:\/\/gogfreegamesmail\.com\/#faq",(\s*)"url": "https:\/\/gogfreegamesmail\.com\/"/, `"@id": "${url}#faq",$1"url": "${url}",$1"inLanguage": "${t.hreflang}"`);
  return localHome(html, history, now, games, lang);
}

// Tells search engines when the generated pages last changed. Only the pages that just
// changed get today's date, so a quiet day leaves the sitemap (and the repo) alone.
function updateSitemap(changed, now) {
  const file = path.join(DOCS, "sitemap.xml");
  const day = dayOf(now);
  let xml = fs.readFileSync(file, "utf8");
  // Game pages that no longer exist.
  xml = xml.replace(/ *<url><loc>[^<]*\/game\/([^<]*)<\/loc>.*\n/g, (line, slug) => (`/game/${slug}` in changed ? line : ""));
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

module.exports = { buildSite, liveGames, renderList, esc, seen, ends, isLive, localTime, yearPath, cssVersion, SITE, allGames, PAST_FILE };

if (require.main === module) {
  const { listChanged, homeChanged } = buildSite();
  console.log(`free-games.html ${listChanged ? "updated" : "unchanged"}, index.html ${homeChanged ? "updated" : "unchanged"}`);
}
