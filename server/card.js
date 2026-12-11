// Screenshots an email into docs/img/email.webp: the tilted email cards next to the headline on
// the home page. draft-digest.js calls drawCard() with each new draft, so the cards show the
// latest email. Run by hand, it draws an email of the games free right now (from the history).
// Needs Chrome or Chromium: set CHROME to its path, or it's looked up in the usual places.
// Usage (from the repo root): node server/card.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const sharp = require("sharp");

// WebP, about a tenth of the PNG's size: it's the biggest thing on the home page.
const OUT = path.join(__dirname, "..", "docs", "img", "email.webp");
// 600x770 CSS pixels at 2x gives the 1200x1540 image the page is styled for: the header and
// the first game, which is all the cards show.
const WIDTH = 600;
const HEIGHT = 770;

function findChrome() {
  const candidates = [
    process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found) throw new Error(`Chrome not found; set CHROME. Looked in: ${candidates.join(", ")}`);
  return found;
}

// The email follows the reader's light/dark setting; the site is dark, so the cards show the
// dark version (Chrome is told the reader prefers dark).
async function drawCard(html) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "card-"));
  try {
    const page = path.join(dir, "email.html");
    const shot = path.join(dir, "email.png");
    fs.writeFileSync(page, html);
    execFileSync(
      findChrome(),
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--hide-scrollbars",
        "--force-dark-mode",
        "--blink-settings=preferredColorScheme=0",
        "--force-device-scale-factor=2",
        `--window-size=${WIDTH},${HEIGHT}`,
        // Time for the game images to load from GOG's CDN.
        "--virtual-time-budget=15000",
        `--screenshot=${shot}`,
        `file://${page}`,
      ],
      { stdio: ["ignore", "ignore", "ignore"], timeout: 60000 },
    );
    if (!fs.existsSync(shot) || fs.statSync(shot).size < 50000) throw new Error("screenshot missing or blank");
    await sharp(shot).webp({ quality: 80 }).toFile(OUT);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const { readHistory, dayOf } = require("./history");
  const { buildHtml } = require("./email");
  const now = Date.now();
  // Same "free right now" test as the home page, newest first.
  const live = readHistory()
    .filter((g) => g.lastSeen >= dayOf(now - 24 * 60 * 60 * 1000) && (!g.endsAt || g.endsAt > now))
    .sort((a, b) => b.firstSeen.localeCompare(a.firstSeen));
  if (live.length === 0) {
    console.log("Nothing is free right now; keeping the old card.");
  } else {
    drawCard(buildHtml(live)).then(
      () => console.log(`${live[0].title} -> docs/img/email.webp`),
      (err) => {
        console.error(err.message);
        process.exit(1);
      },
    );
  }
}

module.exports = { drawCard };
