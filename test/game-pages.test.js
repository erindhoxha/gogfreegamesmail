// Run with: npm test. Checks the pages for GOG games people search for (server/game-pages.js):
// games given away more than once, and one-time giveaways normally $10 or more. No network is used.
const test = require("node:test");
const assert = require("node:assert/strict");
const { gamePages, render, slugify } = require("../server/game-pages");
const { renderList } = require("../server/site");

const giveaway = (productId, title, firstSeen, lastSeen, more = {}) => ({
  kind: "keep", productId, title, image: "", url: `https://www.gog.com/en/game/${slugify(title)}`, price: null, endsAt: null,
  firstSeen, lastSeen, ...more,
});
const GAMES = [
  giveaway("1", "Syberia", "2026-07-14", "2026-07-17"),
  giveaway("1", "Syberia", "2021-07-14", "2021-07-17"),
  giveaway("2", "SOMA", "2025-03-01", "2025-03-03", { price: "$29.99" }),
  giveaway("3", "Cheap Game", "2025-03-01", "2025-03-03"),
];
const INFO = { 2: { description: "Horror under the sea.", developer: "Frictional Games", publisher: "Frictional Games", price: "$29.99" }, 3: { price: "$4.99" } };
const at = (day) => new Date(`${day}T12:00:00Z`).getTime();

test("addresses drop punctuation, including commas in numbers", () => {
  assert.equal(slugify("Warhammer 40,000: Gladius - Relics of War"), "warhammer-40000-gladius-relics-of-war");
});

test("repeats and one-time giveaways of $10 or more get a page", () => {
  assert.deepEqual([...gamePages(GAMES, INFO).values()].map((p) => p.path), ["/game/syberia", "/game/soma"]);
});

test("answers whether it's free now", () => {
  const pages = gamePages(GAMES, INFO);
  const soma = render(pages.get("2"), pages, at("2027-01-01"), INFO, ["2025", "2026"]);
  assert.match(soma, /Not right now.<\/strong> GOG gave SOMA away for free once, Mar 1 – Mar 3, 2025./);
  assert.match(soma, /<title>Is SOMA Free on GOG\? When It Was Given Away<\/title>/);
  assert.match(soma, /Horror under the sea.[\s\S]*By Frictional Games. Description from GOG./);
  assert.match(soma, /Normally \$29.99 on GOG./);
  const syberia = render(pages.get("1"), pages, at("2026-07-15"), INFO, ["2025", "2026"]);
  assert.match(syberia, /Yes, it's free to keep right now/);
});

test("lists link past giveaways to the game's page, and live ones to GOG", () => {
  const html = renderList(GAMES, at("2026-07-15"), "2025");
  assert.match(html, /href="\/game\/soma"/);
  assert.match(html, /href="https:\/\/www\.gog\.com\/en\/game\/cheap-game" target="_blank"/);
  assert.match(renderList(GAMES, at("2026-07-15"), "2026"), /href="https:\/\/www\.gog\.com\/en\/game\/syberia" target="_blank"/);
});

test("the home page names what's free now, with a $0 offer for each", () => {
  const { homeHead } = require("../server/game-pages");
  const head = homeHead([giveaway("9", "Anna's Quest", "2026-12-30", "2026-12-31", { endsAt: Date.parse("2027-01-02T18:00:00Z") })]);
  assert.equal(head.description, "Free to keep on GOG right now: Anna's Quest, until Jan 2. Get an email when a paid GOG game is free to keep.");
  assert.equal(JSON.parse(head.structuredData).itemListElement[0].item.offers.price, "0.00");
  assert.equal(homeHead([]).structuredData, "");
});
