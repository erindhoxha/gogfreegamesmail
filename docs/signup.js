// The signup form. Same file in the Epic, Steam and GOG repos: change all three together.
// It posts to the signup service in the freegamesmail repo (worker/index.js), which checks
// Turnstile and adds the address to this site's list. The welcome email comes from this repo.
// If Turnstile or the service can't be reached, the old Mailjet form takes over, so a problem
// there never stops people from signing up.
(function () {
  var box = document.getElementById("subscribe");
  var form = document.getElementById("signup-form");
  if (!box || !form) return;

  // "npm run signup:dev" in the freegamesmail repo, and Cloudflare's always-passes test key.
  var local = location.hostname === "localhost";
  var api = local ? "http://localhost:8787/subscribe" : form.action;
  var siteKey = local ? "1x00000000000000000000AA" : form.dataset.sitekey;

  var email = form.elements.email;
  var button = form.querySelector("button");
  var status = form.querySelector("[role=status]");
  var widget = null;
  var token = "";
  var broken = false; // Turnstile can't run here
  var asking = false; // Turnstile is showing its checkbox
  var refused = 0;

  var label = button.textContent;

  // The button shows a spinner while the signup is on its way.
  function setBusy(busy) {
    button.disabled = busy;
    button.textContent = busy ? "Signing up..." : label;
    if (!busy) return;
    var spinner = document.createElement("span");
    spinner.className = "signup-spinner";
    spinner.setAttribute("aria-hidden", "true");
    button.insertBefore(spinner, button.firstChild);
  }

  var wait = function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };

  function loadScript(src, onload, onerror) {
    var script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = onload;
    script.onerror = onerror;
    document.head.appendChild(script);
  }

  // ---- The old Mailjet form
  function useMailjet() {
    if (form.hidden) return;
    form.hidden = true;
    var old = document.getElementById("signup-mailjet");
    var frame = document.createElement("iframe");
    frame.title = form.getAttribute("aria-label");
    frame.src = old.dataset.src;
    frame.setAttribute("scrolling", "no");
    old.insertBefore(frame, old.firstChild);
    old.hidden = false;
    var note = old.querySelector("[data-blocked]");
    loadScript("https://app.mailjet.com/pas-nc-embedded-v2.js", function () {
      window.iFrameResize({ checkOrigin: false }, frame);
    });
    // Blocked as well (Pi-hole): offer to add them by hand. Hidden again if it shows up late.
    var started = Date.now();
    var timer = setInterval(function () {
      var loaded = frame.getBoundingClientRect().height > 20;
      note.hidden = loaded || Date.now() - started < 5000;
      if (loaded || Date.now() - started > 30000) clearInterval(timer);
    }, 500);
  }

  // ---- Turnstile
  function turnstileFailed() {
    broken = true;
    // Don't swap the form under someone who is typing; submitting does it instead.
    if (!email.value && document.activeElement !== email) useMailjet();
  }
  window.onTurnstileReady = function () {
    widget = window.turnstile.render(form.querySelector(".signup-check"), {
      sitekey: siteKey,
      theme: "dark",
      appearance: "interaction-only",
      callback: function (value) { token = value; asking = false; },
      "expired-callback": function () { token = ""; },
      "before-interactive-callback": function () {
        asking = true;
        form.querySelector(".signup-check").classList.add("asking");
      },
      "error-callback": function () { turnstileFailed(); return true; },
      "unsupported-callback": turnstileFailed,
    });
  };
  loadScript("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileReady", null, turnstileFailed);

  function newCheck() {
    token = "";
    if (widget !== null) window.turnstile.reset(widget); // each check works only once
  }

  async function getToken() {
    for (var i = 0; i < 40 && !token && !broken && !asking; i++) await wait(250);
    return token;
  }

  async function post(data) {
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, 15000);
    try {
      var res = await fetch(api, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal: stop.signal });
      return { status: res.status, message: (await res.json()).message };
    } catch (err) {
      return { status: 0 };
    } finally {
      clearTimeout(timer);
    }
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (button.disabled) return;
    setBusy(true);
    status.textContent = "";
    var check = await getToken();
    if (!check && asking && !broken) {
      status.textContent = "Tick the box above, then press the button again.";
      setBusy(false);
      return;
    }
    if (!check) return useMailjet();

    var result = await post({ email: email.value, stores: [form.dataset.store], turnstile: check });
    setBusy(false);
    if (result.status === 200) {
      var done = document.getElementById("signup-done");
      done.querySelector("strong").textContent = email.value.trim();
      form.hidden = true;
      done.hidden = false;
      done.focus();
      return;
    }
    newCheck();
    // The service is down, or refuses someone twice: 400 also covers a mistyped address,
    // which the browser has mostly caught already.
    if (result.status === 0 || result.status >= 500 || (result.status === 400 && ++refused > 1)) return useMailjet();
    status.textContent = result.message;
  });
})();
