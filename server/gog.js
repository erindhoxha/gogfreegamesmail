// Finds paid GOG games that are free to keep right now. GOG gives games away in two ways:
//
// 1. The home page giveaway: a banner on gog.com with a "claim" button, usually for a few days.
//    The home page is built from GOG's "sections" API, and the giveaway is one of its sections.
//    GOG doesn't document that section, and its exact shape is only visible while a giveaway is
//    running, so this reads it loosely: any section whose type mentions GIVEAWAY, and any GOG
//    product IDs or game links inside it. If a giveaway section shows up but no game can be read
//    from it, the run logs a warning so the parser can be fixed.
// 2. A 100% discount: a normal store sale that makes a game free. These show up in GOG's public
//    catalog API with a price of 0 and a discount.
//
// Both are "free to keep": claim it and it stays in your GOG library. GOG has no free weekends.
const axios = require("axios");

const COUNTRY = "US";
const LOCALE = "en-US";
const CURRENCY = "USD";
const HOME_PAGE_ID = "2f"; // gog.com's home page in the sections API
const CATALOG = "https://catalog.gog.com/v1/catalog";
const SECTIONS = `https://sections.gog.com/v1/pages/${HOME_PAGE_ID}`;

const client = axios.create({
  timeout: 20000,
  headers: {
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.9",
  },
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const region = { countryCode: COUNTRY, locale: LOCALE, currencyCode: CURRENCY };

function formatDeadline(ms) {
  if (!ms) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(ms));
}

const stripHtml = (html) =>
  String(html || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

// GOG image URLs sometimes start with "//".
const absolute = (url) => (url && url.startsWith("//") ? `https:${url}` : url || "");

// GOG's full-size pictures are about 2 MB. Its server also has a 639px version (about 30 KB),
// wide enough for the email. Addresses that already name a size are left alone.
const mediumImage = (url) => url.replace(/(\/[0-9a-f]{64})\.(?:png|jpe?g|webp)$/, "$1_product_card_v2_mobile_slider_639.jpg");

// "$9.99" from a catalog price, or "" when there isn't one.
function basePrice(price) {
  const money = price?.baseMoney;
  if (!money || !Number(money.amount)) return "";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: money.currency || CURRENCY }).format(Number(money.amount));
}

// Title, slug, images, links and description for a product ID, from GOG's product API.
async function fetchProduct(productId) {
  try {
    const { data } = await client.get(`https://api.gog.com/products/${productId}`, {
      params: { expand: "description", locale: LOCALE },
    });
    return data?.title ? data : null;
  } catch {
    return null;
  }
}

// GOG's descriptions can run to thousands of characters. The email shows ~170, so keep 400.
const descriptionOf = (product) => stripHtml(product?.description?.lead || product?.description?.full || "").slice(0, 400);

// The catalog entry for a product (wide cover image, base price, store link), found by title.
async function fetchCatalogEntry(productId, title) {
  try {
    const { data } = await client.get(CATALOG, { params: { limit: 48, query: `like:${title}`, ...region } });
    return (data?.products || []).find((p) => String(p.id) === String(productId)) || null;
  } catch {
    return null;
  }
}

function toGame(entry, { description = "", endsAt = null, source }) {
  const deadline = formatDeadline(endsAt);
  return {
    kind: "keep",
    productId: String(entry.id),
    title: entry.title,
    image: mediumImage(absolute(entry.coverHorizontal || entry.image || "")),
    description,
    url: entry.storeLink || (entry.slug ? `https://www.gog.com/en/game/${entry.slug}` : "https://www.gog.com/"),
    price: basePrice(entry.price),
    note: deadline ? `Free to keep until ${deadline} UTC` : "Free to keep for a limited time",
    endsAt, // ms, used to spot offers that end before the digest
    source, // "giveaway" or "discount", for the logs
  };
}

// ---- 1. Home page giveaway --------------------------------------------------------------

// Calls visit(key, value) for every property of a JSON value, however deep.
function walk(value, visit) {
  if (Array.isArray(value)) value.forEach((item) => walk(item, visit));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      visit(k, v);
      walk(v, visit);
    }
  }
}

// Product IDs, game slugs and the earliest future end time in a giveaway section.
function readGiveawaySection(section, now = Date.now()) {
  const ids = new Set();
  const slugs = new Set();
  let endsAt = null;
  walk(section, (key, value) => {
    if (/^(product_?)?id$/i.test(key) && /^\d{8,12}$/.test(String(value))) ids.add(String(value));
    if (typeof value !== "string") return;
    const slug = value.match(/gog\.com\/(?:[a-z]{2}\/)?game\/([a-z0-9_]+)/i)?.[1];
    if (slug) slugs.add(slug.toLowerCase());
    if (/end|until|expir|countdown/i.test(key)) {
      const ms = Date.parse(value);
      if (ms > now && (!endsAt || ms < endsAt)) endsAt = ms;
    }
  });
  return { ids: [...ids], slugs: [...slugs], endsAt };
}

async function idForSlug(slug) {
  try {
    const { data } = await client.get(CATALOG, { params: { limit: 48, query: `like:${slug.replace(/_/g, " ")}`, ...region } });
    const hit = (data?.products || []).find((p) => p.slug === slug);
    return hit ? String(hit.id) : null;
  } catch {
    return null;
  }
}

async function fetchGiveaways() {
  const { data } = await client.get(SECTIONS, { params: region });
  const sections = (data?.sections || []).filter((s) => /GIVEAWAY/i.test(s.sectionType || ""));
  const games = [];

  for (const section of sections) {
    let detail = section;
    try {
      const res = await client.get(`${SECTIONS}/sections/${section.sectionId}`, { params: region });
      detail = { ...section, ...res.data };
    } catch {
      // Use what the page listing had.
    }
    const { ids, slugs, endsAt } = readGiveawaySection(detail);
    for (const slug of slugs) {
      const id = await idForSlug(slug);
      if (id) ids.push(id);
    }

    const unique = [...new Set(ids)];
    if (unique.length === 0) {
      console.warn(
        `warning: GOG giveaway section ${section.sectionId} (${section.sectionType}) found, but no game could be read from it. Check readGiveawaySection in server/gog.js.`,
      );
      continue;
    }

    for (const id of unique) {
      const product = await fetchProduct(id);
      if (!product) continue;
      const entry = (await fetchCatalogEntry(id, product.title)) || {
        id,
        title: product.title,
        slug: product.slug,
        image: product.images?.background,
        storeLink: product.links?.product_card,
      };
      games.push(toGame(entry, { description: descriptionOf(product), endsAt, source: "giveaway" }));
      await sleep(300);
    }
  }
  return games;
}

// ---- 2. 100% discounts ------------------------------------------------------------------

async function fetchFullDiscounts() {
  const { data } = await client.get(CATALOG, {
    params: {
      limit: 48,
      price: "between:0,0",
      discounted: "eq:true",
      productType: "in:game,pack",
      order: "desc:trending",
      ...region,
    },
  });

  const games = [];
  for (const entry of data?.products || []) {
    // A giveaway had a price before it was cut to 0. Free-to-play games never did.
    if (!Number(entry.price?.baseMoney?.amount) || Number(entry.price?.finalMoney?.amount) !== 0) continue;
    games.push(toGame(entry, { description: descriptionOf(await fetchProduct(entry.id)), source: "discount" }));
    await sleep(300);
  }
  return games;
}

// Everything free to keep right now, one entry per game.
async function fetchFreeToKeep() {
  const results = await Promise.allSettled([fetchGiveaways(), fetchFullDiscounts()]);
  results.forEach((result, i) => {
    // One source failing shouldn't hide the other.
    if (result.status === "rejected") console.error(`${i === 0 ? "giveaway" : "discount"} check failed: ${result.reason?.message || result.reason}`);
  });
  if (results.every((r) => r.status === "rejected")) throw new Error("both GOG checks failed");

  const byId = new Map();
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const game of result.value) if (!byId.has(game.productId)) byId.set(game.productId, game);
  }
  return [...byId.values()];
}

// Internals are exported for testing the parts that only run during a giveaway.
module.exports = { fetchFreeToKeep, readGiveawaySection, _internal: { fetchProduct, fetchCatalogEntry, toGame, descriptionOf } };
