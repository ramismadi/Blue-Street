#!/usr/bin/env node
/* Blue Street — data surprises (Claude's job; runs in GitHub Actions).

   Writes data/surprises.json: for each currency, its latest data releases
   and whether each beat, missed or matched the forecast. The score's growth
   driver and the "Data surprises" dots on each currency page read it.
   Replaced Hercules' hand-kept momentum file (Rami, 2026-11-17).

   How a release is judged, in order:
   1. Both the result and the forecast hold a number for the same measure:
      compare them, using the calendar's `better` ("higher" or "lower" is good
      for the currency). A gap under 0.05, or under 1% of the forecast for big
      numbers, counts as in line. Like is only compared with like: a composite
      PMI is never read against a manufacturing forecast, nor a monthly change
      against a yearly one (2026-12-21).
   2. Otherwise, the calendar's `outcome` line starts with "Beat", "Miss" or
      "In line".
   Only medium and high importance releases with a `better` direction count.
   Speeches and auctions without a forecast are left out.

   The calendar only keeps a few weeks, so the file keeps its own last six
   per currency and adds new ones as they print. `growth` is a second list of
   the last twelve releases about the economy itself (jobs, output, sales,
   confidence). The score's growth driver reads that one, so rate decisions and
   inflation reports no longer count as growth (2026-12-21).

   Usage: node tools/surprise-build.cjs [--dry] */
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = path.join(path.resolve(__dirname, '..'), 'data');
const OUT = path.join(DIR, 'surprises.json');
const DRY = process.argv.includes('--dry');
const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const WINDOW = 6, GROWTH_WINDOW = 12;

const load = f => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch (e) { return null; } };
/* The first number in a calendar value: "+0.3% m/m (BFS official)" → 0.3,
   "−1.2K" → -1.2, "-$361.4B" → -361.4. A range ("4.00-4.25%") gives its upper
   end, the way a target range is quoted. */
function firstNum(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  const t = String(v).replace(/[−–]/g, '-').replace(/(?:US|AU|CA|NZ|[AC])?[$€£¥]\s*/g, '');
  const range = t.match(/^\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*%/);
  if (range) return parseFloat(range[2]);
  const m = t.match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
}
/* Named parts of a value: "51.3 composite (mfg 52.2; services 51.7)" →
   {composite: 51.3, manufacturing: 52.2, services: 51.7}. */
const PART = { composite: 'composite', mfg: 'manufacturing', manufacturing: 'manufacturing', services: 'services' };
function parts(v) {
  const t = String(v || '').split(/\bprev\b/i)[0], out = {};
  const lead = t.match(/^\s*(-?\d+(?:\.\d+)?)\s+(composite|mfg|manufacturing|services)\b/i);
  if (lead) out[PART[lead[2].toLowerCase()]] = parseFloat(lead[1]);
  for (const m of t.matchAll(/\b(composite|mfg|manufacturing|services)\s+(-?\d+(?:\.\d+)?)/ig)) {
    const k = PART[m[1].toLowerCase()]; if (!(k in out)) out[k] = parseFloat(m[2]);
  }
  return out;
}
/* A value whose first word is a name ("mfg 54.0", "Unemployment 4.7%") is a
   forecast for that part only, not for the headline. */
const named = v => /^\s*[A-Za-z]/.test(String(v || ''));
/* The period a headline number covers, where the value says so. */
const per = v => { const m = String(v || '').split(/[(;,]/)[0].match(/\b([mqy])\/\1\b/i); return m ? m[1].toLowerCase() : null; };
const step = (a, f, better) => {
  const tol = Math.max(0.049, Math.abs(f) / 100), d = a - f;
  return Math.abs(d) < tol ? 0 : (d > 0) === (better === 'higher') ? 1 : -1;
};
function fromWords(e) {
  const o = String(e.outcome || '').trim().toLowerCase();
  if (/^beat/.test(o)) return 'beat';
  if (/^miss/.test(o)) return 'miss';
  if (/^(in line|in-line|inline|as expected|matched)/.test(o)) return 'inline';
  return null;
}
function judge(e) {
  const better = String(e.better || '').toLowerCase();
  if (better !== 'higher' && better !== 'lower') return null;
  if (named(e.actual) || named(e.forecast)) {
    const a = parts(e.actual), f = parts(e.forecast), both = Object.keys(f).filter(k => k in a);
    const sum = both.reduce((t, k) => t + step(a[k], f[k], better), 0);
    if (both.length && sum) return sum > 0 ? 'beat' : 'miss';
    return fromWords(e) || (both.length ? 'inline' : null);
  }
  const a = firstNum(e.actual), f = firstNum(e.forecast), pa = per(e.actual), pf = per(e.forecast);
  if (a != null && f != null && !(pa && pf && pa !== pf)) return { '1': 'beat', '0': 'inline', '-1': 'miss' }[step(a, f, better)];
  return fromWords(e);
}
/* Releases about the economy itself: jobs, output, sales, confidence. */
const ECONOMY = /employment|unemployment|jobless|payroll|job openings|jolts|\badp\b|\bgdp\b|retail sales|industrial produc|manufacturing|\bpmis?\b|\bism\b|durable goods|factory orders|housing starts|building permits|confidence|sentiment|climate|barometer|economic expectations|capital expenditure|household spending/i;
const NOT_ECONOMY = /decision|\bcpi\b|\bppi\b|\bpce\b|hicp|inflation|price|earnings|wage|labou?r cost|trade balance|current account|china|global dairy/i;
const isGrowth = title => ECONOMY.test(title) && !NOT_ECONOMY.test(title);
const short = v => v == null ? null : String(v).split(/[(;]/)[0].trim().slice(0, 24) || null;

module.exports = { firstNum, parts, judge, isGrowth };
if (require.main !== module) return;

const cal = load('calendar.json');
if (!cal || !Array.isArray(cal.events)) { console.error('surprise-build: data/calendar.json missing or malformed'); process.exit(1); }
const prev = load('surprises.json');
const seed = prev;
const kept = {};
CCYS.forEach(c => { kept[c] = {}; const old = ((seed || {}).currencies || {})[c] || {}; (old.growth || []).concat(old.recent || []).forEach(r => {
  kept[c][r.id] = { id: r.id, date: r.date, title: r.title, result: r.result, actual: prev ? r.actual : short(r.actual), forecast: prev ? r.forecast : short(r.forecast) };
}); });

let added = 0;
cal.events.forEach(e => {
  const c = String(e.ccy || '').toUpperCase();
  if (!kept[c] || !e.actual) return;
  if (!/^(medium|high)$/i.test(String(e.impact || ''))) return;
  const result = judge(e);
  if (!result) return;
  const date = String(e.ts || e.date || '').slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return;
  const row = { id: e.id || (c + '-' + date + '-' + e.title), date, title: e.title || '', result, actual: short(e.actual), forecast: short(e.forecast) };
  if (!kept[c][row.id]) added++;
  kept[c][row.id] = row;
});

const currencies = {};
CCYS.forEach(c => {
  const all = Object.values(kept[c]).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  currencies[c] = { recent: all.slice(0, WINDOW), growth: all.filter(r => isGrowth(r.title)).slice(0, GROWTH_WINDOW) };
});
const doc = {
  _about: 'Data surprises, built by tools/surprise-build.cjs from data/calendar.json (Claude). Newest first, last ' + WINDOW + ' medium or high importance releases per currency; growth: the last ' + GROWTH_WINDOW + ' about the economy itself.',
  updated: new Date().toISOString(), window: WINDOW, currencies
};
const summary = CCYS.map(c => c + ' ' + currencies[c].recent.map(r => r.result[0]).join('')).join('  ');
console.log('surprise-build: ' + added + ' new; ' + summary);
if (prev && JSON.stringify(prev.currencies) === JSON.stringify(currencies)) { console.log('surprise-build: nothing new'); process.exit(0); }
if (DRY) { console.log(JSON.stringify(doc, null, 1).slice(0, 1500)); process.exit(0); }
fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n');
console.log('surprise-build: wrote data/surprises.json');
