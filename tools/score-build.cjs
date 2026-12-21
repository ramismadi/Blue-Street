#!/usr/bin/env node
/* Blue Street — Scoring v2, shadow run (Claude's job; runs in GitHub Actions).

   Writes data/score.json, the currency score on the site (since 2026-11-17;
   named score-v2.json until the old hand-kept board was retired).

   The idea, in plain terms:
   - Measured, not judged: each driver reads from numbers where a feed exists.
   - Relative: a currency is always compared with the other seven.
   - Weighted, and only what held up: the price-history test of 2026-11-17
     (tools/score-backtest.cjs, 2016 to 2026) found a small, steady edge in
     interest-rate levels, inflation against each bank's goal and oil, and
     none in market mood or the one-month move in yields. So (Rami, 2026-11-17)
     rate levels, inflation and terms of trade count; market mood is kept as a
     plain line of context with no weight; the one-month yield move is
     mentioned in the rates line but not counted.
   - Growth surprises, positioning and fiscal health still count at their
     old weights, flagged untested, until they have enough history to test.
   Each driver gives a value from -2 (weighs heavily) to +2 (supports strongly).
   The score is the weighted average, on a scale of -100 to +100. `tested_score`
   uses only the drivers that passed the test.

   Where no feed exists the driver uses a judged mark from data/marks.json
   (fiscal health for all eight; trade prices where no price feed exists),
   flagged `measured: false`. The editions keep those marks up to date.

   Since 2026-11-17 this is the score on the site (Rami). `points` turns each
   counted driver into its share of a score from -10 to +10, so the parts add
   up to the total the site shows.

   Usage: node tools/score-build.cjs [--dry] [--offline]
   --offline skips the market series fetched online (VIX, Brent, inflation,
   Australian commodity prices). */
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = path.join(path.resolve(__dirname, '..'), 'data');
const OUT = path.join(DIR, 'score.json');
const DRY = process.argv.includes('--dry'), OFFLINE = process.argv.includes('--offline');
const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const NAME = { USD: 'the dollar', EUR: 'the euro', GBP: 'the pound', JPY: 'the yen', CHF: 'the franc', CAD: 'the Canadian dollar', AUD: 'the Australian dollar', NZD: 'the New Zealand dollar' };
const NAME_FULL = { USD: 'US dollar', EUR: 'Euro', GBP: 'British pound', JPY: 'Japanese yen', CHF: 'Swiss franc', CAD: 'Canadian dollar', AUD: 'Australian dollar', NZD: 'New Zealand dollar' };
const BANK_ID = { USD: 'fed', EUR: 'ecb', GBP: 'boe', JPY: 'boj', CHF: 'snb', CAD: 'boc', AUD: 'rba', NZD: 'rbnz' };
const BANK = { USD: 'the Fed', EUR: 'the European Central Bank', GBP: 'the Bank of England', JPY: 'the Bank of Japan', CHF: 'the Swiss National Bank', CAD: 'the Bank of Canada', AUD: 'the Reserve Bank of Australia', NZD: 'the Reserve Bank of New Zealand' };
/* Weights. risk is 0: shown as context, not counted (failed the price test). */
const WEIGHTS = { rates: 30, inflation: 10, tot: 10, growth: 15, positioning: 10, fiscal: 10, risk: 0 };
const TESTED = { rates: true, inflation: true, tot: true };
/* Each bank's inflation goal, in percent (the middle where it is a range). */
const GOAL = { USD: 2, EUR: 2, GBP: 2, JPY: 2, CHF: 1, CAD: 2, AUD: 2.5, NZD: 2 };
/* How each currency tends to behave when markets turn nervous (+ gains, - loses). */
const HAVEN = { JPY: 1, CHF: 1, USD: 0.5, EUR: 0, GBP: -0.25, CAD: -0.5, AUD: -1, NZD: -1 };
/* How each currency tends to respond to dearer oil (+ exporter, - importer). */
const OIL = { CAD: 1, JPY: -1, EUR: -0.5 };

const load = n => { try { return JSON.parse(fs.readFileSync(path.join(DIR, n + '.json'), 'utf8')); } catch (e) { return null; } };
/* A policy rate as a number. A range ("3.75-4.00%") uses its upper end; the
   dash in a range is not a minus sign. */
function rateNum(r) {
  const t = String(r || '').trim(), m = t.match(/\d+(\.\d+)?/g);
  if (!m) return null;
  return m.length === 1 && /^[-−]/.test(t) ? -parseFloat(m[0]) : parseFloat(m[m.length - 1]);
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = v => Math.round(v * 100) / 100;
const pts = v => { const a = Math.abs(v); return a >= 1 ? a.toFixed(1).replace(/\.0$/, '') : a.toFixed(2).replace(/0$/, ''); };
const PLACE = { USD: 'the US', EUR: 'the euro area', GBP: 'the UK', JPY: 'Japan', CHF: 'Switzerland', CAD: 'Canada', AUD: 'Australia', NZD: 'New Zealand' };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
/* Plain explanations (Rami, 2026-12-08): each driver's line says what is
   happening and why it matters for the currency, in words, not gaps like
   "2.2 points above the middle of the eight". Kept short: the site shows a
   line in full only up to 200 characters, else its first sentence, so the
   first sentence must stand alone. */
const ECON = { USD: 'The US economy', EUR: 'The euro-area economy', GBP: 'The UK economy', JPY: "Japan's economy", CHF: "Switzerland's economy", CAD: "Canada's economy", AUD: "Australia's economy", NZD: "New Zealand's economy" };
const OF_PLACE = { USD: 'US', EUR: 'euro-area', GBP: 'UK', JPY: 'Japanese', CHF: 'Swiss', CAD: 'Canadian', AUD: 'Australian', NZD: 'New Zealand' };
const fit = (first, more) => (more && (first + ' ' + more).length <= 200 ? first + ' ' + more : first);
/* Where a value sits among the eight, from its rank (1 = highest). */
function rankWords(rank, n) {
  if (rank === 1) return 'the highest of the eight';
  if (rank === n) return 'the lowest of the eight';
  if (rank <= 3) return 'among the highest of the eight';
  if (rank > n - 3) return 'among the lowest of the eight';
  return 'in the middle of the eight';
}
function ratesWhy(c, rank, n, yCat, value, move) {
  const where = rankWords(rank, n), polCat = /highest/.test(where) ? 1 : /lowest/.test(where) ? -1 : 0;
  let first = cap(BANK[c]) + "'s interest rate is " + where;
  if (yCat != null && yCat !== polCat) first += (yCat > polCat ? ', and ' : ', but ') + OF_PLACE[c] + ' bond yields ' + (yCat > 0 ? 'are higher than most' : yCat < 0 ? 'are lower than most' : 'sit nearer the middle');
  first += value >= 1 ? ', so holding ' + NAME[c] + ' pays more than most.'
    : value >= 0.3 ? ', so holding ' + NAME[c] + ' pays a bit more than average.'
    : value <= -1 ? ', so holding ' + NAME[c] + ' pays less than most.'
    : value <= -0.3 ? ', so holding ' + NAME[c] + ' pays a bit less than average.'
    : ', so ' + NAME[c] + ' has no real edge on interest.';
  const why = value >= 0.3 ? 'That draws money in.' : value <= -0.3 ? 'Money tends to go elsewhere.' : '';
  const mv = move > 0 ? OF_PLACE[c] + ' yields have risen faster than the others this month.'
    : move < 0 ? OF_PLACE[c] + ' yields have slipped behind the others this month.' : '';
  return fit(fit(first, why), mv);
}
function inflationWhy(c, rate, rel) {
  const d = rate - GOAL[c];
  const vs = d > 1 ? 'well above' : d > 0.3 ? 'above' : d < -0.3 ? 'below' : 'close to';
  const first = 'Prices in ' + PLACE[c] + ' are rising about ' + rate.toFixed(1) + '% a year, ' + (rel >= 0.3
    ? 'faster than in most of the others, which keeps rates high and supports ' + NAME[c] + '.'
    : rel <= -0.3 ? 'slower than in most of the others, so there is less need for high rates, which weighs on ' + NAME[c] + '.'
    : 'about as fast as in most of the others, so this gives ' + NAME[c] + ' no edge.');
  return fit(first, 'Inflation there is ' + vs + ' ' + BANK[c] + "'s " + GOAL[c] + '% goal.');
}
function growthWhy(c, b, m, n) {
  const slight = Math.abs(b - m) === 1;
  if (slight) return ECON[c] + ' has been doing slightly ' + (b > m ? 'better' : 'worse') + ' than expected: of its last ' + n + ' releases, ' + b + ' beat forecasts and ' + m + ' missed. That ' + (b > m ? 'helps ' : 'weighs on ') + NAME[c] + ' a little.';
  if (b - m >= 2) return ECON[c] + ' has been doing better than expected: ' + (b === n ? 'all ' + n + ' of its last releases' : b + ' of its last ' + n + ' releases') + ' beat forecasts. That supports ' + NAME[c] + '.';
  if (m - b >= 2) return ECON[c] + ' has been weaker than expected: ' + (m === n ? 'all ' + n + ' of its last releases' : m + ' of its last ' + n + ' releases') + ' missed forecasts. That weighs on ' + NAME[c] + '.';
  return 'Recent ' + OF_PLACE[c] + ' data has been mixed, with ' + (b === 0 ? 'none' : b) + ' of the last ' + n + ' releases beating forecasts, so growth gives ' + NAME[c] + ' no clear push.';
}
function riskWhy(c, mood) {
  const h = HAVEN[c];
  if (Math.abs(mood) <= 0.33) return 'Market mood is close to normal, so it is not pushing ' + NAME[c] + ' either way.';
  const nervous = mood > 0;
  const lead = nervous ? 'Markets are more nervous than usual.' : 'Markets are calmer than usual.';
  if (h === 0) return lead + ' ' + cap(NAME[c]) + ' is neither a safe place nor a bet on global growth, so it is barely affected.';
  if (h > 0) return lead + ' ' + (nervous ? 'Investors tend to park money in ' + NAME[c] + ' as a safe place, which helps it at first.' : 'Investors need ' + NAME[c] + ' less as a safe place, which takes away some support.');
  return lead + ' ' + (nervous ? 'Investors tend to pull money from ' + NAME[c] + ', which is tied to global growth, so it usually suffers at first.' : 'That helps currencies tied to global growth, like ' + NAME[c] + '.');
}
function oilWhy(c, oil) {
  if (Math.abs(oil) < 0.2) return 'Oil has barely moved over the past month, so trade prices are not pushing ' + NAME[c] + '.';
  const up = oil > 0, exporter = OIL[c] > 0;
  const first = 'Oil has ' + (up ? 'risen' : 'fallen') + ' over the past month.';
  const more = exporter
    ? cap(PLACE[c]) + ' sells oil abroad, so ' + (up ? 'dearer oil brings more money in, which supports ' : 'cheaper oil brings less money in, which weighs on ') + NAME[c] + '.'
    : cap(PLACE[c]) + ' buys most of its oil abroad, so ' + (up ? 'dearer oil sends more money out, which weighs on ' : 'cheaper oil saves it money, which helps ') + NAME[c] + '.';
  return first + ' ' + more;
}
function ausWhy(aus) {
  if (Math.abs(aus) < 0.2) return 'Prices for what Australia sells abroad, such as iron ore and coal, have barely moved over the past three months.';
  return 'Prices for what Australia sells abroad, such as iron ore and coal, have ' + (aus > 0 ? 'risen' : 'fallen') + ' over the past three months, so ' + (aus > 0 ? 'more money flows in, which supports' : 'less money flows in, which weighs on') + ' the Australian dollar.';
}
function positioningWhy(c, p) {
  if (p >= 80 && p < 90) return "Hedge funds' bets on " + NAME[c] + ' are larger than usual. The more who are already in, the fewer buyers are left, so this counts slightly against it.';
  if (p <= 20 && p > 10) return "Hedge funds' bets against " + NAME[c] + ' are larger than usual. The more who are already out, the fewer sellers are left, so this counts slightly in its favour.';
  if (p >= 90) return 'Hedge funds are betting on ' + NAME[c] + ' more heavily than at almost any time since 2015. With so many already in, few buyers are left, so bad news could bring a sharp drop.';
  if (p <= 10) return 'Hedge funds are betting against ' + NAME[c] + ' more heavily than at almost any time since 2015. With so many already out, few sellers are left, so good news could bring a sharp rise.';
  return "Hedge funds' bets on " + NAME[c] + ' are not unusually large either way, so there is no sign of a sharp reversal.';
}

/* FRED refuses a run now and then (HTTP 403). Try three times; the caller then
   falls back to the last good reading, never to "oil is flat". */
async function fred(id) {
  for (let i = 0; ; i++) {
    try { return await fredOnce(id); } catch (e) { if (i >= 2) throw e; await new Promise(r => setTimeout(r, 5000 * (i + 1))); }
  }
}
async function fredOnce(id) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 40000);
  try {
    const r = await fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=' + id, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BlueStreet-score/1.0)' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return (await r.text()).split(/\r?\n/).slice(1).map(l => l.split(',')).filter(x => x.length > 1 && isFinite(parseFloat(x[1]))).map(x => [x[0], parseFloat(x[1])]);
  } finally { clearTimeout(t); }
}

async function text(url) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 40000);
  try { const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BlueStreet-score/1.0)' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text(); }
  finally { clearTimeout(t); }
}
/* Latest inflation rate (year on year) for each of the eight, from the Bank for
   International Settlements. Australia is quarterly; the rest monthly. */
async function bisCpi() {
  const from = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 7);
  const lines = (await text('https://stats.bis.org/api/v2/data/dataflow/BIS/WS_LONG_CPI/1.0/M+Q.US+XM+GB+JP+CH+CA+AU+NZ.771?startPeriod=' + from + '&format=csv')).split(/\r?\n/).filter(Boolean);
  const h = lines[0].split(','), a = h.indexOf('REF_AREA'), d = h.indexOf('TIME_PERIOD'), v = h.indexOf('OBS_VALUE');
  const map = { US: 'USD', XM: 'EUR', GB: 'GBP', JP: 'JPY', CH: 'CHF', CA: 'CAD', AU: 'AUD', NZ: 'NZD' }, out = {};
  lines.slice(1).forEach(l => {
    const x = l.split(','), n = x.length, ccy = map[x[a]], per = x[n - (h.length - d)], val = parseFloat(x[n - (h.length - v)]);
    if (!ccy || !isFinite(val)) return;
    const key = per.replace(/-Q(\d)$/, (m, q) => '-' + String(q * 3).padStart(2, '0'));
    if (!out[ccy] || key > out[ccy].period) out[ccy] = { period: key, rate: val };
  });
  return out;
}
/* Hedge funds' bets count against the crowd's side only when unusually large:
   nothing between the 20th and 80th percentile, then building evenly to the
   full mark at the 5th and 95th, so one week can't flip it from nothing to all. */
function positioningValue(p) {
  if (p > 80) return r2(-2 * clamp((p - 80) / 15, 0, 1));
  if (p < 20) return r2(2 * clamp((20 - p) / 15, 0, 1));
  return 0;
}
/* The Reserve Bank of Australia's commodity price index (SDR terms, monthly):
   Australia's export prices, without the Australian dollar's own moves. */
async function rbaCommodities() {
  const r = (await text('https://www.rba.gov.au/statistics/tables/csv/i2-data.csv')).split(/\r?\n/).map(l => l.split(','));
  const head = r.find(x => /^title$/i.test((x[0] || '').trim()));
  const c = head ? head.findIndex(x => /^Commodity prices . SDR$/.test(x.trim())) : -1;
  if (c < 0) throw new Error('no SDR column');
  return r.filter(x => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test((x[0] || '').trim()) && isFinite(parseFloat(x[c]))).map(x => parseFloat(x[c]));
}

(async () => {
  const banks = load('banks'), rates = load('rates'), mom = load('surprises'), cot = load('cot'), marks = load('marks') || {};
  const policy = load('policy');
  if (!banks) { console.error('score-build: banks.json is required'); process.exit(1); }
  /* Last good readings, for a run where a source refuses: { value, date }. */
  const prev = load('score'), last = Object.assign({}, (prev && prev.last_good) || {}), today = new Date().toISOString().slice(0, 10), reused = [];
  const keep = (k, v, days) => {
    if (v != null) { last[k] = { value: v, date: today }; return v; }
    const o = last[k];
    if (o && (Date.parse(today) - Date.parse(o.date)) / 864e5 <= days) { reused.push(k); console.log('score-build: ' + k + ' from the last good reading, ' + o.date); return o.value; }
    return null;
  };
  const mark = (c, k) => { const m = ((marks[k] || {})[c]) || {}; return isFinite(+m.mark) ? +m.mark : 0; };
  const markWhy = (c, k, dflt) => ((marks[k] || {})[c] || {}).why || dflt;

  let vix = null, brent = null, cpi = null, ausCom = null;
  if (!OFFLINE) {
    try { vix = await fred('VIXCLS'); } catch (e) { console.log('score-build: VIX unavailable (' + e.message + ')'); }
    try { brent = await fred('DCOILBRENTEU'); } catch (e) { console.log('score-build: Brent unavailable (' + e.message + ')'); }
    try { cpi = await bisCpi(); } catch (e) { console.log('score-build: inflation unavailable (' + e.message + ')'); }
    try { ausCom = await rbaCommodities(); } catch (e) { console.log('score-build: Australian commodity prices unavailable (' + e.message + ')'); }
  }

  /* --- rates: where its interest rates sit against the middle of the eight:
         the central bank's policy rate and, where a feed exists, the two-year
         government yield (the franc's comes from the monthly Swiss figures).
         The one-month move in the yield is described but not counted. --- */
  const pol = {};
  (banks.banks || []).forEach(b => { const v = rateNum(b.rate); if (v != null) pol[b.ccy] = v; });
  if (policy && policy.rates) CCYS.forEach(c => { const r = policy.rates[c]; if (r && typeof r.rate === 'number' && !r.pending) pol[c] = r.rate; });
  const polMed = median(CCYS.filter(c => pol[c] != null).map(c => pol[c]));
  const y = (rates && rates.yields) || {}, ym = (rates && rates.monthly) || {};
  const y2 = {}; CCYS.forEach(c => { const v = (y[c] || ym[c] || {}).y2; if (typeof v === 'number') y2[c] = v; });
  const y2Med = Object.keys(y2).length >= 5 ? median(Object.values(y2)) : null;
  const moves = CCYS.filter(c => y[c] && typeof y[c].chg_1m === 'number').map(c => y[c].chg_1m);
  const moveMed = moves.length >= 4 ? median(moves) : null;

  /* --- inflation against each bank's goal, compared with the others. The
         country's own newest release wins over the international series. --- */
  cpi = keep('inflation', cpi, 45);
  if (cpi) cpi = Object.assign({}, cpi);
  if (cpi) CCYS.forEach(c => { const n = (((mom || {}).currencies || {})[c] || {}).inflation; if (n && (!cpi[c] || n.period > cpi[c].period)) cpi[c] = { period: n.period, rate: n.rate, from: 'calendar' }; });
  const gap = {}; if (cpi) CCYS.forEach(c => { if (cpi[c]) gap[c] = cpi[c].rate - GOAL[c]; });
  const gapMed = Object.keys(gap).length >= 6 ? median(Object.values(gap)) : null;

  /* --- risk mood from the VIX: its latest level against its own past year. --- */
  let mood = null;
  if (vix && vix.length > 260) {
    const yr = vix.slice(-252).map(x => x[1]), last = vix[vix.length - 1][1], med = median(yr);
    const sd = Math.sqrt(yr.reduce((a, v) => a + (v - med) * (v - med), 0) / yr.length) || 1;
    mood = clamp((last - med) / sd, -1.5, 1.5) / 1.5;       // +1 = very nervous, -1 = very calm
  }
  mood = keep('mood', mood, 10);
  /* --- oil: Brent's change over about a month. Australia: its export prices over three months. --- */
  let oil = null;
  if (brent && brent.length > 30) { const a = brent[brent.length - 1][1], b = brent[brent.length - 22][1]; oil = clamp((a / b - 1) / 0.10, -1, 1); }
  oil = keep('oil', oil, 10);
  let aus = null;
  if (ausCom && ausCom.length > 4) { const a = ausCom[ausCom.length - 1], b = ausCom[ausCom.length - 4]; aus = clamp((a / b - 1) / 0.10, -1, 1); }
  aus = keep('aus_export_prices', aus, 45);

  const out = {};
  CCYS.forEach(c => {
    const P = {};
    // rates
    if (pol[c] != null) {
      const g = pol[c] - polMed, parts = [clamp(g / 1.5, -1, 1)];
      let yCat = null, move = 0;
      if (y2Med != null && y2[c] != null) {
        const gy = y2[c] - y2Med; parts.push(clamp(gy / 1.5, -1, 1));
        yCat = gy >= 0.3 ? 1 : gy <= -0.3 ? -1 : 0;
      }
      if (moveMed != null && y[c] && typeof y[c].chg_1m === 'number') {
        const rel = y[c].chg_1m - moveMed;
        if (Math.abs(rel) >= 0.08) move = rel > 0 ? 1 : -1;
      }
      const ranked = CCYS.filter(k => pol[k] != null).sort((a, b) => pol[b] - pol[a]);
      const rank = 1 + ranked.filter(k => pol[k] > pol[c]).length;
      const value = r2(2 * parts.reduce((a, v) => a + v, 0) / parts.length);
      const why = ratesWhy(c, rank, ranked.length, yCat, value, move);
      P.rates = { value, measured: true, why };
    }
    // inflation
    if (gapMed != null && gap[c] != null) {
      const rel = gap[c] - gapMed, rate = cpi[c].rate;
      P.inflation = { value: r2(2 * clamp(rel / 1.5, -1, 1)), measured: true,
        why: inflationWhy(c, rate, rel) };
    } else P.inflation = { value: 0, measured: false, why: 'No inflation reading this run, so this counts as neutral.' };
    // growth: beats against misses in the latest growth, jobs and spending releases (not yet tested)
    const rec = (((mom || {}).currencies || {})[c] || {}).growth || [];
    if (rec.length >= 3) {
      const b = rec.filter(x => x.result === 'beat').length, m = rec.filter(x => x.result === 'miss').length;
      P.growth = { value: r2(2 * (b - m) / rec.length), measured: true, why: growthWhy(c, b, m, rec.length) };
    } else P.growth = { value: 0, measured: false, why: 'Too few recent data releases to judge, so this counts as neutral.' };
    // risk mood: context only, not counted
    if (mood != null) P.risk = { value: r2(2 * mood * HAVEN[c]), measured: true, why: riskWhy(c, mood) };
    // terms of trade
    if (oil != null && OIL[c]) P.tot = { value: r2(2 * oil * OIL[c]), measured: true, why: oilWhy(c, oil) };
    else if (aus != null && c === 'AUD') P.tot = { value: r2(2 * aus), measured: true, why: ausWhy(aus) };
    else P.tot = { value: 2 * mark(c, 'tot'), measured: false, why: markWhy(c, 'tot', 'No price feed for what this country sells and buys, so this counts as neutral.') };
    // positioning: counts against the bet only at an extreme (not yet tested)
    const m = cot && (cot.markets || []).find(x => x.id === c);
    if (m && m.hf && isFinite(m.hf.pct)) {
      const p = m.hf.pct;
      P.positioning = { value: positioningValue(p), measured: true, why: positioningWhy(c, p) };
    } else P.positioning = { value: 0, measured: false, why: 'No positioning reading this week, so this counts as neutral.' };
    // fiscal: a judged mark (no single number captures it)
    P.fiscal = { value: 2 * mark(c, 'fiscal'), measured: false, why: markWhy(c, 'fiscal', 'Public finances are not a factor right now.') };

    Object.keys(P).forEach(k => { P[k].counted = (WEIGHTS[k] || 0) > 0; P[k].tested = !!TESTED[k]; });
    const avg = keys => { let s = 0, w = 0; keys.forEach(k => { const p = P[k]; if (!p || !WEIGHTS[k]) return; s += WEIGHTS[k] * clamp(p.value, -2, 2) / 2; w += WEIGHTS[k]; }); return w ? Math.round(s / w * 100) : 0; };
    const counted = Object.keys(WEIGHTS).filter(k => WEIGHTS[k] > 0);
    let measuredW = 0, totalW = 0; counted.forEach(k => { totalW += WEIGHTS[k]; if (P[k] && P[k].measured) measuredW += WEIGHTS[k]; });
    /* Points: each counted driver's share of a -10..+10 score, to one decimal;
       a share under a quarter point shows as 0 ("not moving it"). */
    let sumPts = 0;
    Object.keys(P).forEach(k => {
      const w = WEIGHTS[k] || 0; let v = w ? Math.round(100 * w * clamp(P[k].value, -2, 2) / 2 / totalW) / 10 : 0;
      if (Math.abs(v) < 0.25) v = 0; P[k].points = v; sumPts += v;
    });
    out[c] = { points: Math.round(sumPts * 10) / 10, score: avg(counted), tested_score: avg(Object.keys(TESTED)), measured_share: Math.round(measuredW / totalW * 100), drivers: P };
  });

  const asOf = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
  const history = ((prev && prev.history) || []).filter(h => h.date !== asOf);
  history.push({ date: asOf, points: Object.fromEntries(CCYS.map(c => [c, out[c].points])), scores: Object.fromEntries(CCYS.map(c => [c, out[c].score])), tested: Object.fromEntries(CCYS.map(c => [c, out[c].tested_score])) });
  const doc = {
    _about: 'Blue Street currency score (since 2026-11-17 the score on the site). Rate levels, inflation and terms of trade passed a price-history test (2016-2026) with a small, steady edge; market mood failed and is shown with no weight; growth, positioning and fiscal are not yet tested. Evidence, not a forecast.',
    updated: new Date().toISOString(), as_of: asOf, scale: 'score -100 to +100; points -10 to +10 (what the site shows)', weights: WEIGHTS,
    names: NAME_FULL, banks: BANK_ID,
    tested: Object.keys(TESTED),
    inputs: { vix: !!vix, brent: !!brent, inflation: cpi ? Object.keys(cpi) : [], aus_export_prices: !!ausCom, yields: Object.keys(y), yields_monthly: Object.keys(ym), reused },
    inflation: cpi || {}, last_good: last,
    ranking: CCYS.slice().sort((a, b) => out[b].points - out[a].points || out[b].score - out[a].score),
    currencies: out, history: history.slice(-180)
  };
  console.log(CCYS.slice().sort((a, b) => out[b].score - out[a].score).map(c => c + ' ' + out[c].score + ' (tested part ' + out[c].tested_score + ', ' + out[c].measured_share + '% measured)').join('\n'));
  if (DRY) return;
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n');
  console.log('score-build: wrote data/score.json as of ' + asOf);
})().catch(e => { console.error('score-build: ' + (e && e.stack || e)); process.exit(1); });
