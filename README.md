# gog_free_games

Polls GOG every 30 minutes for free games. Once a day at 17:00 Europe/Berlin, if anything new was found, it creates a Mailjet campaign draft and emails a test copy for review. 30 minutes after the test copy it goes out to subscribers on its own (`server/auto-send.js`); to stop one, cancel the scheduled campaign in Mailjet → Campaigns before then. Set the repository variable `AUTO_SEND` to `off` to go back to drafts that wait for you to send them.

GOG has no fixed giveaway day. Unlike Epic, which drops games every Thursday at 11:00 ET, GOG giveaways land at random and usually last a few days. That is why polling is frequent but email is not.

Built from steam_free_games: same queue, digest, email layout and website, with the Steam parts swapped for GOG.

## Websites

- [Epic Free Games Mail](https://epicfreegamesmail.com): the free Epic Games Store games this week and next, with an email every Thursday. Also [every free Epic game since 2018](https://epicfreegamesmail.com/free-games) and the [Epic mystery games](https://epicfreegamesmail.com/epic-mystery-games).
- [Steam Free Games Mail](https://steamfreegamesmail.com): free Steam games right now, with an email when a paid game goes free. Also the [free Steam games list and history](https://steamfreegamesmail.com/free-games).
- [GOG Free Games Mail](https://gogfreegamesmail.com): free GOG games right now, with an email when a paid game goes free. Also the [free GOG games list and history](https://gogfreegamesmail.com/free-games).
- [Free Games Mail](https://freegamesmail.com): Epic, Steam and GOG in one place. See the [free PC games right now](https://freegamesmail.com/free-games) and [when each store gives games away](https://freegamesmail.com/when-are-games-free).

## What counts as free

Everything is `keep`: claim it and it stays in your GOG library. GOG has no free weekends.

| Source | How it is detected |
| --- | --- |
| Home page giveaway | GOG builds gog.com's home page from its sections API (`sections.gog.com/v1/pages/2f`). A giveaway is one of those sections. Any section whose `sectionType` mentions `GIVEAWAY` is read for GOG product IDs, game links and an end date. |
| 100% discount | The public catalog API (`catalog.gog.com/v1/catalog`) filtered to `price=between:0,0&discounted=eq:true`. Each hit must have had a non-zero base price, so free-to-play games are left out. |

Each find is filled in from GOG's product API (`api.gog.com/products/{id}`, for the description) and the catalog (wide cover image, original price, store link).

## How the schedule works

Two workflows share state through `data/state.json`, committed back to the repo by the runner.

- `check-free-games.yml` runs at :13 and :43 past every hour (`13,43 * * * *`; GitHub delays or drops runs at :00 and :30). Anything new gets appended to `pending`. Games already in `pending` or `seen` are skipped. If a game ends before the next digest, it gets its own urgent draft straight away.
- `draft-digest.yml` turns `pending` into one Mailjet campaign draft for the GOG list, sends a test copy plus a short "Review needed" reminder email to `TEST_RECIPIENT`, then moves those entries into `seen` and empties the queue. If `pending` is empty it does nothing. The draft is scheduled to go out 30 minutes later, and the reminder says when.

GitHub cron is UTC only and scheduled runs often start late, so the digest workflow runs hourly through the evening and `draft-digest.js` makes one draft per day, on the first run at or after 17:00 Europe/Berlin.

Entries in `seen` expire after 45 days, so a game GOG gives away again later is announced again.

## Setup

1. In Mailjet, create a contact list `GOGFreeGamesMail` and add `gogfreegamesmail.com` as a sending domain (SPF, DKIM and ownership records in DNS).
2. The Mailjet subscription widget for that list (`s11r`) is in `docs/index.html`. Its look and wording are edited in Mailjet, not here.
3. Add repository secrets: `MJ_APIKEY_PUBLIC`, `MJ_APIKEY_PRIVATE`.
4. Add repository variables: `MJ_CONTACT_LIST_ID`, `MJ_FROM_EMAIL`, `MJ_FROM_NAME`, `TEST_RECIPIENT`.
5. For local runs, copy `.env.example` to `.env` and fill it in.
6. Point `gogfreegamesmail.com` at GitHub Pages and turn Pages on for the `/docs` folder of `master`.

## The email

`server/email.js` builds the HTML in code. It mirrors the Epic newsletter template, but campaign drafts can't use Mailjet's `var:items` loops, so there's no Mailjet template to maintain. Links carry `utm_source=gfgm&utm_medium=email&utm_campaign=gog_free`.

## Local commands

```bash
npm run check       # poll GOG and update the queue
npm run preview     # write preview.html from the queue, no Mailjet calls, queue untouched
npm run draft       # create the draft only if it is 17:00 in Europe/Berlin
npm run draft:now   # ignore the time gate
```

To check the Mailjet setup at any time, run the **Send GOG test email** workflow (or `node server/send-test.js`). It checks the keys and list ID, then emails a test copy to `TEST_RECIPIENT` only. It creates no draft and sends nothing to the list.

## Website

`docs/` is the static site for gogfreegamesmail.com, served by GitHub Pages from the `/docs` folder of `master`. It mirrors epicfreegamesmail.com and steamfreegamesmail.com: Tailwind, the same layout, and a Mailjet subscription widget.

```bash
npm run site:css    # rebuild docs/styles/output.css after changing classes
npm run site:dev    # serve docs/ at http://localhost:8765 with clean URLs, like GitHub Pages
```

`docs/favicon.svg` is the source of every favicon and app icon; the PNG and ICO files are exported from it.

## Maintenance note

GOG doesn't document the giveaway section, and no giveaway was running when this was built, so `readGiveawaySection` in `server/gog.js` reads it loosely. If a run logs `warning: GOG giveaway section ... found, but no game could be read from it`, that function needs updating for the section's real shape. The 100% discount path uses the public catalog API and is more stable.
