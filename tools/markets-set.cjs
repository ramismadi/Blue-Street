#!/usr/bin/env node
/* Blue Street — market levels (Claude's job; each edition runs it).

   Writes data/markets.json from the few numbers an edition looked up. The run
   gives the seven dollar pairs, the dollar index, oil, gold and US yields; this
   script works out the cross pairs and the day's change, refuses anything that
   doesn't add up, and REPLACES the old readings, so the file can't grow.

   Usage: node tools/markets-set.cjs input.json [--close] [--dry]
     --close  the New York close edition: these levels become the base that the
              next day's changes are measured from.
   input.json:
     {"as_of":"2026-12-28T01:12:00-06:00",
      "levels":{"EURUSD":{"value":1.0709,"source":"Reuters, 1:10 AM CT; checked with Investing.com"}, ...},
      "pricing":{"fed":{"move":"hike","prob":0.83,"source":"CME FedWatch via Reuters, December 21","as_of":"2026-12-21"}, ...}}
   Leave out a level you couldn't confirm: its last reading stays, with its own
   time. A move bigger than the limit below needs "confirmed":true (a second source). */
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = process.env.BS_DATA || path.join(path.resolve(__dirname, '..'), 'data');
const OUT = path.join(DIR, 'markets.json');
const args = process.argv.slice(2), DRY = args.includes('--dry'), CLOSE = args.includes('--close');
const file = args.find(a => !a.startsWith('--'));

/* id: [decimals, biggest believable move since the last reading, in %] */
const ASK = {
  DXY: [2, 1.5], EURUSD: [4, 1.5], GBPUSD: [4, 1.5], USDJPY: [2, 2], USDCHF: [4, 1.5], AUDUSD: [4, 2], USDCAD: [4, 1.5], NZDUSD: [4, 2],
  BRENT: [2, 6], WTI: [2, 6], XAUUSD: [0, 3], US2Y: [3, 4], US10Y: [3, 4]
};
/* cross: [decimals, first pair, how, second pair] */
const CROSS = {
  EURGBP: [4, 'EURUSD', '/', 'GBPUSD'], EURJPY: [2, 'EURUSD', '*', 'USDJPY'], GBPJPY: [2, 'GBPUSD', '*', 'USDJPY'],
  AUDJPY: [2, 'AUDUSD', '*', 'USDJPY'], EURCHF: [4, 'EURUSD', '*', 'USDCHF']
};
const ORDER = ['DXY', 'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD', 'EURGBP', 'EURJPY', 'GBPJPY', 'AUDJPY', 'EURCHF', 'BRENT', 'WTI', 'XAUUSD', 'US2Y', 'US10Y'];
const BANKS = ['fed', 'ecb', 'boe', 'boj', 'boc', 'rba', 'rbnz', 'snb'];
const MAX_SOURCE = 160;

const bad = [], notes = [];
const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v)); return isFinite(n) ? n : null; };
const day = s => String(s || '').slice(0, 10);
let inp; try { inp = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error('markets-set: cannot read the input file (' + (e && e.message) + ')'); process.exit(1); }
let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { /* first run */ }
const was = {}; (old.levels || []).forEach(l => { was[l.id] = l; });
const base = Object.assign({}, old.base || {});
const now = new Date();
const at = new Date(inp.as_of);
if (isNaN(at) || at > new Date(now.getTime() + 5 * 60e3) || now - at > 12 * 3600e3) bad.push('as_of must be the time you read the prices, within the last 12 hours');

const got = {};
Object.entries(inp.levels || {}).forEach(([id, x]) => {
  if (CROSS[id]) { notes.push(id + ' ignored: the script works out cross pairs'); return; }
  if (!ASK[id]) { bad.push(id + ': not a level the site uses'); return; }
  const v = num(x && x.value), src = String((x && x.source) || '').trim();
  if (v == null || v <= 0) { bad.push(id + ': no number'); return; }
  if (!src) { bad.push(id + ': every number needs a source'); return; }
  if (src.length > MAX_SOURCE) { bad.push(id + ': source is ' + src.length + ' characters; name the publisher and time only (' + MAX_SOURCE + ' at most)'); return; }
  const p = was[id] && num(was[id].value);
  if (p) {
    const mv = Math.abs(v / p - 1) * 100;
    if (mv > 40) { bad.push(id + ': ' + v + ' against ' + p + ' last time looks like the wrong pair or decimal point'); return; }
    if (mv > ASK[id][1] && x.confirmed !== true) { bad.push(id + ': moved ' + mv.toFixed(1) + '% since the last reading (' + p + '). Check a second source, then add "confirmed": true'); return; }
  }
  got[id] = { v, src };
});
const val = id => got[id] ? got[id].v : (was[id] ? num(was[id].value) : null);
if (val('BRENT') && val('WTI') && (got.BRENT || got.WTI)) {
  const gap = val('BRENT') - val('WTI'), o = was.BRENT && was.WTI ? num(was.BRENT.value) - num(was.WTI.value) : gap;
  if (Math.abs(gap - o) > 2.5 && !((inp.levels.WTI || {}).confirmed && (inp.levels.BRENT || {}).confirmed)) bad.push('Brent less WTI is ' + gap.toFixed(2) + ', was ' + o.toFixed(2) + ': one of them is probably a different contract or time. Read both at the same moment, then mark both "confirmed": true');
}
if (bad.length) { console.error('markets-set: nothing written. Fix these:\n - ' + bad.join('\n - ')); process.exit(1); }

const iso = inp.as_of, levels = [];
const chg = (id, v) => { const b = base[id] && num(base[id].value); return b ? ((v / b - 1) * 100) : null; };
const row = (id, v, dp, asOf, source) => { const c = chg(id, v); levels.push({ id, value: v.toFixed(dp), chg_pct: c == null ? null : (Math.abs(c) < 0.005 ? 0 : c).toFixed(2), as_of: asOf, source }); };
/* First run after the switch: the file has no base yet, so undo the last change to find the close it was measured from. */
ORDER.forEach(id => { if (!base[id] && was[id] && num(was[id].value) && num(was[id].chg_pct) != null) base[id] = { value: +(num(was[id].value) / (1 + num(was[id].chg_pct) / 100)).toFixed(6), date: null }; });
ORDER.forEach(id => {
  if (CROSS[id]) {
    const [dp, a, how, b] = CROSS[id];
    if (got[a] || got[b]) row(id, how === '*' ? val(a) * val(b) : val(a) / val(b), dp, iso, 'Worked out from ' + a.slice(0, 3) + '/' + a.slice(3) + ' and ' + b.slice(0, 3) + '/' + b.slice(3));
    else if (was[id]) levels.push(keep(was[id]));
    return;
  }
  if (got[id]) row(id, got[id].v, ASK[id][0], iso, got[id].src);
  else if (was[id]) { levels.push(keep(was[id])); notes.push(id + ' not given: kept ' + was[id].value + ' from ' + was[id].as_of); }
});
function keep(l) { const s = String(l.source || ''); return Object.assign({}, l, { source: s.length > MAX_SOURCE ? 'Carried over from an earlier run' : s }); }

const oldP = {}; (old.pricing || []).forEach(p => { oldP[p.bank] = p; });
let dates = {}; try { dates = JSON.parse(fs.readFileSync(path.join(DIR, 'bank-dates.json'), 'utf8')).banks || {}; } catch (e) { /* optional */ }
const nextOf = b => ((dates[b] || {}).decisions || []).find(d => d >= day(now.toISOString())) || null;
const pricing = [];
BANKS.forEach(b => {
  const p = (inp.pricing || {})[b];
  if (p) {
    const pr = p.prob == null ? null : num(p.prob), src = String(p.source || '').trim();
    if (!/^(hike|cut|hold)$/.test(p.move || '')) { bad.push(b + ': move must be hike, cut or hold'); return; }
    if (pr != null && !(pr >= 0 && pr <= 1)) { bad.push(b + ': prob runs from 0 to 1'); return; }
    if (!src || src.length > MAX_SOURCE) { bad.push(b + ': odds need a short source (' + MAX_SOURCE + ' characters at most)'); return; }
    if (!/^\d{4}-\d\d-\d\d/.test(p.as_of || '')) { bad.push(b + ': odds need the date they were true (as_of)'); return; }
    pricing.push({ bank: b, meeting: p.meeting || nextOf(b), move: p.move, prob: pr, source: src, as_of: p.as_of });
  } else if (oldP[b]) pricing.push(keep(oldP[b]));
  const cur = pricing.find(x => x.bank === b);
  if (cur) { const age = Math.floor((now - Date.parse(day(cur.as_of))) / 864e5); if (age > 3) notes.push(b + ' odds are ' + age + ' days old: look them up, or say their date in the words'); if (nextOf(b) && cur.meeting && cur.meeting < day(now.toISOString())) notes.push(b + ' odds are for a meeting that has passed (' + cur.meeting + ')'); }
});
if (bad.length) { console.error('markets-set: nothing written. Fix these:\n - ' + bad.join('\n - ')); process.exit(1); }

if (CLOSE) levels.forEach(l => { if (l.as_of === iso) base[l.id] = { value: num(l.value), date: day(iso) }; });
const doc = { _about: 'Market levels and rate odds (Claude; tools/markets-set.cjs, each edition). Replaced every run, never appended.', updated: iso, base, levels, pricing };
levels.forEach(l => console.log(l.id.padEnd(7) + l.value.padStart(9) + (l.chg_pct == null ? '' : '  ' + (+l.chg_pct > 0 ? '+' : '') + l.chg_pct + '%')));
notes.forEach(n => console.log('note: ' + n));
if (DRY) process.exit(0);
fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n');
console.log('markets-set: wrote markets.json (' + Math.round(fs.statSync(OUT).size / 1024) + ' KB)');
