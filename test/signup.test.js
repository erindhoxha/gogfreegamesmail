// Run with: npm test. Protects the signup form: the Mailjet form must stay exactly as it is, and
// the backup (signup.js) may only show when that one is blocked. Nothing is sent: no network is used.
// The same tests are in the Epic, Steam and GOG repos; only the settings just below differ.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const SITE = path.join(__dirname, "..", "docs");
const HOST = "https://gogfreegamesmail.com";
const FORM = "https://smh62.mjt.lu/wgt/smh62/s11r/form?c=e3f51673"; // the form in Mailjet that feeds this newsletter's list
const RESIZER = "https://app.mailjet.com/pas-nc-embedded-v2.js";
const API = "https://freegamesmail-signup.erindhoxha.workers.dev";

const read = (file) => fs.readFileSync(path.join(SITE, file), "utf8");
const settle = () => new Promise((done) => setImmediate(() => setImmediate(done)));

// Opens a page with signup.js running on a fake clock. mailjet: "loads", "never" or "blocked".
function open(file, { mailjet = "loads", hash = "", reply = { status: 200 } } = {}) {
  const { window } = new JSDOM(read(file), { url: `${HOST}/${hash}`, runScripts: "outside-only" });
  const page = { window, document: window.document, posts: [], reply, height: 0 };
  let now = 0;
  const timers = new Map();
  window.Date.now = () => now;
  window.setInterval = (run, every) => (timers.set(timers.size + 1, { run, every, next: now + every }), timers.size);
  window.clearInterval = (id) => timers.delete(id);
  window.fetch = async (url, init) => {
    page.posts.push({ url, body: JSON.parse(init.body) });
    if (page.reply === "unreachable") throw new TypeError("Failed to fetch");
    return { status: page.reply.status, json: async () => ({ message: page.reply.message }) };
  };
  if (mailjet === "blocked") window.mailjetBlocked = true;
  const frame = window.document.querySelector("iframe");
  if (frame) frame.getBoundingClientRect = () => ({ height: page.height });
  page.wait = (ms) => {
    for (const end = now + ms; now < end; ) {
      now += 50;
      for (const t of [...timers.values()]) if (now >= t.next) (t.next += t.every), t.run();
    }
  };
  page.get = (id) => window.document.getElementById(id);
  page.submit = async (email) => {
    page.get("email").value = email;
    page.get("backup-form").dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    await settle();
  };
  window.eval(read("signup.js"));
  return page;
}

// ---- The Mailjet form

test("the Mailjet form is on the page, unchanged", () => {
  const { document } = new JSDOM(read("index.html")).window;
  const frames = document.querySelectorAll("#subscribe iframe");
  assert.equal(frames.length, 1);
  assert.equal(frames[0].getAttribute("src"), FORM);
  assert.equal(frames[0].dataset.wType, "embedded"); // Mailjet's script looks for this
  assert.equal(frames[0].closest("[hidden]"), null);
  const script = document.querySelectorAll(`#subscribe script[src="${RESIZER}"]`);
  assert.equal(script.length, 1);
  assert.ok(frames[0].compareDocumentPosition(script[0]) & 4, "Mailjet's script must come after its frame");
});

test("our styles and script never touch the Mailjet form", () => {
  const css = read("styles/signup.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/iframe|#subscribe/.test(css));
  for (const [, selector] of css.matchAll(/(?:^|\})\s*([^{}@]+)\{/g))
    for (const part of selector.split(",")) assert.match(part.trim(), /^(#backup|\.backup-|to$)/);
  const page = open("index.html", { mailjet: "never" });
  const before = page.document.querySelector("iframe").outerHTML;
  page.wait(40000);
  assert.equal(page.document.querySelector("iframe").outerHTML, before);
});

test("the backup is hidden in the page itself, so without JavaScript only Mailjet's form shows", () => {
  const { document } = new JSDOM(read("index.html")).window;
  assert.ok(document.getElementById("backup").hidden);
});

test("when the Mailjet form loads, the backup never shows", () => {
  for (const loadsAfter of [300, 3000, 6500]) {
    const page = open("index.html");
    page.wait(loadsAfter);
    assert.ok(page.get("backup").hidden);
    page.height = 204;
    for (let i = 0; i < 80; i++) {
      page.wait(500);
      assert.ok(page.get("backup").hidden);
    }
    assert.equal(page.posts.length, 0);
  }
});

// ---- The backup form

test("the backup shows after 7 seconds without the Mailjet form, or at once if its script is blocked", () => {
  const slow = open("index.html", { mailjet: "never" });
  slow.wait(6900);
  assert.ok(slow.get("backup").hidden);
  slow.wait(600);
  assert.ok(!slow.get("backup").hidden);
  const blocked = open("index.html", { mailjet: "blocked" });
  blocked.wait(300);
  assert.ok(!blocked.get("backup").hidden);
  assert.match(read("index.html"), /pas-nc-embedded-v\d\.js" onerror="window\.mailjetBlocked = true"/);
});

test("a Mailjet form that loads late replaces the backup, unless someone is using it", () => {
  const unused = open("index.html", { mailjet: "never" });
  unused.wait(8000);
  unused.height = 204;
  unused.wait(500);
  assert.ok(unused.get("backup").hidden);
  const typing = open("index.html", { mailjet: "never" });
  typing.wait(8000);
  typing.get("email").value = "pla";
  typing.height = 204;
  typing.wait(5000);
  assert.ok(!typing.get("backup").hidden);
});

test("signing up in the backup asks for a confirmation email and says to check it", async () => {
  const page = open("index.html", { mailjet: "blocked" });
  page.wait(300);
  await page.submit("player@example.com");
  assert.deepEqual(page.posts, [{ url: `${API}/request`, body: { email: "player@example.com", website: "" } }]);
  assert.ok(page.get("backup-form").hidden && !page.get("backup-done").hidden);
  assert.match(page.get("backup-done").textContent, /Check your email[\s\S]*player@example\.com/);
});

test("a problem in the backup is shown, and they can try again", async () => {
  const page = open("index.html", { mailjet: "blocked", reply: { status: 429, message: "Wait a minute." } });
  await page.submit("player@example.com");
  assert.equal(page.document.querySelector("#backup-form [role=status]").textContent, "Wait a minute.");
  for (const reply of ["unreachable", { status: 502 }]) {
    page.get("backup-failed").hidden = true;
    page.reply = reply;
    await page.submit("player@example.com");
    assert.ok(!page.get("backup-failed").hidden);
    assert.ok(page.get("backup-failed").querySelector('a[href^="mailto:"]'));
  }
  const button = page.document.querySelector("#backup-form button");
  assert.ok(!button.disabled && button.textContent === "Sign up");
  page.reply = { status: 200 };
  await page.submit("player@example.com");
  assert.ok(!page.get("backup-done").hidden);
});

// ---- The page the emailed link opens

test("the confirm page sends the link's token, and explains a link that doesn't work", async () => {
  const shown = (page) => [...page.document.querySelectorAll("[data-state]")].filter((el) => !el.hidden).map((el) => el.dataset.state);
  for (const [reply, state] of [[{ status: 400 }, "expired"], [{ status: 502 }, "failed"], ["unreachable", "failed"]]) {
    const page = open("confirm.html", { hash: "confirm#abc.def", reply });
    assert.deepEqual(shown(page), ["busy"]);
    await settle();
    assert.deepEqual(page.posts, [{ url: `${API}/confirm`, body: { token: "abc.def" } }]);
    assert.deepEqual(shown(page), [state]);
  }
});
