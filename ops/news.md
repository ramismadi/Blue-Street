# The News read

Six times a day, Sunday to Friday. It keeps the News tab fresh, fills in results between
editions, and is the only run that watches for shocks. Read `ops/README.md` → "Rules for every run"
and "When to message Rami", `ops/sources.md`, `DESIGN.md` → `data/news.json`, and in `COLLAB.md` "How
Blue Street explains things" and "Written for someone who's been away".

1. **Did the last edition land?** See the table in `ops/README.md`. Repair it if it says to.
2. **Find what's new** since `news.json` → `updated`: central banks, data, oil, gold and world events that
   move USD, EUR, GBP, JPY, CHF, CAD, AUD or NZD. Start with the central banks' own feeds, then
   search. Rank and credit sources as `ops/sources.md` → "News" says. Open each page and check its
   published date. Nothing new? Skip to step 5.
   On a Fed decision day the 1:45 PM read always covers it: what was expected, what they did, and what
   the chair has said so far.
3. **Write each new story** (skip any already there by `id` or `url`):
   - `summary`: 1 or 2 lines. `beats`: `was`, `happened`, `means`, `fx`. `watch`: what would change it.
   - `impact`: `ccy`, `dir`, `strength`, `why`, the most affected market first. Strength sets the order on the page,
     so be strict. **3** is a shock from the list in `ops/README.md`. **2** is a real push the market noticed.
     **1** is a preview, an unconfirmed claim or more of the same.
   - `pillar`, `story`, `story_title`. `image` only if you saw it as the article's own preview picture. `ts` only if the
     publisher gives a time, else `date`.
   - It stays up for days, so write dates, never "today" or "on Monday" alone.
4. **Refresh `narratives`** for each market with stories: the lean and 1 or 2 sentences on what they add up to.
   Drop stories older than 72 hours. Keep 40 at most. Set `updated`.
5. **Results** (only once `ops/README.md` says Claude gathers the data; until then Hercules does this). In `data/calendar.json`, fill `actual`, `outcome` and `sources` for high and medium events that have
   passed and are still empty, the way `ops/edition.md` step 1 says. 
6. **Shock?** If one of the listed shocks happened since the last read, message Rami in one or two lines and set
   `"alerted": "<time>"` on that story.
7. **Push.** `node tools/data-check.cjs`, fix what it lists, then one commit, `data: news read`. Touch only
   `news.json` (and `calendar.json` for step 5). Inside an edition's window, wait until it ends. Nothing changed? Don't commit.

Voice: as in `ops/edition.md` → "How it should read". `dir` is which way a headline pushes, never a tip.
