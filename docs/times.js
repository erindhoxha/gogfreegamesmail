// Shows when a free game ends in the visitor's own time zone: "Dec 23, 8 AM PST", or only the day for
// data-local="day". The page itself says it in GMT, which stays if this can't run. Same file in the
// Epic, Steam, GOG and Free Games Mail repos: change all four together. The zone comes from the browser's
// settings; nothing is looked up or sent.
(function () {
  // Browsers only know a zone's short name in the English of its own region: PST in en-US, CET in
  // en-GB, AEDT in en-AU. Zones without one, such as Brazil's, show as "GMT-3".
  var REGIONS = ["en-US", "en-GB", "en-AU", "en-NZ", "en-IN", "en-ZA"];

  function format(date, region, options) {
    var parts = {};
    new Intl.DateTimeFormat(region, options).formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
    return parts;
  }

  function zone(date) {
    var names = REGIONS.map(function (region) { return format(date, region, { timeZoneName: "short" }).timeZoneName; });
    return names.filter(function (name) { return /^[A-Z]{2,5}$/.test(name); })[0] || names[0].replace(/^(GMT|UTC)\+0$/, "GMT");
  }

  // Pages in another language (<html lang="de"> and so on) show it that language's way instead,
  // with the zone as the browser names it there ("MEZ", "GMT+3").
  var lang = document.documentElement.lang;
  [].forEach.call(document.querySelectorAll("time[data-local]"), function (el) {
    try {
      var date = new Date(el.dateTime);
      if (lang && !/^en\b/.test(lang)) {
        var options = el.dataset.local === "day" ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" };
        el.textContent = new Intl.DateTimeFormat(lang, options).format(date);
        return;
      }
      var p = format(date, "en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
      el.textContent = p.month + " " + p.day;
      if (el.dataset.local !== "day") el.textContent += ", " + p.hour + (p.minute === "00" ? "" : ":" + p.minute) + "\u00a0" + p.dayPeriod + "\u00a0" + zone(date);
    } catch (e) {} // keep the time in GMT
  });
})();
