// The Share button on each free game. Same file in the Epic, Steam, GOG and freegamesmail repos: change all four together.
// Phones open their own share menu, with the apps people have (WhatsApp, Instagram, Messenger, Viber...).
// Computers, and browsers inside other apps that have no share menu, get a small window with those four.
// <button data-share="The message" data-url="https://..." aria-label="Share ..." hidden></button>, in a box with position: relative
(function () {
  var buttons = Array.from(document.querySelectorAll("[data-share]"));
  if (!buttons.length) return;
  var phone = matchMedia("(pointer: coarse)").matches;
  var dialog;

  // The apps' logos, as drawn by Simple Icons (simpleicons.org).
  var LOGOS = {
    WhatsApp: "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z",
    Instagram: "M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077",
    Messenger: "M.001 11.639C.001 4.949 5.241 0 12.001 0S24 4.95 24 11.639c0 6.689-5.24 11.638-12 11.638-1.21 0-2.38-.16-3.47-.46a.96.96 0 00-.64.05l-2.39 1.05a.96.96 0 01-1.35-.85l-.07-2.14a.97.97 0 00-.32-.68A11.39 11.389 0 01.002 11.64zm8.32-2.19l-3.52 5.6c-.35.53.32 1.139.82.75l3.79-2.87c.26-.2.6-.2.87 0l2.8 2.1c.84.63 2.04.4 2.6-.48l3.52-5.6c.35-.53-.32-1.13-.82-.75l-3.79 2.87c-.25.2-.6.2-.86 0l-2.8-2.1a1.8 1.8 0 00-2.61.48z",
    Viber: "M11.4 0C9.473.028 5.333.344 3.02 2.467 1.302 4.187.696 6.7.633 9.817.57 12.933.488 18.776 6.12 20.36h.003l-.004 2.416s-.037.977.61 1.177c.777.242 1.234-.5 1.98-1.302.407-.44.972-1.084 1.397-1.58 3.85.326 6.812-.416 7.15-.525.776-.252 5.176-.816 5.892-6.657.74-6.02-.36-9.83-2.34-11.546-.596-.55-3.006-2.3-8.375-2.323 0 0-.395-.025-1.037-.017zm.058 1.693c.545-.004.88.017.88.017 4.542.02 6.717 1.388 7.222 1.846 1.675 1.435 2.53 4.868 1.906 9.897v.002c-.604 4.878-4.174 5.184-4.832 5.395-.28.09-2.882.737-6.153.524 0 0-2.436 2.94-3.197 3.704-.12.12-.26.167-.352.144-.13-.033-.166-.188-.165-.414l.02-4.018c-4.762-1.32-4.485-6.292-4.43-8.895.054-2.604.543-4.738 1.996-6.173 1.96-1.773 5.474-2.018 7.11-2.03zm.38 2.602c-.167 0-.303.135-.304.302 0 .167.133.303.3.305 1.624.01 2.946.537 4.028 1.592 1.073 1.046 1.62 2.468 1.633 4.334.002.167.14.3.307.3.166-.002.3-.138.3-.304-.014-1.984-.618-3.596-1.816-4.764-1.19-1.16-2.692-1.753-4.447-1.765zm-3.96.695c-.19-.032-.4.005-.616.117l-.01.002c-.43.247-.816.562-1.146.932-.002.004-.006.004-.008.008-.267.323-.42.638-.46.948-.008.046-.01.093-.007.14 0 .136.022.27.065.4l.013.01c.135.48.473 1.276 1.205 2.604.42.768.903 1.5 1.446 2.186.27.344.56.673.87.984l.132.132c.31.308.64.6.984.87.686.543 1.418 1.027 2.186 1.447 1.328.733 2.126 1.07 2.604 1.206l.01.014c.13.042.265.064.402.063.046.002.092 0 .138-.008.31-.036.627-.19.948-.46.004 0 .003-.002.008-.005.37-.33.683-.72.93-1.148l.003-.01c.225-.432.15-.842-.18-1.12-.004 0-.698-.58-1.037-.83-.36-.255-.73-.492-1.113-.71-.51-.285-1.032-.106-1.248.174l-.447.564c-.23.283-.657.246-.657.246-3.12-.796-3.955-3.955-3.955-3.955s-.037-.426.248-.656l.563-.448c.277-.215.456-.737.17-1.248-.217-.383-.454-.756-.71-1.115-.25-.34-.826-1.033-.83-1.035-.137-.165-.31-.265-.502-.297zm4.49.88c-.158.002-.29.124-.3.282-.01.167.115.312.282.324 1.16.085 2.017.466 2.645 1.15.63.688.93 1.524.906 2.57-.002.168.13.306.3.31.166.003.305-.13.31-.297.025-1.175-.334-2.193-1.067-2.994-.74-.81-1.777-1.253-3.05-1.346h-.024zm.463 1.63c-.16.002-.29.127-.3.287-.008.167.12.31.288.32.523.028.875.175 1.113.422.24.245.388.62.416 1.164.01.167.15.295.318.287.167-.008.295-.15.287-.317-.03-.644-.215-1.178-.58-1.557-.367-.378-.893-.574-1.52-.607h-.018z",
  };
  var icon = function (paths) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + "</svg>";
  };
  var SHARE = icon('<path d="M12 15V3M7.5 7.5 12 3l4.500 4.500M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>');
  var COPY = icon('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>');
  var DONE = icon('<path d="M4 12.500 9.500 18 20 6.500"/>');
  var CLOSE = icon('<path d="M6 6l12 12M18 6 6 18"/>');

  // Borders and backgrounds are see-through white, so they fit each site's own colours.
  var style = document.createElement("style");
  style.textContent = [
    // In the top right corner of the game, on top of its link.
    ".share-button{position:absolute;z-index:1;top:6px;right:6px;display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:none;color:inherit;opacity:.75;cursor:pointer}",
    ".share-button[hidden]{display:none}",
    ".share-button::after{content:'';position:absolute;inset:-6px}", // easier to tap
    ".share-button:hover{background:rgba(255,255,255,.1);opacity:1}",
    ".share-button svg{width:18px;height:18px}",
    ".share-dialog{box-sizing:border-box;width:min(400px,calc(100vw - 32px));margin:auto;padding:20px;border:1px solid rgba(255,255,255,.14);border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,.5);font-size:14px;line-height:1.5}",
    ".share-dialog::backdrop{background:rgba(0,0,0,.6)}",
    ".share-dialog svg{display:block}",
    ".share-dialog header{display:flex;align-items:center;justify-content:space-between;margin-bottom:18px}",
    ".share-dialog h2{margin:0;color:inherit;font-size:17px;font-weight:700;line-height:1.3}",
    ".share-dialog button{border:0;background:none;color:inherit;font:inherit;cursor:pointer}",
    ".share-close{margin:-8px;padding:8px;border-radius:8px;opacity:.7}",
    ".share-close:hover{background:rgba(255,255,255,.08);opacity:1}",
    ".share-close svg{width:20px;height:20px}",
    ".share-apps{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}",
    ".share-apps a{display:grid;justify-items:center;gap:8px;padding:4px 0;border-radius:10px;color:inherit;font-size:13px;font-weight:500;text-decoration:none}",
    ".share-apps span{display:grid;place-items:center;width:52px;height:52px;border-radius:50%;color:#fff;transition:transform .15s}",
    ".share-apps a:hover span{transform:scale(1.06)}",
    ".share-apps svg{width:26px;height:26px;fill:currentColor}",
    ".share-copy{display:flex;align-items:center;gap:8px;margin-top:20px;padding:6px 6px 6px 12px;border:1px solid rgba(255,255,255,.14);border-radius:10px;background:rgba(0,0,0,.18)}",
    ".share-copy span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.8}",
    ".share-dialog .share-copy button{display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:6px;background:rgba(255,255,255,.1);font-weight:600}",
    ".share-dialog .share-copy button:hover{background:rgba(255,255,255,.18)}",
    ".share-copy svg{width:16px;height:16px}",
    ".share-dialog p{margin:12px 0 0;font-size:13px;opacity:.7}",
    ".share-button:focus-visible,.share-dialog a:focus-visible,.share-dialog button:focus-visible{outline:2px solid currentColor;outline-offset:2px}",
    "@media (prefers-reduced-motion:reduce){.share-apps span{transition:none}}",
  ].join("");
  document.head.append(style);

  // Instagram and Messenger have no link that fills in a message, so it's copied and you paste it.
  function apps(message) {
    var text = encodeURIComponent(message);
    return [
      { name: "WhatsApp", colour: "#25d366", href: "https://wa.me/?text=" + text },
      { name: "Instagram", colour: "linear-gradient(45deg, #f58529, #dd2a7b 50%, #8134af)", href: "https://www.instagram.com/direct/inbox/", paste: true },
      { name: "Messenger", colour: "#0866ff", href: "https://www.facebook.com/messages/", paste: true },
      { name: "Viber", colour: "#7360f2", href: "viber://forward?text=" + text },
    ];
  }

  function open(message) {
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.className = "share-dialog";
      dialog.setAttribute("aria-labelledby", "share-title");
      dialog.style.backgroundColor = getComputedStyle(document.body).backgroundColor;
      dialog.style.color = getComputedStyle(document.querySelector("h1")).color;
      dialog.addEventListener("click", function (event) { if (event.target === dialog) dialog.close(); }); // outside it
      document.body.append(dialog);
    }
    dialog.innerHTML =
      '<header><h2 id="share-title">Share</h2><button type="button" class="share-close" aria-label="Close">' + CLOSE + "</button></header>" +
      '<div class="share-apps">' +
      apps(message).map(function (app) {
        return '<a href="' + app.href + '"' + (app.paste ? " data-paste" : "") + (/^https/.test(app.href) ? ' target="_blank" rel="noopener"' : "") +
          '><span style="background:' + app.colour + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + LOGOS[app.name] + '"/></svg></span>' + app.name + "</a>";
      }).join("") +
      '</div><div class="share-copy"><span></span><button type="button">' + COPY + "<b>Copy</b></button></div>" +
      '<p role="status">On Instagram and Messenger, paste the message into a chat. We copy it for you.</p>';
    dialog.querySelector(".share-copy span").textContent = message;
    var status = dialog.querySelector("p");
    var copyButton = dialog.querySelector(".share-copy button");
    var copy = async function () {
      try {
        await navigator.clipboard.writeText(message);
        copyButton.innerHTML = DONE + "<b>Copied</b>";
        setTimeout(function () { copyButton.innerHTML = COPY + "<b>Copy</b>"; }, 2500);
        return true;
      } catch (err) {
        status.textContent = "Copy this: " + message;
        return false;
      }
    };
    copyButton.addEventListener("click", copy);
    dialog.querySelectorAll("[data-paste]").forEach(function (link) {
      link.addEventListener("click", async function () {
        if (await copy()) status.textContent = "Message copied. Paste it into a chat on " + link.textContent + ".";
      });
    });
    dialog.querySelector(".share-close").addEventListener("click", function () { dialog.close(); });
    dialog.showModal();
  }

  buttons.forEach(function (button) {
    button.classList.add("share-button");
    button.insertAdjacentHTML("afterbegin", SHARE);
    button.hidden = false;
    button.addEventListener("click", async function () {
      if (phone && navigator.share) {
        try {
          return await navigator.share({ text: button.dataset.share, url: button.dataset.url });
        } catch (err) {
          if (err.name === "AbortError") return; // they closed the menu
        }
      }
      open(button.dataset.share + " " + button.dataset.url);
    });
  });
})();
