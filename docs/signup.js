// The backup signup form, and the page its emailed link opens (confirm.html). Same file in the
// Epic, Steam and GOG repos: change all three together.
// People normally sign up in the Mailjet form. When an ad blocker or a Pi-hole hides that, this
// shows our own form instead. It posts to the signup service in the freegamesmail repo
// (worker/index.js), which emails a link; nobody is on the list until they click it.
(function () {
  var API = location.hostname === "localhost" ? "http://localhost:8787" : "https://freegamesmail-signup.erindhoxha.workers.dev";
  // The page's language (es in /es/...): the emailed link opens /es/confirm, which goes on to /es/welcome.
  var LANG = (/^\/(es|pt-br|de|tr|pl|ru|ar|hi|zh|ja)\//.exec(location.pathname) || [])[1];
  var PREFIX = LANG ? "/" + LANG : "";

  async function post(path, data) {
    var stop = new AbortController();
    var timer = setTimeout(function () { stop.abort(); }, 15000);
    try {
      var res = await fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal: stop.signal });
      return { status: res.status, message: (await res.json()).message };
    } catch (err) {
      return { status: 0 };
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- The home page. The home pages in other languages have no Mailjet form (it's in English),
  // so there this form is the only one and shows at once.
  var backup = document.getElementById("backup");
  var frame = document.querySelector('iframe[data-w-type="embedded"]');
  if (backup && !frame) backup.hidden = false;
  if (backup) {
    var form = document.getElementById("backup-form");
    var email = form.elements.email;
    var button = form.querySelector("button");
    var status = form.querySelector("[role=status]");
    var started = Date.now();

    // Mailjet's script gives the frame its height once the form has loaded. If that script is
    // blocked it never will, so don't wait. A form that shows up late replaces this one, unless
    // someone has started using it.
    var timer = frame && setInterval(function () {
      var used = email.value || document.activeElement === email || form.hidden;
      var loaded = frame.getBoundingClientRect().height > 20;
      if (!used) backup.hidden = loaded || !(window.mailjetBlocked || Date.now() - started > 7000);
      if (used || loaded || Date.now() - started > 30000) clearInterval(timer);
    }, 250);

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      if (button.disabled) return;
      var label = button.textContent;
      var spinner = document.createElement("span");
      spinner.className = "backup-spinner";
      spinner.setAttribute("aria-hidden", "true");
      button.disabled = true;
      button.textContent = button.dataset.sending || "Sending...";
      button.insertBefore(spinner, button.firstChild);
      status.textContent = "";

      var result = await post("/request", { email: email.value, website: form.elements.website.value, lang: LANG });
      button.disabled = false;
      button.textContent = label;
      if (result.status === 200) {
        var done = document.getElementById("backup-done");
        done.querySelector("[data-email]").textContent = email.value.trim();
        form.hidden = true;
        done.hidden = false;
        done.focus();
      } else if (result.status === 400 || result.status === 429) {
        status.textContent = result.message;
      } else {
        document.getElementById("backup-failed").hidden = false;
      }
    });
  }

  // ---- confirm.html
  var confirming = document.getElementById("confirm");
  if (confirming) {
    var again = confirming.querySelector("button");
    var show = function (state) {
      confirming.querySelectorAll("[data-state]").forEach(function (el) { el.hidden = el.dataset.state !== state; });
    };
    var run = async function () {
      show("busy");
      var result = await post("/confirm", { token: location.hash.slice(1) });
      if (result.status === 200) return location.replace(PREFIX + "/welcome");
      show(result.status === 400 ? "expired" : "failed");
    };
    again.addEventListener("click", run);
    run();
  }
})();
