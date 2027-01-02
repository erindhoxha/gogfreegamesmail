// Tells the search engines that use IndexNow (Bing, Yandex, Seznam, Naver, Yep) which pages just
// changed, so they recrawl them within minutes instead of days. Google doesn't use it; it reads
// the sitemap. The same file is in the four site repos; only SITE and ROOT differ.
//   node indexnow.js <commit>   the pages changed since that commit (run after a build's push)
//   node indexnow.js --all      every page in the sitemap (once, or after a big change)
// The key isn't a secret: the search engines check it against /<KEY>.txt on the site.
// Never fails the build: a failed ping just means the search engines find the change later.

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const SITE = "https://gogfreegamesmail.com";
const ROOT = path.join(__dirname, "docs"); // where the site's files are served from
const KEY = "418e235971240ba73ffff9f98846037b";
const MAX = 10000; // URLs per request

// A file's address: es/game/x.html → /es/game/x, es/index.html → /es/. Pages kept out of search
// (noindex) and files that aren't pages are left out.
function urlOf(file) {
  const rel = path.relative(ROOT, path.resolve(file)).split(path.sep).join("/");
  if (rel.startsWith("..") || !rel.endsWith(".html") || /(^|\/)(404|admin)\.html$/.test(rel)) return null;
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full) || /<meta name="robots" content="noindex/.test(fs.readFileSync(full, "utf8"))) return null;
  return `${SITE}/${rel.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "")}`;
}

// Only pages the sitemap lists, so nothing else in the repo is ever sent.
function changedSince(commit) {
  const out = execFileSync("git", ["diff", "--name-only", commit, "HEAD"], { cwd: __dirname, encoding: "utf8" });
  const listed = new Set(fromSitemap());
  return out.split("\n").filter(Boolean).map((f) => urlOf(path.join(__dirname, f))).filter((url) => url && listed.has(url));
}

function fromSitemap() {
  const xml = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}

async function submit(urls) {
  for (let i = 0; i < urls.length; i += MAX) {
    const urlList = urls.slice(i, i + MAX);
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: new URL(SITE).host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList }),
    });
    console.log(`IndexNow: ${urlList.length} URLs, ${res.status}${res.ok ? "" : ` ${await res.text()}`}`);
  }
}

if (require.main === module) {
  const arg = process.argv[2];
  try {
    const urls = [...new Set(arg === "--all" ? fromSitemap() : arg ? changedSince(arg) : [])];
    if (!urls.length) console.log("IndexNow: no changed pages");
    else submit(urls).catch((err) => console.log(`::warning::IndexNow: ${err.message}`));
  } catch (err) {
    console.log(`::warning::IndexNow: ${err.message}`);
  }
}

module.exports = { urlOf };
