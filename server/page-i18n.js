// The site's hand-written pages (advertise, privacy policy...) in other languages. A page is cut
// into its texts: each run of words between two block tags, plus its title, description and alt
// texts. Each text is looked up in pages-i18n.json by its English, with its tags written <1>…</1>
// and its numbers {0}, so a changed number doesn't need a new translation:
//   "Each email has room for <1>one sponsor</1>." → { "es": "Cada correo tiene <1>un patrocinador</1>.", ... }
// A text that isn't there stays in English and is reported (missing), so the build still works.
// The same file is in each of the newsletter repos; only the options passed in differ.

const fs = require("fs");

const INLINE = new Set(["a", "abbr", "b", "bdi", "br", "code", "em", "i", "img", "kbd", "small", "span", "strong", "sub", "sup", "time", "wbr"]);
const VOID = new Set(["br", "img", "wbr"]);
const TOKEN = /(<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<[^>]+>)/i;
const tagName = (tok) => (tok.match(/^<\/?([a-zA-Z][\w-]*)/) || [])[1]?.toLowerCase();
const isTag = (tok) => tok.startsWith("<");
const hasWords = (text) => /\p{L}/u.test(text);
const squash = (s) => s.replace(/\s+/g, " ").trim();
const NUMBER = /\d+(?:[.,]\d+)*/g;

// A run of text and inline tags → its key, with the tags and numbers it needs to be put back.
function keyOf(html, names = []) {
  const tags = [];
  const stack = [];
  let n = 0;
  const shape = html.split(TOKEN).map((tok) => {
    if (!isTag(tok)) return tok;
    const name = tagName(tok);
    if (tok.startsWith("</")) return `</${stack.pop() ?? 0}>`;
    tags[++n] = tok;
    if (VOID.has(name) || tok.endsWith("/>")) return `<${n}/>`;
    stack.push(n);
    return `<${n}>`;
  }).join("");
  const numbers = [];
  let key = squash(shape.replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n)).replace(/(<\/?\d+\/?>)|\d+(?:[.,]\d+)*/g, (m, tag) => (tag ? tag : `{${numbers.push(m) - 1}}`)));
  for (const [name, mark] of names) key = key.split(name).join(mark);
  return { key, tags, numbers };
}
// Words left once the tags, numbers and names are out: a text without any isn't looked up.
const needsWords = (key) => hasWords(key.replace(/<\/?\d+\/?>|\{\w+\}/g, ""));

// Peels tags that wrap the whole run (<p><strong>Hi</strong></p> → Hi), so they stay as they are.
function unwrap(tokens) {
  let start = 0, end = tokens.length;
  const trim = () => {
    while (start < end && !isTag(tokens[start]) && !tokens[start].trim()) start++;
    while (end > start && !isTag(tokens[end - 1]) && !tokens[end - 1].trim()) end--;
  };
  trim();
  while (end - start >= 2 && isTag(tokens[start]) && !tokens[start].startsWith("</") && tokens[end - 1].startsWith("</")) {
    const name = tagName(tokens[start]);
    if (VOID.has(name) || tagName(tokens[end - 1]) !== name) break;
    let depth = 0, closesAtEnd = true;
    for (let i = start; i < end; i++) {
      if (!isTag(tokens[i]) || tagName(tokens[i]) !== name || VOID.has(name)) continue;
      depth += tokens[i].startsWith("</") ? -1 : 1;
      if (depth === 0 && i < end - 1) { closesAtEnd = false; break; }
    }
    if (!closesAtEnd) break;
    start++; end--;
    trim();
  }
  return { before: tokens.slice(0, start).join(""), inner: tokens.slice(start, end).join(""), after: tokens.slice(end).join("") };
}

// Every text of a page, in order (for adding translations, and for tests).
function texts(html, names = []) {
  const found = [];
  translate(html, (key) => (found.push(key), null), undefined, names);
  return [...new Set(found)];
}

// Calls lookup(key) for each text and puts its answer (or the English) back.
function translate(html, lookup, fixTag = (tag) => tag, names = []) {
  const swap = (inner) => {
    const { key, tags, numbers } = keyOf(inner, names);
    let found = needsWords(key) ? lookup(key) : null;
    if (found != null) for (const [name, mark] of names) found = found.split(mark).join(name);
    if (found == null) return inner.replace(/<[^>]+>/g, (tag) => fixTag(tag));
    return found
      .replace(/\{(\d+)\}/g, (m, i) => numbers[i] ?? m)
      .replace(/<(\/?)(\d+)(\/?)>/g, (m, close, i) => (close ? `</${tagName(tags[i])}>` : fixTag(tags[i])));
  };
  const attr = (tok) =>
    tok.replace(/\b(alt|aria-label|placeholder|title|data-label|data-sending|data-done|data-error|data-busy)="([^"]*)"/g, (m, name, value) =>
      hasWords(value) ? `${name}="${quote(swap(unquote(value)))}"` : m,
    );
  const meta = (tok) =>
    /<meta\b/i.test(tok) && /(name|property)="(description|og:title|og:description|twitter:title|twitter:description)"/.test(tok)
      ? tok.replace(/content="([^"]*)"/, (m, v) => `content="${quote(swap(unquote(v)))}"`)
      : tok;

  const out = [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const { before, inner, after } = unwrap(run);
    const text = inner.replace(/<[^>]+>/g, "");
    const fix = (s) => s.replace(/<[^>]+>/g, fixTag);
    out.push(fix(before), hasWords(text) ? swap(inner) : fix(inner), fix(after));
    run = [];
  };
  let skip = 0; // inside <svg>, <select>... nothing to translate
  let keep = null; // inside an element marked translate="no" (a game's name): its name and depth
  for (const tok of html.split(TOKEN)) {
    if (!tok) continue;
    const name = isTag(tok) ? tagName(tok) : null;
    if (keep) {
      if (name === keep.name && !VOID.has(name)) keep.depth += tok.startsWith("</") ? -1 : 1;
      out.push(isTag(tok) ? fixTag(tok) : tok);
      if (!keep.depth) keep = null;
      continue;
    }
    if (name && !tok.startsWith("</") && / translate="no"/.test(tok) && !VOID.has(name)) {
      flush(); keep = { name, depth: 1 }; out.push(fixTag(tok)); continue;
    }
    if (name === "svg") { flush(); skip += tok.startsWith("</") ? -1 : tok.endsWith("/>") ? 0 : 1; out.push(tok); continue; }
    if (skip) { out.push(tok); continue; }
    if (!isTag(tok) || (name && INLINE.has(name))) { run.push(tok.startsWith("<") ? attr(tok) : tok); continue; }
    flush();
    out.push(/^<(!--|script|style)/i.test(tok) ? tok : fixTag(meta(attr(tok))));
  }
  flush();
  return out.join("");
}
const unquote = (s) => s.replace(/&quot;/g, '"');
const quote = (s) => s.replace(/"/g, "&quot;");

// The page at path (/advertise) in lang, from its English html. opts:
//   SITE, LANGS, CODES, switcher(path, lang): the site's i18n.js
//   translated(path): whether a link's page exists in other languages (the link gets the prefix)
//   dict: pages-i18n.json, missing: a Set the untranslated texts are added to
//   legal: adds a line saying the English version is the one that applies
function page(english, path, lang, opts) {
  const t = opts.LANGS[lang];
  const dict = opts.dict;
  const lookup = (key) => {
    const found = dict[key]?.[lang];
    if (found == null && opts.missing) opts.missing.add(key);
    return found ?? null;
  };
  const here = (href) => {
    const [, p, rest = ""] = href.match(/^(\/[^?#]*)?([?#].*)?$/) || [];
    if (p === undefined && rest) return href;
    return opts.translated(p || "/") ? `${t.prefix}${p === "/" ? "/" : p || "/"}${rest}` : href;
  };
  // The four sites link to each other's home and privacy pages, which are in every language too.
  const sibling = (m, site, p, rest) => ["/", "/privacy-policy"].includes(p) ? `href="${site}${t.prefix}${p === "/" ? "/" : p}${rest}"` : m;
  const fixTag = (tag) =>
    tag
      .replace(/\bhref="(https:\/\/(?:(?:epic|steam|gog)free|free)gamesmail\.com)(\/[^"?#]*)?([^"]*)"/g, (m, site, p, rest) => (/^<a\b/.test(tag) ? sibling(m, site, p || "/", rest) : m))
      .replace(/\b(href|src)="\.\/([^"]*)"/g, '$1="/$2"')
      .replace(/\bhref="(\/(?!\/)[^"]*)"/g, (m, href) => {
        if (/\.(css|js|png|svg|jpg|ico|webmanifest|xml|txt)(\?|$)/.test(href)) return m;
        const local = here(href);
        return local === href && !/hreflang=/.test(tag) && /^<a\b/.test(tag) ? `href="${href}" hreflang="en"` : `href="${local}"`;
      });
  const url = `${opts.SITE}${t.prefix}${path === "/" ? "/" : path}`;
  // Texts in the free-now section are the site's own (the caller swaps in that language's section).
  const live = english.match(/<!-- free-now:start[\s\S]*?<!-- free-now:end -->/)?.[0];
  // The language menu is the language's own too (localize).
  const source = english.replace(/<!-- lang-menu:start -->[\s\S]*?<!-- lang-menu:end -->/, "<!-- lang-menu:start --><!-- lang-menu:end -->");
  let html = translate(live ? source.replace(live, "<!-- free-now:slot -->") : source, lookup, fixTag, opts.names);
  if (live) html = html.replace("<!-- free-now:slot -->", () => opts.live?.(lang) ?? live);
  if (opts.legal) html = html.replace(/(<\/h1>)/, `$1\n          <p class="${opts.legalClass || "legal-note"}">${dict.__legal?.[lang] ?? ""}</p>`);
  return localize(html, path, lang, opts)
    .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${url}"`)
    .replace(/((?:property|name)="(?:og|twitter):url" content=")[^"]*"/g, `$1${url}"`)
    .replace(/<html lang="en"[^>]*>/, `<html lang="${t.hreflang}"${t.dir === "rtl" ? ' dir="rtl"' : ""}>`)
    .replace(/(property="og:locale" content=")[^"]*"/, `$1${t.og}"`)
    .replace(/"inLanguage": "en"/g, `"inLanguage": "${t.hreflang}"`);
}

// What every language's copy of a page has, English too: the hreflang links and the language menu
// (between <!-- lang-menu:start --> and <!-- lang-menu:end -->, or added at the end of the nav links).
// opts.menu false leaves the menu out: on a page opened from an emailed link, such as /confirm,
// switching language would lose the link's token.
function localize(html, path, lang, opts) {
  const alternates = [
    ...opts.CODES.map((c) => `<link rel="alternate" hreflang="${opts.LANGS[c].hreflang}" href="${opts.SITE}${opts.LANGS[c].prefix}${path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${opts.SITE}${path}" />`,
  ].join("\n    ");
  const menu = `<!-- lang-menu:start -->${opts.switcher(path, lang)}<!-- lang-menu:end -->`;
  html = html.replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*" \/>/g, "").replace(/(<link rel="canonical" href="[^"]*" \/>)/, `$1\n    ${alternates}`);
  if (opts.menu === false) return html;
  if (html.includes("<!-- lang-menu:start -->")) return html.replace(/<!-- lang-menu:start -->[\s\S]*?<!-- lang-menu:end -->/, () => menu);
  return html.replace(opts.navEnd, (m) => `  ${menu}\n        ${m}`);
}

const readDict = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {});

// Search engines cut titles over about 70 characters (Bing warns about them). A longer title
// loses its " | Site Name" ending, or else becomes the page's heading, whichever is shorter;
// a title that fits, or a page without a better option, stays as it is.
const TITLE_MAX = 70;
const plain = (html) =>
  squash(html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " "));
const chars = (s) => [...s].length;
const escText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function fitTitle(html) {
  const m = html.match(/<title>([^<]*)<\/title>/);
  if (!m) return html;
  const title = plain(m[1]);
  if (chars(title) <= TITLE_MAX) return html;
  const heading = plain(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/)?.[1] || "");
  const options = [title.replace(/\s+\|\s+[^|]+$/, ""), heading].filter((t) => t && chars(t) < chars(title));
  if (!options.length) return html;
  const best = options.find((t) => chars(t) <= TITLE_MAX) || options.sort((x, y) => chars(x) - chars(y))[0];
  return html.replace(m[0], () => `<title>${escText(best)}</title>`);
}

module.exports = { page, localize, translate, texts, keyOf, readDict, fitTitle };
