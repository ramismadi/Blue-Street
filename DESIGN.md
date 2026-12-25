# Blue Street — design & data-feed spec

**Maintained by Claude.** This is the source of truth for how the site looks,
how it is built, and the exact shape of every `data/*.json` feed.
Hercules: read it before touching `data/*.json` or `assets/`; please don't
rewrite it — tell Rami (or note it in COLLAB.md) if something here is wrong.
Collaboration rules and the update schedule live in `COLLAB.md`.

## Product shape
**Five tabs, one question each (Rami, 2026-10-18):** Today (what's the
story?) ·
Currencies (where does each stand? — the currency page carries its bank,
positioning, chapter, Developing threads and "In the news") · News ·
**Learn** (what's moving things underneath, and how does it work? — the
Drivers tab became the Learn hub on 2026-11-17; old `#drivers` and `#engine`
links land on `#learn`) · Calendar. Tab order: Today, Currencies, News,
Learn, Calendar. Every old route still works. The table below lists the views.

A premium, tabbed FX macro desk. Principle: **less text up front, depth on
demand** — every view leads with the takeaway and tucks detail behind a click.

| Tab | Route | Fed by |
|---|---|---|
| Today | `/` (also `#today`) | story (headline), news, currencies |
| Currencies | `#fx`, `#fx/AUD` = currency page, `#fx/OIL` / `#fx/XAU` = gold and oil (header + full read). Old `#story/N` links redirect to chapter N's page (Story view retired 2026-11-09) | `data/score.json` (+ banks, policy, calendar, story joins) |
| Learn (hub) | `#learn` = a short course (Rami, 2026-12-21): the title, "Start with lesson 1", the eight units as one path (tap a unit to open its lessons in place), one search over lessons and the glossary. Nothing is stored about the reader; `#learn/<lesson-id>` or `#learn/<term-id>` = its own page | `data/learn.json`, `data/glossary.json` (driver lessons also `data/engine.json`, `data/score.json`, `data/news.json`, `data/cot.json`, `data/calendar.json`) |
| Learn: Positioning board | `#positioning`, `#positioning/EUR` = open that market | `data/cot.json` (Claude's weekly job) |
| Calendar | `#calendar` | `data/calendar.json` (+ banks.json join for the next rate decisions; plain lines from `words.json` → `calendar`) |
| News | `#news`, `#news/JPY` = filtered to a market, `#article/<id>` = one story's own page (old `#flash` / `#wire` links redirect here) | `data/news.json` (Claude's job; the News read gathers its own headlines). The Developing strip was removed 2026-10-18; `data/latest.json` now only feeds the editions' "What changed". |
| About & help (not a tab) | `#about`, `#about/<page>`: about, method, guide, faq, schedule, sources, new, privacy (contact, feedback kept but not linked) | static pages in index.html (Claude's words); reached from the footer on every page, the ? help button in the masthead (computers and tablets, opens the guide) and, on phones, the settings sheet (Rami, 2026-11-09). **Grouped (Rami, 2026-12-12):** About Blue Street (what it is, how the scores work, what's new), Help (start here: the help page with search, task tiles, the five tabs and the marks; questions and answers in three groups with a filter; update schedule; sources), Fine print (privacy & disclaimer); the same three groups in the footer. On phones the list folds into a page picker (`#info-picker`) that closes after each pick. Contact and Feedback stay out of the menus until they work. Short first layer, full text behind a tap (see "Light and easy to scan"). `schedule` draws today's editions on a day line in CT with the reader's own time and the next edition (`drawSchedule`, uses `nextEdition`). Each page names its browser tab (`INFO_TITLES`). Keep `method` in step with how the score is computed, `schedule` and `guide` with the site, and add a line to `new` for notable site changes. |

- **Today** (Rami, 2026-11-09, round 2). Top to bottom:
  1. **Today's read**, the big centred serif headline, whole (one
     newspaper headline, nothing cut), no link, no divider. Words rise in on load;
     it blurs and lifts away as you scroll (`--p` on `#t-hero`, set in
     `updateScroll`). Shorter than a full screen so Top headlines peeks in.
  2. **Top headlines**, a side-scrolling row: up to 10 `news.json` items, by
     impact then newest (items from the last 36h when there are 4+, else the
     whole feed). Each tile: bias tags for up to 3 markets it moves, the
     headline, source · time. Tap = that story opened on News.
  3. **By currency**, a side-scrolling row of mini cards, one per chapter:
     flag + name, the lean mark top right, one line of the `teaser`
     (quiet chapters say so), and "See more →" at the bottom so it reads as
     tappable. Tap anywhere = that currency's page.
  4. **Currency strength**, a side-scrolling row: one speedometer per
     currency, strongest to weakest. Same score as the strength board (sum of
     the seven pillar scores) on a fixed −7…+7 dial, so a needle means the
     same thing every edition; the arc fills green/red from the middle out.
     Tap = that currency's page. A short scroll down on phones is fine.
  Rows swipe on touch and snap to tiles; on mouse screens ‹ › buttons sit
  beside the row title (hidden when the row fits). Code: `renderEdition`,
  `renderTodayNews`, `renderMiniCards`, `renderGauges` / `gaugeSvg`,
  `initStrips` in app.js; `.t-*`, `.mini-card` in style.css.
- **Currencies** (Rami, 2026-11-09): **Today by currency**, then the pair
  picker, then the **strength board as a side-scrolling row** of tiles (rank,
  flag + code, score and change, name, the bar, the summary). The picker's
  sentence and choices (`#picker-dock`) are `position: sticky; bottom` (the
  section is `display: contents` so it can stick across the page): docked
  above the fold — over the phone tab bar — until scrolled to. Once both
  blanks are filled, `pickerToTop` scrolls it smoothly to just under the
  masthead with the pairs below (and settles once the masthead compacts). Today by currency is the full chapter
  cards (flag + title, lean mark, `teaser`, top 3 headlines, "More on … →"),
  unchanged in design, at full size in a side-scrolling row (`#fx-cards`,
  `renderCcyCards`). Quiet chapters fold into the "Quiet today" line under
  the row. Rami's favourite tile: don't shrink or trim it.
- **Currency hub** (Rami, 2026-11-09, round 3; replaces the old two-column
  currency page). `#fx/<CCY>` is a dashboard for that currency, and the rest
  of the Currencies page steps aside while it's open (`#view-fx.hub-on`).
  Top to bottom (`renderFxDetail`):
  1. **Header:** flag and name (no board rank, Rami 2026-11-09), one plain
     line (the currency `summary`, else the chapter `teaser`), and the
     speedometer with the score — just the score (Rami, 2026-11-09); "How
     it's scored" under it opens the breakdown: each pillar's +1 / −1 / 0
     (Supports / Weighs / Not moving it) adding up to the score (`scoreParts`).
  2. **At a glance**, a side-scrolling row of metric tiles: the central bank
     (rate, hawkish/neutral/dovish pill, next decision), the next
     high-impact event with a live countdown, hedge-fund positioning in
     words, data beats vs misses with the dots, and the score trend.
  3. **<Currency> in the news:** the same photo headline tiles as Today,
     filtered to this currency, newest first (right under At a glance, Rami
     2026-11-09).
  4. **Central bank** (`bankSection`; Rami, 2026-11-09 — the Central banks
     page in Drivers is retired and `#banks` lands on Currencies): name and
     stance pill, then interest rate, last move, next decision (days to go)
     and what markets expect; the plain `summary`; "What's driving it"
     (`why`), "What to watch" (`watch`) and Sources each behind a tap. Herc's
     number-heavy `detail` never shows (`plainText` guard).
  5. **What's moving it:** all seven pillars as tiles (Supports / Weighs /
     Neutral + its one-line note), mirroring the Macro engine's By currency
     (Rami, 2026-11-09): the pillars moving it first, in engine order, then
     the neutral ones after, flat and grey.
  6. **The full read** (`chapterRead`, what used to be the Story chapter):
     the labelled narrative, then Details, the scenarios and Sources, each
     behind a tap. The Story chapter view is retired.
  7. **Pairs to watch:** the top three pairs with an edge for a bullish and
     a bearish view; a tap presets the pair picker. Evidence, not a call.
  Gold and oil (`#fx/XAU`, `#fx/OIL`, `renderMarketDetail`): header with the
  lean, the news row and the full read. **No raw data on the hub:** a note,
  summary or `priced` line that reads like Herc's shorthand (long, more than
  8 digits, or any of `; ( ) + ~ → |`, i.e. words.json is behind) is left out
  and a plain fallback line stands in (`plainNote`).
- **Prose first, site-wide:** narrative leads; figures sit in a "Details"
  drawer (tap to open) — story `numbers`, engine `figure` + sources, bank
  rate definition / last move / sources, the currency score table.
  `prefers-reduced-motion` gets a plain, fully visible page.
- The masthead wordmark is lettered like the sign — big "BLUE" with a small raised "ST" (Inter 800), beside the symbol; it shows on phones too. The wordmark and the Today tab go to the clean site URL (no hash).
- **Logo home (Rami, 2026-11-13):** `assets/brand/` holds the latest version of every logo (sign, symbol, banner lockup, wordmark; ivory and blue). It's the only source: `tools/brand-build.py` builds those files and exports the icons and `og.png`. Change the logo there, run the script, then bump the version. The sign's "ST" sits clear of the E (x=343). See `assets/brand/README.md`.
- **Brand (Rami, 2026-10-19):** one colour, **#0A84FF** (the MT5 profit blue; CSS `--brand`, the same in every theme), with ivory **#f6f2ea**. A two-piece family sharing one geometry (512 viewBox: post `x92 y88 w30 h336 rx15`, arrow `M108 150 H384 L438 210 L384 270 H108 Z`, 14px round-join stroke):
  - **Sign** (full logo) = post + arrow + "BLUE" with raised "ST" (Inter 800). Used where the name can be read: home-screen app icon (`icon-512/192`, `apple-touch-icon`: ivory sign on a blue tile), link previews (`assets/og.png`, 1200×630, og/twitter meta), the loading splash (`#splash`, hidden by app.js once the edition renders, 350 ms–2.5 s).
  - **Symbol** = the same post + arrow, no lettering. Used where it's tiny or the name sits beside it: browser tab (`favicon.png`, blue tile), masthead (ivory, before the BLUE STREET wordmark), top of the side menu (brand blue).
  - Colour flips with the background so the mark always contrasts: ivory on blue/navy, blue on ivory.
- **Side menu (optional, Rami 2026-10-18):** the masthead's panel button moves
  the sections from the top bar into a left side menu (same five + Drivers'
  three sections + Learn, with the badges mirrored). Wide screens: a fixed
  rail that collapses to icons; narrow screens: a drawer that slides in from
  that button. "Tabs on top" puts it back. Saved per browser in localStorage
  `bluestreet-nav` (top|side) and `bluestreet-nav-collapsed`; applied before first
  paint. Built in app.js (`NAV_ITEMS`) — a new tab needs an entry there too.
- **Loose ends, round 1 (Rami, 2026-11-16):** the masthead and Today's read
  name the edition on screen and its age (`editionName` / `stampEdition`, from
  `engine.json` `updated` read in Chicago time: London open before 5 AM, New
  York open before noon, New York close after, one Weekend edition); the
  masthead clock is the reader's local time; the browser tab is titled per
  page (`pageTitle`); the News source filter lists one entry per publisher
  (`srcKey`: wire stories carried elsewhere file under the wire); a Learn term
  with no explainer shows just its definition (plain words or nothing); the
  Calendar's fallback figures run through `plainFig`.
- **Loose ends, round 2 (Rami, 2026-11-16):** Today's read shows when the
  next edition is due (`nextEdition`, the Chicago schedule turned into the
  reader's local time). An edition lands before its time, so a slot the
  edition on screen already filled (published up to 90 minutes before it) is
  skipped: at 8:15 with the New York open out, it says 4:00 PM (fix, 2026-11-17). A "Since your last visit" line was tried and removed
  the same night (Rami: not wanted; don't bring it back). On phones no text
  is under 11px and footer links, source chips and "more" links are tall
  enough to tap.
- **Stories with no picture (Rami, 2026-11-17):** never the currency's name in
  big letters. The tile shows a line drawing picked from what the story is
  about (`newsArtKind` reads the headline, then the pillar; `NEWS_ART` holds
  nine drawings: central banks, growth, prices, oil, gold, world, trade,
  government, markets) on a pale wash with the topic named small. On the
  story's own page there is no figure at all.
- **Learn** (`#learn`, a short course; Rami, 2026-12-21, built in steps).
  Strictly learning: the hub reads nothing from today's market. Bite-size
  lessons, pictures that teach by moving. **No progress tracking, streaks,
  points or stored answers:** nothing about the reader is kept (no
  localStorage, cookies or anything else; which units are open lives in
  memory only). No subtitle, blurb, caption or status line under any heading
  or box. Labels must make sense to a first-time visitor.
  - **Hub** (`renderLearnHub`): "Learn" alone; "Start with lesson 1"
    (`#learn-start`, the first written lesson in course order); the eight
    units as stops on one winding path (`#learn-map` > `#learn-units`, see
    "Alive hub" below), each a button that opens the unit's lessons in
    place as numbered stones (lessons not written yet are dashed and not
    links); one search box at the bottom
    (`#learn-q`, `initLearnSearch`) over the written lessons' text and the
    glossary, up to 10 hits tagged Lesson or Word.
  - **Units** live in `learn.json` `units`: `{n, title, lessons: [{id} |
    {id, title, coming: true}]}`. Course order (`courseOrder`) is every
    written lesson in unit order; `paths` stay for the driver pages' "other
    drivers" row.
  - **Lessons** (`renderLesson`) read as one continuous scroll: kicker
    "Unit N · unit title · M min read", the title, the lead, then each section
    as a step (`.ls-step`) that fades and rises in as it scrolls into view
    (`revealSteps`, IntersectionObserver, once). At the end, "Next lesson"
    with the next title in course order (`nextLessonCard`); tapping it slides
    the next lesson in from the right (`slideLessonIn`). Lesson text is
    word for word. Driver lessons keep their hub layout, but How it works
    (the sections, as steps) now sits right under the header, above Today
    (the `engine.json` read), and they end with Next lesson too.
  - **Alive hub (Rami, 2026-12-21).** Ideas from Duolingo (a winding path of round stops) and Khan (a
    picture per unit). Stops zigzag by `--zz` (classes `z0/z1/z2`, pattern
    0,1,2,1). `unitIcon(n)` draws each unit's small picture (seesaw, dial,
    bars, umbrella, barrel, curve, stack, pieces); its WAAPI loops play only
    while the stop is on screen (`unitIO`), and each stop pops in the first
    time it appears. `drawHubPath` lays an SVG curve (`.lc-line`) through the
    stop centres (redrawn by a ResizeObserver as units open); the blue line
    draws itself as the reader scrolls and lights (`.lit`) each stop it
    reaches. Nothing is stored. Reduced motion: no loops, the line fully
    drawn, every stop lit. Lesson stills as thumbnails were tried and read as
    clutter, so lessons are numbered stones.
  - **Art direction for pictures (Rami, 2026-12-21; pilot: `money-flow`,
    `tug`).** A picture is part of the lesson, not a figure in a box
    (`.scene.art`: no frame, on the text's left edge). Labels sit on the
    thing they name. Motion tells the story in order: the cause first, then
    the effect, then what it means, one beat at a time; nothing moves for
    decoration; things have weight (coins arc and land, the rope strains and
    settles); the last frame holds. One button works both ways (tap again
    to undo). Pinned for later: touching the picture itself (dragging a
    rate, tapping a side) needs its own design work first.
  - **All pictures in the art style (2026-12-21).** Every scene-kit
    figure is `.scene.art` (no frame). Redrawn: `yearly-pace` (a staircase
    of quarters across the year, ghost steps showing where a yearly pace
    goes); `core` tiles sized to their words; `revision` and `core` wait
    for the cause to finish before the effect. Nine lessons written the
    same day, each with a new picture: `pair-price` (always-a-pair: one
    euro against a stack of ten-cent coins), `shelter` (safe-havens: a
    cloud rolls in, money hops into the shelter), `unwind`
    (when-bets-unwind: bets fall like dominoes, the price jumps), `oil`
    (what-moves-oil: money goes into and out of one world-market barrel),
    `gold` (what-moves-gold: a balloon, with the interest given up as its
    ballast), `futures`
    (futures-basics: a price agreed today against where the market ends),
    `curve` (the-futures-curve: contracts reprice into a shape), `odds`
    (reading-market-pricing: news lands, the bar of chances shifts),
    `full-picture` (seven drivers pull, one comes into focus). No lesson
    is marked coming any more.
  - **Centred (Rami, 2026-12-21).** The whole of Learn runs down the
    middle. Main page: title, start button, the winding path with each
    unit's name under its stop (bigger stops at 900px and up), search. No
    side drawings: a ball run beside the path was tried and dropped as
    distracting and unclear to a first-time visitor. Lessons (`.lesson`,
    `lessonHead`, `lessonSteps`) carry the path on: the unit's stop (the
    driver's own icon in driver lessons), title, dots, lead, then each
    step centred with its picture under it, joined by a dotted line that
    turns blue as the step arrives. Driver lessons use the same head and
    steps; their folded market detail stays left-aligned.
  - **Second pass on the pictures (2026-12-21).** Each picture should be
    one idea a reader would remember. Redrawn that way: `three-numbers` (a
    high-jump bar), `revision` (stacked blocks that drop), `rate-gap`
    (magnets), `ripple` (a stone in a pond), `hawk-dove` (birds on a wire),
    `vote` (nine people with cards), `pmi` (ten factories and a number
    line), `priced-in` (a box opens: two coins expected, the surprise is
    the coin over or missing), `thermostat` (a pot, a flame, a knob),
    `targets` (bullseyes and hammocks), `core` (food and energy will not
    sit still in the basket), `base-effect` (the big month falls off a
    belt), `jobs-mixed` (a stool with two short legs), `timeline` (surveys
    and jobs by post, GDP by snail).
  - **Between lessons without scrolling (Rami, 2026-12-21).** On a touch
    screen, swipe left for the next lesson in course order and right for the
    one before (`initLessonSwipe`; the page follows the finger, then slides
    out; swipes that start at the screen edge or inside a sideways-scrolling
    row are left alone). On a desktop (fine pointer, 900px+), round arrows
    sit beside the lesson, mid-screen (`syncLessonArrows`; hovering shows
    the lesson's title), and the left and right arrow keys do the same. No
    drawing sits on the hub: pictures belong to their lessons.
  - **Never a dead end, never lost (Rami, 2026-12-21, step 2).** Every
    lesson ends in a card: "Next lesson" (or "Next: Unit N, title" when the
    unit changes), and the last written lesson's card leads "Back to the
    course" with its unit open. A dot strip above each lesson shows where it
    sits in its unit ("Lesson 2 of 3", each written lesson's dot a link,
    unwritten ones dashed; `courseStrip`). "← Learn" reopens the unit you
    were in and scrolls to it. Tapping any link in a lesson that leaves it
    (a currency, a story, the calendar, a lesson out of order, a glossary
    page) shows a floating "Back to your lesson" pill on the page you land
    on (`syncReturnPill`); it returns you to the same scroll spot, and × closes
    it. All of this is held in memory only; a reload forgets it.
  - **Driver lessons in the course:** header, How it works (as steps, with
    pictures), Today, Examples, then Next lesson. Everything about today's
    markets (At a glance, the news, By currency, this week's positioning,
    Coming up, the other drivers, Keep learning) is folded under Next lesson
    in "<driver> in today's markets" (`.drv-more`, closed), so the course
    reads straight through.
  - **Scenes** (`SCENES`, mounted by `mountScene`): small SVG pictures that
    teach by moving; a section with `"scene": "<id>"` shows one under its
    text. Each plays while on screen and pauses off it. First one:
    `money-flow` in what-moves-a-currency (two pools of money, A and B,
    joined by a channel; "Raise rates in B" sends money A → B, lifts B's
    rate label and swings the needle for the price of B's money; "Reset"
    puts it back). Illustration only, no real prices.
  - **Motion:** CSS transitions and the Web Animations API only, no
    libraries. Under `prefers-reduced-motion` nothing moves: steps are
    simply there and a scene's buttons jump straight to the end state.
    Touch targets at least 44px; works at 320px.
  - **The map** (`renderLearnMap` and its helpers, built 2026-12-21) is off
    the hub and not called; kept, without its score labels, for Unit 8.
  - Later steps (own branches, each after Rami's yes): questions (two
    one-tap questions per lesson, a five-question check per unit, nothing
    saved; Rami, 2026-12-21: not yet); the new lessons and pictures for
    units 4-7; Unit 8 (the map drawn one driver at a time, past-move
    stories).
  Lessons live in `data/learn.json` (Claude's words): `paths` (The seven
  drivers, The basics, The releases that matter, Central banks, Reading Blue
  Street; each with `title`, optional `short`, `blurb`) list lesson ids; each
  lesson has `title`, `minutes`, `lead`, `sections` (`h`, `p`, optional
  `scene`), optional
  `live` (`{"type":"driver","key":"policy"}` makes it a driver hub;
  `{"type":"calendar","match":"CPI"}` shows the next and last matching
  release) and `see` links. `#learn/<lesson-id>` opens a lesson; the glossary
  still feeds the dotted underlines. **Driver hubs (2026-12-08):** a lesson with a
  `driver` live spec opens as a hub laid out like a currency hub: header
  (meaning), How it works (the lesson sections, as steps), Today (today's
  read), At a glance (weight in the score, helps most, hurts most, tally
  across the eight, next big event), its news, By currency (eight tiles into
  `#fx/<CCY>`), Examples, Coming up (calendar categories per driver), the
  other drivers, Keep learning, Next lesson. Driver lessons add `examples` (`when`, `ccys`, `title`,
  `text`, `lesson`: recent or major cases only, each a dated past event),
  `related` (lesson ids) and `terms` (glossary terms).
  Mechanics only, never direction; no figures that go
  stale.
- **Shorter currency pages on phones (Rami, 2026-11-17):** under 760px the
  seven factor tiles swipe sideways as a row, and The full read opens clipped
  with a "Read the full story" button (`.hub-read.clip`). Desktop unchanged.
  Each currency page also has **Score over time** (`scoreChart`): a stepped
  line of the score history with one plain sentence above it.
- No live price widgets (Rami removed them). Price levels appear only in the
  narrative data.

- **No subtitle lines under page titles** (Rami, 2026-10-19): Currencies, Drivers' three sections, News, Calendar and Learn show just the title. (The positioning "as of / next report" line went with it.)
- **Pair picker** (Rami, 2026-11-09): black and white only, no red or green. A small "Pick a direction and a currency" line, then the sentence "I'm [Bullish] / [Bearish] on ____": the two direction buttons sit inside the sentence (outlined; the picked one fills solid ink, the other fades and dashes), and the currency blank is underlined and fills with the flag and code. The currency buttons (with flags) sit under it, outlined until picked, then solid ink (light on dark at night). It starts blank every visit (no remembered pick); the pairs appear only once a side and a currency are chosen (Rami, 2026-10-27).

- **No overflow, ever** (Rami, 2026-10-19): nothing may run past the screen edge or the page scroll sideways. The overflow guard at the end of style.css wraps long values and lets grid/flex children shrink; `html, body` clip as a last resort. **Run `tools/overflow-check.py` before shipping any layout change** — it loads every page at 320–768px (calendar fully expanded) and lists anything that spills.

## AI link (Rami, 2026-11-16)
`ai/` holds the framework for connecting a reader's own AI to Blue Street:
`ai/mcp/server.mjs` (a read-only MCP connector, no dependencies, six tools)
and `llms.txt` at the site root (a guide for any AI reading the site). It
reads the site's own data files, so there is nothing extra to publish. Same
rules as the site: plain words or nothing, evidence not calls. If a data
file's shape changes, update the connector and run the test in
`ai/README.md`. A hosted, login-only version comes with the paid step.

## Build & deploy
- Plain static files, relative paths only (site lives under `/Blue-Street/`).
  No build step, no backend. All DOM is built with `textContent` — never
  inject HTML from data.
- **Cache-busting:** `index.html` loads `assets/style.css?v=N` and
  `assets/app.js?v=N`, and `ASSET_VERSION` at the top of `app.js` must equal
  N. **Bump all three whenever index.html, style.css or app.js changes.** On load, app.js
  re-fetches index.html and reloads once if it sees a newer N — this is how
  cached pages and home-screen installs heal themselves.
- **Live data while open:** every 5 min (while visible) and on returning to
  the page, app.js re-fetches the `data/*.json` files it rendered and
  compares them. Changed and the reader was away 10+ min → reload; changed
  mid-read → a "New update · tap to refresh" pill. Nothing for the scheduled
  jobs to do — just push the files as usual.
- Only http(s) URLs become links; they open in a new tab with
  `rel="noopener noreferrer"`.

## Look
- **Default theme: Blue Street** (`blue`, dark pair `night`; Rami 2026-10-19) — brand blue #0a84ff as the accent and a solid blue masthead, on the ivory page; listed first in the colorways.
- **Night, new look (Rami, 2026-10-21):** the dark mode for Blue Street is now graphite (`#0b0c0f` page, `#14161b` / `#1b1e25` surfaces, `#262a33` lines) with brand blue as the only accent, and a graphite masthead with a hairline under it (the blue slab stays on the light theme). The id stays `night`, so saved choices keep working.
- **Status bar — tried and reverted (Rami, 2026-10-21):** making the iPhone home-screen status bar see-through (`black-translucent` + `viewport-fit=cover` + masthead padding by `env(safe-area-inset-top)`) washed the top of the masthead out with a pale fade. Back to `default`. Don't retry without a way to test on an iPhone.
- **Retired colorways (Rami, 2026-10-21):** Black & champagne (pearl, onyx), Green & sand (sage, forest), Burgundy, rosé & gold (claret, velvet) and Navy, ivory & brass (ivory, ink) are gone. Anyone who saved one lands on Blue Street. The tokens that were on `:root` for Ivory stay there only as the base set every theme overrides; there is no `ivory` theme any more.
- **No gold trim on Blue Street / Night** (Rami, 2026-10-19): `--gold` is remapped to blue in those two themes, so kickers, labels, callout rules and the tab underline are brand blue. Gold survives only as the *mixed* signal via `--mixed`/`--mixed-wash` (news lean tags, thesis "mixed"). Central-bank bias there is one blue scale: Hawkish = solid blue, Dovish = pale blue, Neutral = grey. Other themes keep their gold.
- **Look controls live in the side menu** (Rami, 2026-10-19): light/dark and the colorway swatches sit at the bottom of the side menu / phone drawer; the masthead's own sun-moon and colorway buttons are hidden. On phones the masthead's menu button always opens the drawer (any layout), which frees the bar for the SYD/TYO/LDN/NYC session chips; under 440px the wordmark hides and the symbol carries the brand.
- Themes are token sets on `<html data-theme="…">` (plus `data-mode` =
  light|dark). There is **one colorway, a light + dark pair**:
  | Colorway | Light | Dark |
  |---|---|---|
  | Blue Street blue & ivory | **blue** | **night** |
  The side menu has the light/dark switch, an Apple-style toggle (Rami, 2026-10-21) labelled "Dark mode", brand blue when on (`.sn-mode`, `role="switch"`). The colorway swatches are built
  only when `COLORWAYS` has two or more entries, so with one there is nothing to pick. The choice is
  saved per reader (localStorage `bluestreet-theme`); retired themes (ivory,
  ink, sage, forest, claret, velvet, pearl, onyx, alpine, porcelain, harbor, dusk, …) fall
  back to Blue Street. To add a colorway, add both
  `[data-theme]` blocks in style.css, both entries in `THEMES`, and the pair in
  `COLORWAYS` in app.js (and the theme ids to the pre-paint regexes and `MAST`
  in index.html). Every theme defines the same tokens; never hard-code hex in
  component rules.
- Fonts: serif (Source Serif 4 → Georgia) for headlines and ledes; system sans
  for UI/body; monospace only for tabular numerals.
- Flags: `assets/flags/<us|eu|gb|jp|ch|ca|au|nz|xau|oil>.svg` (hand-drawn 4:3 SVGs; gold and oil are icons), placed with `flagEl(code)` in app.js. On the News chips, bias tags, news read, Developing thread tags, the Today rows and the currency cards. Emoji flags aren't used — Windows shows them as letters.
- **Phone tab bar gesture** (Rami, 2026-11-09; `initTabSwipe`, phones only): the selected pill is one element (`.tab-pill`) that slides between tabs. Press a tab and slide: the bar swells a little (`.tb-press`), the pill follows the finger, the tab under it lifts, and past either end the pill eases out and the bar stretches up to 2% toward the pull (`--tb-sx`, `--tb-tx` keep the far edge put); letting go opens that tab. A plain tap is still a tap (the pointer is only captured once the finger moves 8px). Links get `draggable=false` and no long-press menu so the slide isn't cancelled. Reduced motion: no swell or springs.
- Session chips (masthead): SYD 07–16, TYO 09–18, LDN 08–17, NYC 08–17, each
  in its own city's local time (DST-correct), Mon–Fri, and only while the FX
  week is open (Sun 17:00 → Fri 17:00 New York). Holidays not modelled.

### Light and easy to scan (Rami, 2026-12-12)

A guide for pages being reworked (About & help now; Learn and the Calendar
next), not a rule to rewrite the rest. The site's look, fonts and existing
explanations stay as they are; Rami likes them.

- Glanceable first: a short line, number or tile says the point; the full
  explanation sits one tap away (a details/"More" fold), in its existing words.
- Design carries scanning as much as writing: clear headings, one even
  spacing rhythm, a reading path that flows down the page with no hard stops
  (no walls of boxes, no dead-end blocks, no jarring dividers).
- When in doubt, keep the voice and move text behind a tap rather than cut it.

## Writing data for this design
`fx` (story) and `read` (engine) are what people see first — short, punchy
one-liners. Depth goes in `numbers`, `meaning`, scenarios, `why`.
Never guess or fabricate a number, date or URL; leave it `null` and it renders
gracefully. Link the specific article / series page / release, not a homepage,
and check its published date matches the event.

### Sources (all feeds)
Any `sources` field is an array of `{"label", "url"}` (plain strings also
work). Engine rows and story chapters may instead use `"source"` (string) +
`"source_url"`. Wire items may add `"url"` to link the headline.

### `data/story.json`
```
{"date":"YYYY-MM-DD","headline":"...",
 "chapters":[{"title","teaser","fx","meaning","numbers":[],
   "scenarios":{"base","bull","bear"},"sources":[]}]}
```
- `headline` — **Today's read: one newspaper headline, 8–14 words** (Rami, 2026-12-21): present tense, no date, no parentheses, no full stop. Rules and examples in `COLLAB.md` → "Today's read is one newspaper headline"; `tools/data-check.cjs` lists any that break them.
- `teaser` — **the currency card (Currencies → Today by currency): 1–3 sentences, ~50 words max**, the delta only (Rami, 2026-10-19). The card shows at most three sentences / ~60 words; "Read the chapter →" opens the full chapter for anyone who wants more.
- `meaning` (+ `fx`) — the narrative. Section labels `The story so far:`,
  `What changed:`, `What it means:` (in `meaning`) and `What's next:` (in
  `fx`) become headed sections in each currency page's full read, in that order (Rami,
  2026-10-20). Older editions' `Thread:` shows as "The story so far" and
  `What to watch:` as "What's next". Unlabelled `fx` renders as the old
  "What it means for FX" callout. Every chapter must read cold for someone
  who has been away a week (see COLLAB.md → "Written for someone who's been
  away").
- `numbers` — 3–4 crisp figures for the Details drawer, never paragraphs.
- `quiet` (optional boolean, Hercules) — true only when the chapter has no
  real delta since the previous edition. Today by currency folds quiet chapters into one
  line; never set it to skip writing a chapter.

### `data/engine.json`
```
{"updated":"<ISO-8601>","rows":[{"id","title","figure","read","sources":[]}]}
```
**`read` = the meaning, not the data** (Rami, 2026-10-19): 2–3 short plain-English sentences — what's happening and what it means for currencies — with as few numbers as possible (round ones if any). The page shows at most 3 sentences / ~70 words.
Under the read (Rami, 2026-11-09; replaces the Details drawer that showed `figure`): **By currency** — every currency this pillar supports or weighs on this edition (the board's scores), each with its plain one-line driver note, then "Not moving: …" — and **Sources**, each behind a tap (`pillarByCurrency`). `figure` is no longer shown on the site.
Row ids: `policy`, `growth`, `inflation`, `risk`, `tot`, `positioning`,
`fiscal`. Any number of rows works — the grid balances itself and the
"N pillars" label counts them.

### `data/pillars.json` — "What is this?" explainers (no longer shown since 2026-11-17; the driver lessons replaced them)
```
{"pillars":{"<engine row id>":{"title","body","live"}}}
```
`body` = what it is + how it moves currencies (static). `live` = one current
example — refresh it when conditions change. A pillar without an entry simply
has no "What is this?" button.

### `data/currencies.json` — deleted 2026-11-17 (Hercules' hand-scored board)
**Removed from the repo (still in git history).** Since 2026-11-17 the strength board, gauges,
breakdown, pair picker and score chart read `data/score.json` (below).
Hercules stopped writing it. The old shape, for reference:
```
{"updated":"<ISO-8601>","as_of":"YYYY-MM-DD",   // edition date
 "method":"Score = sum of pillar scores (-1 / 0 / +1) ...",
 "currencies":[{"ccy":"AUD","name":"Australian dollar","bank":"rba",
   "chapter":3|null,                 // story chapter behind this currency
   "summary":"one line — why it sits where it does",
   "drivers":{"policy":{"score":1,"note":"RBA hiked +25bp Sep 29 to 4.60%"},
              "risk":{"score":-1,"note":"Risk-off tilt — AUD soft"}, ...}}],
 "history":[{"date":"YYYY-MM-DD","scores":{"USD":3,"EUR":-2,...}}],
 "pairs":{}}                         // reserved: per-pair notes / typical range
```
- Pillar keys match the engine: `policy`, `growth`, `inflation`, `risk`,
  `tot`, `positioning`, `fiscal`. Omit a pillar (or score 0) when it isn't a
  driver; every non-zero score needs a one-line `note`.
- **`rates` ("Rate gap", added 2026-10-28):** an eighth pillar, same −1/0/+1
  weight as the rest. The site adds it to the board only once any currency has
  `drivers.rates`; until then it stays at seven. Hercules computes it from
  `rates.json` (rule in `COLLAB.md`: 2-year yield vs the median of the eight,
  plus its 1-month change vs the median, capped ±1) and includes it in `history`.
  It measures what `policy` doesn't: where market yields sit and which way they move.
- The site computes the score (sum of drivers), ranks the board, and builds
  the pair picker: for "bullish X" each counterpart Y is ranked by
  `score(X) − score(Y)` (Best ≥ 2, Good 1, No edge 0, Avoid < 0), shown in
  market convention (EUR > GBP > AUD > NZD > USD > CAD > CHF > JPY), with
  carry from `banks.json` rates and high-impact events in the next 14 days
  from `calendar.json`. Carry is the headline-rate gap from the side you'd hold
  ("interest +0.85% a year (you earn / you pay)"); a range uses its **upper
  bound**, the Bloomberg convention (Fed 3.75–4.00% → 4.00). When `rates.json`
  exists the line adds "rate gap widening your way / narrowing against you /
  steady over a month" (1-month change in the two 2-year yields, ±0.10 points
  to count), and a pair whose score leans one way while the rates cut the other
  says "rates work against this one".
- **Daily (2 a.m. edition):** rewrite `drivers`/`summary` from that morning's
  engine reads and banks, set `as_of`, and **append** one
  `{"date","scores"}` snapshot to `history` (keep ~60 days). History is what
  draws each currency's trend line and the ▲/▼ change on the board — never
  rewrite past entries.
- Scoring is v1 on purpose (Rami + Claude will refine weights/pillars over
  time); keep the method string accurate if it changes.

### `data/rates.json` — yields (Claude; built by a GitHub Action since 2026-11-16)
`tools/rates-build.cjs` builds this file from official sources in
`.github/workflows/rates.yml`, three times a day ahead of the editions. No one
writes it by hand.
- `yields` (daily, read by the site and the AI connector): USD (Federal Reserve
  via FRED), EUR (ECB euro-area AAA curve), JPY (Ministry of Finance), CAD (Bank
  of Canada), AUD (Reserve Bank of Australia), GBP (Bank of England spot curve,
  from its daily spreadsheets; added 2026-11-17). If a source fails, the
  last good reading is kept while it is at most 9 days old (2026-12-08: a
  one-off ECB failure dropped EUR, which moved the median of the eight and
  shifted most scores by 0.8). The "too few sources" guard counts fresh
  readings only.
- `monthly` (not read by the site): CHF from the Swiss National Bank (cube
  `rendeiduebd`). Daily figures, but published once a month, so they serve
  where the yield stands, never this month's direction.
- `history`: the last ~130 GBP readings, because the Bank of England's
  current-month file only covers this month. The first run fills it from the
  Bank's yearly file.
- **No NZD:** the Reserve Bank of New Zealand's site refuses automated
  requests, and that is respected. Its pairs show the headline-rate gap alone.
```
{"updated":"<ISO-8601>","as_of":"YYYY-MM-DD",
 "yields":{"USD":{"y2":4.72,"chg_1w":0.05,"chg_1m":0.20,"chg_3m":0.40,"source":"label","as_of":"YYYY-MM-DD"}},
 "monthly":{"CHF":{...same shape...}},
 "history":{"GBP":[["YYYY-MM-DD",4.21], ...]}}
```
- `y2` in percent; `chg_*` in percentage points. Every number has a source label.
- The site reads `yields[ccy].y2` and `chg_1m` for the picker's rate-gap line.
  No file renders gracefully: the picker shows only today's headline-rate gap.

### `data/score.json` — the currency score (Claude; script; on the site since 2026-11-17; named `score-v2.json` until then)
Built by `tools/score-build.cjs` in the Rates workflow (three times a day, and
whenever Hercules pushes `calendar.json` or `banks.json`, or `marks.json`
changes). **The site's score** since 2026-11-17 (Rami): `app.js` `boardFrom()`
turns it into the board the pages use. Each counted driver's `points` is its
share of a score from −10 to +10, and the parts add up to the total. The
rates driver sits in the Interest rates (`policy`) slot. Market mood shows
"Not counted". Driver lines are the script's `why`. Each `why` explains in words what is happening and what it means for the currency (Rami, 2026-12-08), never gaps like "2.2 points above the middle of the eight"; at most 200 characters, and the first sentence must stand alone (the site falls back to it). The editions write only
each currency's `summary` in `words.json`.

**Price-history test (2026-11-17, `tools/score-backtest.cjs`, workflow "Score
test"):** every Friday 2016–2026, each measured driver rebuilt from what was
public that day, compared with how the eight currencies did against their
average over the next 2, 4 and 8 weeks. Result: rate levels (policy rate and
two-year yield against the middle of the eight), inflation against each bank's
goal and oil showed a small, steady edge (rank match about +0.03 to +0.05, the
same sign in 2016–19, 2020–22 and 2023–now; not strong enough to rule out
luck). Market mood (VIX x safe haven) pointed the wrong way, and the one-month
yield move showed nothing. Growth surprises and positioning have too little
history to test.

**So (Rami, 2026-11-17):** counted weights are rates 30, inflation 10, terms
of trade 10, growth 15, positioning 10, fiscal 10 (score = weighted average,
−100…+100). Market mood is kept as a plain line with weight 0. The one-month
yield move is mentioned in the rates line, not counted. `tested_score` uses
only rates, inflation and terms of trade.
```
{"as_of":"YYYY-MM-DD","weights":{...},"tested":["rates","inflation","tot"],
 "inputs":{"vix":true,"brent":true,"inflation":["USD",...],"aus_export_prices":true,"yields":[...],"yields_monthly":["CHF"]},
 "ranking":["GBP",...],
 "currencies":{"USD":{"score":19,"tested_score":40,"v1_score":1,"measured_share":65,
   "drivers":{"rates":{"value":1.24,"measured":true,"counted":true,"tested":true,"why":"plain sentence"}, ...}}},
 "history":[{"date":"YYYY-MM-DD","scores":{...},"tested":{...},"v1":{...}}]}
```
- **Repairs of 2026-12-21** (weights unchanged): the FRED series are tried three
  times, then the last good reading is used (`last_good`; oil and mood up to 10
  days, inflation and Australia's export prices up to 45; `inputs.reused` names
  them), so a refused request never reads as "oil is flat". Inflation is the newest
  of the BIS series and the country's own release in the calendar (`inflation`
  shows month, rate and `from`). Growth reads `surprises.json` → `growth`.
  Positioning is 0 between the 20th and 80th percentile, then builds evenly to
  the full mark at the 5th and 95th. The history points of December 18 and 20
  come from runs where FRED refused the oil price (CAD about 1.2 too high, JPY
  about 1.2 and EUR 0.6 too low).
- A driver's `value` runs −2…+2. `measured:false` means it rests on the
  hand-judged mark from `currencies.json`.
- Sources: `banks.json` rates, `rates.json` yields (daily and monthly),
  `momentum.json`, `cot.json`, and online the VIX and Brent (FRED), inflation
  for all eight (Bank for International Settlements), and Australia's export
  prices (the RBA's commodity index, SDR terms). Inflation goals: 2% for the
  Fed, ECB, Bank of England, Bank of Japan, Bank of Canada and RBNZ; 1% for the
  SNB (middle of 0–2%); 2.5% for the RBA (middle of 2–3%).
- History keeps the new score, the tested part and the live score side by
  side, one point per edition date, 180 days, for the comparison Rami asked for.

### Data check (Claude; `tools/data-check.cjs`, workflow "Data check")
Runs on every push that touches `data/`. Fails on a broken or incomplete data
file. Lists reader-facing text that reads like desk shorthand, bank lines
the site would hide (a semicolon hides the line), News text with day words
that go stale ("today", "on Monday" with no date), and currency summaries
that place a currency somewhere other than its rank on the board. The
edition and News tasks run it before pushing. It reports after the push;
it cannot stop one, so the site's own filter stays the last line of defence.

### `data/surprises.json` — data surprises (Claude; script, since 2026-11-17)
Built by `tools/surprise-build.cjs` from `calendar.json` in the Rates workflow.
Same shape as the old `momentum.json` below (`currencies[CCY].recent[]` with
`id, date, title, result: beat|miss|inline, actual, forecast`, newest first,
`window` 6). Only medium and high importance releases with a `better`
direction count. The result compares the first number in `actual` with
`forecast` (in line within 0.05 or 1%), else reads the calendar `outcome`
("Beat" / "Miss" / "In line"). The file keeps its own last six, since the
calendar only keeps a few weeks. The first run carried over Hercules' list.
Since 2026-12-21 each currency also has `growth` (same row shape: the last six
growth, jobs and spending releases from the past 60 days, by calendar
`category`; no wages, prices, trade balances, rate decisions or, for Australia,
Chinese data; a weekly series counts once) and `inflation` `{period, rate,
released, id}` (newest headline year-on-year rate). `growth` feeds the site's
"Data vs forecasts" dots and the score's growth driver; under three releases
the driver is neutral. Refill from history with `--also file.json`.

### `data/policy.json` — central bank rates (Claude; script, since 2026-11-17)
Built by `tools/policy-build.cjs`: each bank's headline rate (`rate`, upper
end for a range; `display` for the site), `last_move {date, bp}`, `as_of`,
`source`. Official sources: FRED (Fed range), ECB data portal (deposit
rate), Bank of England (Bank Rate), Bank of Canada Valet, RBA F1; BIS
policy-rate series (about a week behind) for the BoJ, SNB and RBNZ, and for
the RBA if its table can't be read. `pending: true` when a meeting has ended
that the series doesn't cover yet. The site, the score and the AI connector
then keep `banks.json`'s rate. Otherwise this rate and last move are shown
over `banks.json`'s, which keeps meetings and market odds.

### `data/marks.json` — judged marks (Claude; the editions, since 2026-11-17)
The parts of the score with no data feed: `fiscal` for all eight and `tot`
for USD, GBP, CHF and NZD. Each is `{mark: -1|0|1, why}`, plain. Change a
mark only when something real changed. Read by `score-build.cjs`.

### `data/momentum.json` — deleted 2026-11-17 (Hercules; replaced by `surprises.json`)
```
{"updated":"<ISO-8601>",
 "since":"2026-10-14",              // counting starts fresh with US CPI, Oct 14
 "window":6,                         // releases kept per currency
 "currencies":{"USD":{
   "note":"one line on the pattern (optional)",
   "recent":[{"id":"us-cpi-20261014",   // = calendar.json event id
              "date":"YYYY-MM-DD","title":"CPI y/y (Sep)",
              "result":"beat"|"miss"|"inline",
              "actual":"3.7%","forecast":"3.6%"}]}}}   // newest first
```
- **`result` is judged for the currency, not the number:** use the calendar
  event's `better` (higher|lower). An unemployment rate above forecast is a
  `miss`. `inline` = matched forecast (or inside your stated tolerance).
- Only scored releases with an `actual` and a `forecast` count — speeches,
  minutes and auctions don't.
- Keep the newest `window` releases per currency; the site computes the
  beat/miss/in-line counts itself, so no totals are needed.
- Never backfill before `since` — Rami wants the count to start clean at CPI.
- No file (or a currency with no releases) renders gracefully: before the feed
  exists the site shows "Tracking starts Oct 14 with US CPI".

How it renders: currency page → "Data surprises" under Trend (coloured squares
oldest→newest, "Beat 3 · missed 1 · in line 0 of the last 4", the `note`, the
three newest releases).

### `data/glossary.json` — inline definitions
```
{"terms":[{"term":"FOMC","definition":"one to two lines","aliases":["Federal Open Market Committee"]}]}
```
Known terms in prose get a dotted underline: hover = tooltip, tap (touch) =
bottom sheet. Only the first occurrence per chapter / card / wire thread /
calendar detail. Never inside links, buttons, headings, labels or figures.
Terms with 2+ capitals (CPI, BoE, OAT) match case-sensitively so plain words
("oat") stay plain; others match any case. Render code opts a container in
with the `gl-scope` class; re-renders are picked up automatically.

**Explain layer (Rami, 2026-10-15): three levels, nothing added to the read.**
1. The popover above (1–2 lines) — unchanged.
2. A full explainer page, `#learn/<term-id>`, for terms whose entry carries an
   optional `detail` object. The popover then shows "Learn more →".
3. The library, `#learn` (footer link + "← All terms"): every term, grouped by
   `kind`, searchable; terms with `detail` link to their page. Not a tab.
Optional fields on a glossary term (all backward-compatible; omit = today's
behaviour):
```
{"term":"CPI","definition":"...","aliases":[...],
 "id":"cpi",              // default = slug of term; related_ids use it
 "kind":"Data",           // library group; default "Terms" (e.g. Data, Central banks, Concepts)
 "detail":{
   "measures":"...", "why_moves_fx":"...", "surprise_looks_like":"...",  // string or [strings]; at least one required
   "calendar":{"id_prefix":"us-cpi"},    // or {"match":"CPI","ccy":"USD"} — live "Next / Last" block from calendar.json
   "related_ids":["pce","hawkish"],      // term ids, shown as chips
   "sources":[{"label":"...","url":"..."}]}}
```
Rules: `detail` text explains mechanics only, never direction (no house view);
no hard-coded figures that go stale — put live numbers behind `calendar` so the
page pulls consensus/next-release timing from `calendar.json`. Keep the
`definition` to 1–2 sentences (a length check at write time keeps the popover
honest). Text is rendered with `textContent` only.
**Preview:** `?learn-demo` overlays `assets/glossary-demo.json` (sample `detail`
for CPI, FOMC, hawkish) so the pages can be reviewed before the feed has any.

### `data/focus.json` — Focus Mode (big-event Today takeover)
**TABLED (Rami, 2026-10-19):** switched off with `FOCUS_ON = false` in app.js — no polling, no Today takeover, no Focus tag in the calendar. Code and demo (`?focus-demo=…`) kept for a redesign later.

```
{"active": true, "event_id": "us-cpi-20261014",   // = calendar.json event id
 "phase": "preview" | "live" | "recap",
 "story_so_far": ["beat", ...],   // 3–4 beats, oldest first; last = this event
 "stakes": "one line",
 "setup": {"consensus", "previous", "priced"},
 "forks": [{"if": "...", "then": "..."}],          // branches, never a call
 "watch": ["7:30 AM CT — ...", ...],
 "thread": "us-cpi-20261014",                      // wire thread = the live blog
 // optional — default from the calendar event via event_id:
 "title": "US CPI (Sep)", "ts": "<ISO print time>", "ccy": ["USD"], "chapter": 1,
 "sources": [{"label","url"}],
 // recap phase:
 "recap": {"outcome": "one-line verdict on the print",
           "actual": "...", "expected": "..." (defaults to setup.consensus),
           "pricing": "Oct hike ~17% → ~48%; Dec ~70% → ~92%",
           "thesis": {"verdict": "confirms"|"breaks"|"mixed", "note": "..."},
           "fork": 2}}                             // index of the fork that played out
```
`{"active": false}` (or no file) = no takeover. How it renders:
- **Preview:** full-screen head (act stepper, title, stakes, print time in CT
  + reader's zone, live countdown), then How we got here → The setup → The
  forks → What to watch, links to the story chapter and calendar.
- **Live:** the site flips preview → live **by itself at `ts`** (no need to
  wait for the feed). The thread's wire items render as a live blog, newest
  on top, re-fetched every minute in place (no reload); unseen items get a
  "New" flag, the tab title shows `● LIVE` (+ count while in the background),
  the Today tab shows a LIVE badge. Setup + forks stay one tap away. The
  newest item's `next` shows as What's next.
- **Recap:** outcome line, Actual / Expected / Pricing tiles, thesis verdict
  (green confirms / red breaks / gold mixed), forks with the played one
  highlighted, the thread as "How it unfolded".
- focus.json is polled every minute while active, every 5 min otherwise.
  Calendar events with `"focus": true` get a Focus chip.
- Preview the design anytime: `?focus-demo=preview|live|recap` (sample
  content in `assets/focus-demo.json`, labelled as a demo on screen).

### `data/news.json` — News (Claude's job)
Rami, 2026-10-18, benchmarked on ForexFundamentals' News Sentiment page and
built to beat it: every FX-relevant headline as an image card, a market filter,
an expandable read, which way the headline pushes each currency, and a link out
to the publisher. Flash stays the curated "developing now" desk; News is the
full stream.

**Since 2026-11-17 the News read gathers its own headlines; `news-raw.json` was deleted.** History of the old split:
- `data/news-raw.json` — **Hercules (ingest, until 2026-11-17).** Raw headlines from the sources,
  newest first, keep ~72h:
  ```
  {"updated":"<ISO>","items":[{"id":"stable-unique","ts":"<ISO published>" | "date":"YYYY-MM-DD",
    "source":"Reuters","url":"https://...","headline":"publisher's headline",
    "image":"https://... (the article's og:image) | null","lede":"publisher's preview text (optional, never shown)"}]}
  ```
  Check `datePublished` before adding (COLLAB rule 7). `image` is the
  publisher's own preview image (og:image), hotlinked, never re-hosted.
- `data/news.json` — **Claude (read + enrich), what the site renders.** A
  scheduled job reads the raw file, writes the read for each new item, groups
  storylines, refreshes `narratives`, prunes items older than 72h unless their
  storyline updated inside that window.
```
{"updated":"<ISO>","method":"...",
 "narratives":{"JPY":{"lean":"bullish"|"bearish"|"mixed","text":"what today's headlines add up to","ts":"<ISO>"}},
 "items":[{"id","ts"|"date","source","url","image"|null,"headline",
   "story":"hormuz","story_title":"Hormuz: reopening offer vs ship attacks",   // same story = one card
   "pillar":"risk",                       // engine pillar id
   "summary":"1–2 lines, Blue Street's own words",
   "beats":{"was","happened","means","fx"},   // the four beats (COLLAB template)
   "impact":[{"ccy":"JPY","dir":"bullish"|"bearish"|"mixed","strength":1|2|3,"why":"one line"}],
   "watch":"what would change it"}]}
```
- Markets: `USD EUR GBP JPY CHF CAD AUD NZD` plus `XAU` (gold) and `OIL`.
  `impact[0]` is the market the headline moves most (it labels the fallback tile).
- `dir` is **headline pressure, never a call** — the same evidence-weighing
  rule as the pillar tally. `strength`: 1 mild, 2 clear, 3 strong.
- Summaries and beats are written from the headline and public preview in
  Blue Street's own words — never copy the article's sentences.
- No `ts` from the publisher → give `date`; the card shows the date instead of
  "5h ago". Never invent a time.

**Sorting (Rami, 2026-10-18):** "By impact" (default) ranks by the strongest `strength` on any market, then how many markets it moves at strength 2+, then newest; "Latest" is newest first. Choice saved per browser (localStorage `bluestreet-news-sort`). So `strength` must be honest — it decides the order.
**Rami, 2026-10-18: every article gets its own card** — no folding by `story` (keep writing `story`/`story_title`; they're kept for later use). Each card leads with a coloured pillar badge (Growth, Risk sentiment, Policy…) and shows each currency it moves as a coloured tag with a tiny trend line — rising green (bullish), falling red (bearish), choppy gold (mixed). No words or strength labels on screen; strength only drives the sort.
How it renders: market chips with flags (markets with no stories are dimmed;
tap again for All; the hash keeps the filter) + a source dropdown (2+ publishers). Picking a
market shows its **news read** card (`narratives`). Cards: publisher image (or a
generated tile — market + pillar, edged by the lean — if there is none or it
fails to load), source · time, storyline kicker when 2+ items share a `story`,
headline, bias tags (▲ bullish / ▼ bearish / ◆ mixed; faint arrow = mild,
outlined = strong), pillar tag, summary, "Read the story →".
**Each story has its own page** (Rami, 2026-11-09; replaces expanding the
card in place): `#article/<id>` (`renderArticle`, id = slug of the item `id`).
Tapping a card anywhere on News, a Today headline tile, a currency hub's news
tile or a currency card's headline opens it. The page: the picture, storyline
and pillar kicker, headline, source · time, bias tags, the summary, the four
beats as labelled sections, "What it means for each currency" (each `why`;
the tag links to that currency's hub), "What would change it", the
publisher's article button, and "More on this story" (other items with the
same `story`, as photo tiles). "← News" returns to the list as it was
(filter and scroll position); a story that has rolled out of the feed shows
a short note and a link to News.

### `data/latest.json` — Developing now (was the Flash tab)
**Rami, 2026-10-18 (late): the Developing strip is removed from the site** —
no strip on News, no Today glance tile, no currency-page section, no badge.
`latest.json` is still read for Focus Mode's live blog (and the editions'
"What changed"), so the feed itself stays; everything below about rendering
the strip is retired.
**Rami, 2026-10-18: Flash merged into News.** One tab: the market chips and
news read on top, then **Developing now** (these threads), then **Headlines**
(`news.json`). The feed, the 30-min breaking watch, Focus Mode's live blog and
the editions' fold-in are unchanged — only where it renders moved. In the
strip: threads updated in the last 24h show (newest spans the row, the rest
two-up), cooling threads fold into "Earlier stories", and "How it developed"
is collapsed behind a tap. The News market chips filter threads too (by `ccy`;
Oil / Gold also match oil- or gold-themed headlines and `pillar: "tot"`). The
News tab badge counts live threads; the Today glance tile opens News.
```
{"items":[{"ts":"<ISO-8601>","headline","url"?,"bullets":[],"sources":[],
  "thread":"us-iran-20261008",     // same id = one developing story
  "ccy":["USD","JPY"],             // affected currencies → tags link to #fx/CCY
  "pillar":"risk",                 // engine pillar id → tag links to #learn
  "next":"Next: ..."}]}            // next catalyst in the storyline
```
Renders as **threads**: items sharing a `thread` id become one card headed
by the newest update (headline, currency + pillar tags, FX line, "What's
next" from the newest item's `next`, sources), with a "How it developed"
timeline of every update below. Items without `thread` stand alone. Threads
sort by their newest update; the tab badge counts threads. Currency pages
list the threads tagged with that currency ("On Flash").
Times are relative ("2h ago", "yesterday", "2d ago"; exact time on hover)
and tick every 30s. A thread with no update in 24h is **cooling**: dimmed,
no "Developing"/"Latest" pill. Hercules prunes threads 72h after their last
update and unthreaded items after 36h.
Keep the `Numbers:` / `Meaning:` / `FX:` prefixes on bullets — the FX line
shows by default, the rest sits behind "Full detail".

### `data/cot.json` — Positioning (Claude owns; weekly, automated)
Built by **`assets/cot.js`** (the one calculator; the site loads it too) from the
CFTC's public Commitments of Traders API, by the GitHub Action
`.github/workflows/cot.yml` → `node tools/cot-build.cjs`. Runs Fri 21:17 UTC
(after the 3:30 PM ET release), with Sat and Mon catch-ups for holiday weeks;
commits only when a newer report exists, and refuses to overwrite a good
snapshot with a bad pull. **Nobody hand-edits this file** — change the
calculator instead (pushing `assets/cot.js` re-runs the job).
```
{"updated":"<ISO>","report_date":"2026-10-06",      // Tuesday the positions are as of
 "method":"...","sources":[{"label","url"}],
 "markets":[{"id":"EUR","name":"Euro","ref":"the euro",
   "kind":"fx"|"commodity","report":"TFF"|"Disaggregated",
   "contract":"CME Euro FX","code":"099741","long_means":"euro up against the dollar",
   "as_of":"2026-10-06","oi":870291,
   "hf":{"net","long","short","flip","pct","zone","z":{"all","y10","y1"},
         "range12","chg1","chg4","weeks","since"},  // hedge funds & CTAs
   "rm":{...same...},                                 // real money — fx only
   "split":false,        // hf and rm lean opposite ways vs their own history
   "signal":0,           // engine positioning score: very bullish −1, very bearish +1
   "history":[{"d","hf","oi","rm"?}],                // last 26 weeks, net contracts
   "summary":"one plain-English line"}]}
```
- **Markets:** USD (ICE Dollar Index), EUR, GBP, JPY, CHF, CAD, AUD, NZD from the
  Traders in Financial Futures report (Leveraged Money = hedge funds, Asset
  Manager = real money); gold, silver, WTI, copper from the Disaggregated report
  (Managed Money). Futures only. Contract codes keep full history through the
  CFTC's 2022 renames, so every market ranks against Jan 2015 onward.
- **Maths:** flip = (long − short) ÷ open interest × 100; `pct` = mid-rank of
  this week's flip vs every week since Jan 2015; zones (a lean
  compared with the group's own usual) ≥90 `very bullish`, ≥60 `bullish`,
  ≤40 `bearish`, ≤10 `very bearish`, else `neutral`; `range12` = where the net
  sits in its 12-week range (0 = 12-week low). Calibrated 2026-10-14 against a
  public benchmark: EUR/JPY/AUD/CAD/CHF percentiles match to ±0.1.
- **Safety net:** if the file is missing or a report behind (`isStale`), the
  Positioning tab rebuilds live in the reader's browser from the CFTC and
  says so in the header.

How it renders (redesigned 2026-10-19, Rami: no "how to read this", no jargon, and
"usual / more bullish" wording didn't work): "This week" takeaway in plain
sentences (any extreme, biggest bet for and against among currencies, where real
money disagrees, the biggest shift of the month) → Currencies and Commodities,
each sorted by size of the hedge-fund bet. Each row: one track, "Betting against
← Even → Betting for", showing each group's net position (`flip`, net as a share
of open interest; right = net long): filled dot = hedge funds, ring = real money,
both coloured green (for) / red (against). Beside it, one line per group in words
(Evenly split < 2%, Leaning < 8%, Betting < 20%, Strongly beyond, then "for" or
"against"). Tags: "Near its low/high since 2015" when the hedge-fund percentile
is ≤10 or ≥90, and "Real money disagrees" when both groups are 8%+ and on opposite
sides. Tap a row: the summary, 26-week bars, a Details drawer with the numbers and
sources. A small "About this data" drawer sits at the bottom; there is no how-to
section. Never "crowded", "stretched" or "usual" (Rami found them unclear). The currency page
shows a one-line "Positioning" link under Trend.

### `data/banks.json` — Central banks
```
{"updated":"<ISO-8601>","banks":[{"id","short","name","ccy",
  "rate":"2.50%"|null, "rate_label":"Deposit facility rate",
  "last_move":{"date":"YYYY-MM-DD","bp":25|-25|0}|null,
  "next_meeting":{"start":"YYYY-MM-DD","end":"YYYY-MM-DD"?}|null,
  "priced":"Oct hike ~60%"|null, "bias":"hawkish"|"neutral"|"dovish"|null,
  "sources":[]}]}
```
**Meaning, not data** (Rami, 2026-10-19): `summary` = 1–3 plain sentences on where the bank stands and what it means for its currency (shown first); `priced` = ONE short line on what markets expect, in words ("December: hike likely"); `detail` (optional) = the numbers, odds, prints and dates — no longer shown on the site.
Where it renders (2026-11-09): the Central bank section on its currency's
page (`bankSection`), and the Calendar's "Next rate decisions" line
(every bank with a date, soonest first; tap = that currency's page). Use the headline policy rate (Fed: the
target range; ECB: deposit facility) and say which in `rate_label`. Source
the rate from the bank's own site (Fed target range: FRED `DFEDTARU` /
`DFEDTARL`; `FEDFUNDS` is the *effective* rate).

### `data/calendar.json` — Calendar
```
{"updated":"<ISO-8601>","events":[{
  "id":"us-cpi-20261014",          // stable, unique
  "ts":"2026-10-14T12:30:00Z",     // UTC instant; or omit ts and give
  "date":"2026-10-30","time_tbd":true,  //   a date when the time is unknown
  "ccy":"USD", "impact":"high"|"medium"|"low",
  "category":"inflation"|"jobs"|"growth"|"central-bank"|"speech"|"auction"|"sentiment"|...,
  "title":"CPI y/y (Sep)",
  "actual":null, "forecast":"3.4%", "previous":"3.35%",
  "better":"higher"|"lower"|null,  // which direction is good for the currency
  "why":"one line on why it matters",
  "if_beat":"...", "if_miss":"...", // central-bank events: hawkish / dovish
  "chapter":1,                     // story chapter to link, optional
  "bank":"fed",                    // joins banks.json for decisions, optional
  "sources":[]}]}
```
Past events may carry `"outcome"`: one line on what the print meant (shown
under the title and as "What it meant" in the briefing). Once a past event has
an `outcome`, the briefing drops the `if_beat`/`if_miss` boxes — the outcome
supersedes them (speeches/minutes included, which never get an `actual`). Render-only: keep writing all fields. The feed keeps a
7-day lookback; the "Last 7 days" range shows it.

How it renders (Rami, 2026-12-21; replaces the clocks, bank tiles, Up next card and
two ranges): one week at a time (**Last week / This week**, plus **Next week** once
it has events; Saturday and Sunday show **Week ahead**). Weeks run Sunday to Saturday.
Top to bottom: the week's sentence (`words.json` → `calendar.weeks`), a day strip
(a red and an orange folder with how many; tap a day to see only that day), the currency
button and time zone, then the days, with events grouped under their time (`calDay`).
This week opens at today; earlier days wait behind "Show earlier this week". Each
event (`calEvent`) is a `<details>` that opens in place: name, what's expected or a
tag and the result, why it matters, what tends to lift or weigh on the currency, and
links. **Impact (Rami, 2026-12-21):** a folder before each name, as on Forex Factory: red
high, orange medium, yellow low, with a key beside the filters. `evImpact` starts from
`calendar.json` → `impact` and raises the releases that are normally a red folder (the
`RED` lists in app.js); it never lowers one. High events show their reason without a tap; low ones wait behind
"Show N low-impact events". The red Now line stays on today. "Next rate decisions" closes
the page in one row of links (`renderBanks`). `#event/<id>` still opens the event's own
page, with sources. The plain words are Claude's, in `words.json` → `calendar`
(shape in `COLLAB.md` → "The calendar's plain lines"); without them the title is
tidied (`evName`), the figures go through `plainFig`, and text only shows if it reads
plainly (`plainText`). `evTag` never says beat or missed.

**Keeping it fresh (Hercules):** the seed covers only the events the site
already listed plus central-bank decisions at each bank's standard
announcement time — verify those times. To cover the full weekly slate,
ingest ForexFactory's weekly export feed
(`https://nfs.faireconomy.media/ff_calendar_thisweek.json`; check their
terms and poll sparingly) and map: `country`→`ccy`, `impact`
High/Medium/Low→`impact` (skip Holiday or show as low), `date`→`ts` (convert
to UTC), `forecast`, `previous`. The feed has no actuals — fill `actual` as
prints land (that's what turns rows green/red). Then add the Blue Street layer
FF doesn't have: `why`, `if_beat`/`if_miss`, `better`, `chapter`, `bank`.

## Plain-words layer: data/words.json (Rami, 2026-10-19)
Claude owns `data/words.json`; Hercules never edits it. Sections: `story.headline`,
`engine.reads.<row id>`, `banks.banks.<bank id>.{summary, priced, why, watch, bias}`, `calendar` (see `COLLAB.md`), each with
`as_of` (YYYY-MM-DD). `applyWords()` in app.js merges them over story/engine/banks
on load, but only when the data file isn't from a later day than `as_of`; otherwise
Herc's text shows, still trimmed by the render clamps. A bank's original `priced`
moves to `detail` (Details drawer) when replaced. `why` ("What is driving it") and `watch`
("What to watch") are 1–2 plain sentences each and fill the bank Details drawer; when present they
replace the number-heavy `detail`, which only shows as a fallback. The bank's bias pill shows a
trend line (`bias` is Claude's label from words.json, applied regardless of date; rule in COLLAB.md): hawkish = rising (green), dovish = falling (red), neutral = sideways (gold).
`currencies.currencies.<CCY>.{summary, notes.<pillar>}` (Rami, 2026-10-20) replaces Herc's
`summary` and each driver `note` in `currencies.json` (board, currency page, pair picker lines),
same `as_of` rule; Herc keeps the scores. Write a note only for pillars with a non-zero score:
one plain sentence each, readable cold, no strings of numbers. The pair picker lists every pair,
best edge first, with no group headings (edge tiles get an ink edge, no-edge tiles go flat, against-your-view tiles fade), as cards:
score, both flags, the pair in serif, an ink "Rises"/"Falls" pill (which way the pair moves if the
reader is right), then +. Under that, on the tile itself (Rami, 2026-11-09), the why that tells
equal scores apart: the other currency's one-line driver note (`pickFace`), whether holding the
pair pays or costs interest, and the next high-impact event within a week. Opening a tile shows
a plain-words read first, two or three sentences on why the pair fits (or doesn't fit) the view,
built from the driver notes and the rate gap (`pickRead`), then the scoreboard (each pillar for
both currencies and what it adds for the view, summing to the tile score). No fine print. Notes
that read like raw data (long or number-heavy, i.e. words.json is behind) are skipped and a plain
score line stands in. Evidence only: it never names a better pair. Tapping a picked side or
currency again clears it. Never Buy/Sell (Rami, 2026-10-28).
