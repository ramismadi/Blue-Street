# Writing an edition

One set of steps for all four editions. Find your part first, then follow the steps.
Read `ops/README.md` → "Rules for every run", `ops/sources.md`, `VISION.md`, and in
`COLLAB.md`: "How Blue Street explains things", "Written for someone who's been away",
"Today's read is one newspaper headline", "The calendar's plain lines" and "Writing rules added after the site audit". Field shapes are in `DESIGN.md`.

## Your part
| | `london` | `newyork` | `close` | `weekend` |
|---|---|---|---|---|
| Day | Monday to Friday | Monday to Friday | Monday to Friday | Saturday, Sunday |
| Data pushed by (after the switch) | 1:20 AM | 7:52 AM | 3:17 PM | 8:03 AM |
| Words live by | 1:45 AM | 8:20 AM | 3:40 PM | 8:20 AM |
| It tells | what happened overnight in Asia and what today holds | what the morning's news and figures did, and what's left before the close | what the day really did | Saturday: the week that was. Sunday: the week ahead |
| Measured against | the last New York close; on Monday, Sunday's edition | this morning's London open | this morning's New York open | Friday's close; on Sunday, Saturday's edition |
| Commit name | `london open` | `new york open` | `new york close` | `weekend` |

**If the time runs out,** push what is right and checked. A short edition on time beats a
full one late. Never fill a gap with a guess.

## Step 1. Data (push this first)
**While `ops/README.md` says Hercules gathers the data,** change none of his files. Check that his
run landed in the last hour (`git log origin/main -5 -- data/markets.json data/calendar.json`). If not,
wait 5 minutes, pull once more, then go on: look up what's missing yourself, use it in the words, and
name it in `sources`. His `latest.json` is worth reading for "What changed". Skip to step 2.

**Once it says Claude:**

The score is rebuilt from this push, and your words have to match the new score.

**Prices** (not on weekends). Look up the dollar index, EUR/USD, GBP/USD, USD/JPY, USD/CHF,
AUD/USD, USD/CAD, NZD/USD, Brent, US crude, gold, and the US two-year and ten-year yields.
Put them in a file outside the repo and run:
```
node tools/markets-set.cjs /tmp/levels.json          # close edition: add --close
```
The input's shape is at the top of the script. It works out the cross pairs and the day's
change, replaces the old readings and refuses numbers that don't fit. Fix what it lists,
or leave that level out. The close edition uses 3:00 PM prices.

**Results.** In `data/calendar.json`, find events whose time has passed since the last
edition and that still have no `actual`. For each high or medium one, and any low one you
come across, add:
- `actual`: the number first, then the unit (`"+0.3% m/m"`). Nothing else in the field.
- `outcome`: one plain sentence, at most 25 words, starting "Beat:", "Miss:" or "In line:".
  For a speech, one sentence on what was said that matters.
- `sources`: the release itself where you can.

**Rate odds** go in the same input file, under `pricing`. The London open and Sunday's weekend
edition look up all eight. The others update a bank only when something moved its odds.

**A central bank decided since the last edition:** in `data/banks.json` set `rate` and `last_move`
(date and basis points, 0 for a hold), so the site is right until the bank's own data catches
up. For the Fed write the range (`"4.00-4.25%"`), for the ECB the deposit rate. The calendar
script keeps `next_meeting` right.

**Look-ahead lines** (`london`, and `weekend` on Sunday). For each high and medium event in the
next 7 days that has none, add `why`, `if_beat` and `if_miss`: one plain sentence each,
about what it would mean, with no figures.

Then:
```
node tools/tidy.cjs && node tools/data-check.cjs
git add data docs/archive && git commit -m "data: <commit name> data YYYY-MM-DD" && git fetch origin main && git rebase origin/main && git push origin HEAD:main
```
Wait for the scripts (about a minute), checking every 20 seconds, 4 minutes at most:
```
gh api "repos/ramismadi/Blue-Street/actions/workflows/rates.yml/runs?head_sha=$(git rev-parse HEAD)" --jq '.workflow_runs[0]|[.status,.conclusion]|@tsv'
git pull --rebase origin main
```
If it fails or never starts, go on with the score that's there.

Then compare your results with `data/official.json`: the newest inflation, jobs and growth numbers for the
US, UK, euro area, Canada and Australia, straight from their statistics offices. Same month and a different
number? The official one wins: fix `actual` and push again. An older month there only means that office's
feed hasn't caught up. UK unemployment is named after the middle of its three months.

## Step 2. Words
Read `score.json` (`ranking` and each driver's `why`), `policy.json`, `surprises.json`, `rates.json`,
`cot.json`, `marks.json`, `news.json`, `calendar.json`, `markets.json`, and the edition now on the site.
Search for whatever is still missing.

**`data/story.json`**
- `date`: today. `headline` (Today's read): one newspaper headline, 8 to 14 words, on the biggest thing and
  why. Present tense, no date, no parentheses, at most one number, no full stop. Examples in `COLLAB.md` →
  "Today's read is one newspaper headline".
- Ten chapters in this order: US Dollar, Euro, British Pound, Japanese Yen, Swiss Franc, Australian
  Dollar, Canadian Dollar, New Zealand Dollar, Oil, Gold. Each has:
  - `teaser`: 1 to 3 sentences, 50 words at most. What happened and why it matters.
  - `meaning`: "The story so far:", then "What changed:", then "What it means:".
  - `fx`: "What's next:" and what decides the next move, with times in Chicago. On Sunday, the
    week day by day.
  - `numbers`: 3 or 4 short figures. `scenarios`: `base`, `bull`, `bear`, each "if this, then that".
  - `sources`: pages you opened. `quiet: true` only when nothing changed at all.
- Every new result runs the four beats: what it is, what happened, what it means, what it does to
  the currency.
- `calls`: settle the ones that came due (`confirmed`, `broken` or `mixed`, and one line why). Add at most
  three that the next session will settle.

**`data/engine.json`**: `updated` and the seven rows (policy, growth, inflation, risk, tot, positioning,
fiscal). `read` is 2 or 3 short sentences on what's happening and what it means for currencies, with
almost no numbers. Figures go in `figure`. Positioning comes from `cot.json`.

**`data/words.json`** (keep `_about`)
- `story` and `engine`: the same headline and reads you just wrote, with `as_of`.
- `banks`, all eight: `summary` (1 or 2 sentences), `priced` (one short line in words), `why` and `watch`
  (1 or 2 sentences each), `bias`. Hawkish means a rise is the likely next move within about three
  months, dovish a cut, neutral neither. Change it only when the odds or the bank's own words did.
- `currencies`, all eight: `summary` only, 1 or 2 sentences on why it sits where it does. It has to match
  its place in `score.json` → `ranking`. `as_of` is the score's `as_of`.
- `calendar`: the Calendar page's plain lines, shape and rules in `COLLAB.md` → "The calendar's plain
  lines". For each high and medium event in the next 7 days: `name`, `expected`, `why`, `up`, `down`. For
  each one that came out since the last edition: `result`, `tag`, `tone`, `meaning`. Update this week's
  sentence in `weeks`; on Sunday write the new week's. Drop ids no longer in `calendar.json`. Never leave
  this section out when you rewrite the file.

**`data/marks.json`**: change a mark only if something real changed since its date. Usually nothing did.

### Only in some editions
- **`newyork` on a Fed decision day:** the US Dollar chapter's "What's next" carries the preview: 1:00 PM
  decision, 1:30 PM press conference, what is expected, and what would surprise either way. Keep the
  headline on the day's biggest news.
- **`close` on a Fed decision day:** the US Dollar chapter tells the full story: expected, decided, said,
  and how markets took it.
- **`weekend` on Saturday, positioning:** `cot.json` → `report_date` should be last Tuesday. Write the picture
  into the positioning row: who is at an extreme, where funds and real money disagree, the biggest
  four-week shift. If the date is old and there was no US holiday, look at the failed "COT" run on GitHub and
  tell Rami in one line what broke.

## Step 3. Check and push
1. `node tools/data-check.cjs`. Fix every line it lists in files you wrote.
2. Read the headline, teasers and currency summaries once more. Would they make sense to someone who
   hasn't looked for a week? Does each summary match the ranking?
3. `git add data && git commit -m "data: <commit name> edition YYYY-MM-DD"`, then fetch. If another run has
   pushed today's edition meanwhile, stop. Otherwise rebase and push.
4. `git log origin/main -1` shows your commit. Done. Say nothing to Rami unless `ops/README.md` says so.

If today's edition commit is already on `main` when you start, stop.

## How it should read
- For someone who has been away a week. Name people with their job and events in full. Never
  "the story", "as flagged" or "this morning's edition".
- Plain words, meaning before numbers. No trader clichés: "next test", "in focus", "all eyes on", "in play".
- Dates, not day words that go stale: "Wednesday, December 23".
- No semicolons in bank and currency lines. The site hides those lines.
- It explains, it never advises. No buy or sell, no forecast of our own, no "we were right".
- Not "crowded" or "stretched".
- Your own words, never an article's.
