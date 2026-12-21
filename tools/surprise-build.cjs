#!/usr/bin/env node
/* Blue Street — data surprises (Claude's job; runs in GitHub Actions).

   Writes data/surprises.json: for each currency, its latest data releases
   and whether each beat, missed or matched the forecast. The score's growth
   driver and the "Data surprises" dots on each currency page read it.
   Replaced Hercules' hand-kept momentum file (Rami, 2026-11-17).

   How a release is judged, in order:
   1. Both the result and the forecast hold a number: compare them, using the
      calendar's `better` ("higher" or "lower" is good for the currency).
      A gap under 0.05, or under 1% of the forecast for big numbers, counts as in line.
   2. Otherwise, the calendar's `outcome` line starts with "Beat", "Miss" or
      "In line".
   Only medium and high importance releases with a `better` direction count.
   Speeches and auctions without a forecast are left out.

   The calendar only keeps a few weeks, so the file keeps its own last six
   per currency and adds new ones as they print.

   Two more lists (2026-12-21):
   - `growth`: the last six releases about growth, jobs and spending only, from
     the past 60 days. The score's growth driver and the site's dots read this,
     so an inflation print or a rate decision no longer counts as growth. Wages
     and prices are left out, a weekly series counts once, and Chinese data is
     left out of Australia's list.
   - `inflation`: each country's newest headline inflation rate (year on year)
     from the calendar, kept until a newer one prints. The score uses it when it
     is newer than the international series, which runs weeks behind.

   Usage: node tools/surprise-build.cjs [--dry] [--also file.json]
   --also reads a second calendar-shaped file first (to refill from history). */
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = path.join(path.resolve(__dirname, '..'), 'data');
const OUT = path.join(DIR, 'surprises.json');
const DRY = process.argv.includes('--dry');
const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
const WINDOW = 6, GROWTH_DAYS = 60;
const ALSO = process.argv.includes('--also') ? process.argv[process.argv.indexOf('--also') + 1] : null;
const GROWTH_CATS = /^(growth|jobs|employment|sentiment|retail|housing|manufacturing)$/;
const NOT_GROWTH = /^china\b|inflation|\bcpi\b|\bppi\b|price|earnings|\bwages?\b|labou?r cost|employment cost/i;
/* A weekly series counts once: its key drops the dates in brackets. */
const WEEKLY = /jobless claims|ADP weekly/i;

const load = f => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch (e) { return null; } };
/* The first number in a calendar value: "+0.3% m/m (BFS official)" → 0.3, "−1.2K" → -1.2.
   The minus can sit in front of a currency sign ("-$361.4B"), and thousands can have
   commas ("200,000"), so `full` also gives the value written out, for amounts. */
function firstNum(v) {
  if (v == null) return null;
  const m = String(v).replace(/[−–]/g, '-').match(/(-?)\s?(?:(?:US|C|A|NZ)?[$€£¥]\s?)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:([KMBT])\b|(bn|tn)\b)?/i);
  if (!m) return null;
  const n = parseFloat(m[1] + m[2].replace(/,/g, '')), unit = (m[3] || (m[4] || '')[0] || '').toUpperCase();
  return { n, full: unit || m[2].includes(',') ? n * ({ K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[unit] || 1) : null };
}
function judge(e) {
  const better = String(e.better || '').toLowerCase();
  if (better !== 'higher' && better !== 'lower') return null;
  const A = firstNum(e.actual), F = firstNum(e.forecast);
  if (A && F) {
    const both = A.full != null && F.full != null, a = both ? A.full : A.n, f = both ? F.full : F.n;
    const tol = Math.max(0.049, Math.abs(f) / 100), d = a - f;
    if (Math.abs(d) < tol) return 'inline';
    return (d > 0) === (better === 'higher') ? 'beat' : 'miss';
  }
  const o = String(e.outcome || '').trim().toLowerCase();
  if (/^beat/.test(o)) return 'beat';
  if (/^miss/.test(o)) return 'miss';
  if (/^(in line|in-line|inline|as expected|matched)/.test(o)) return 'inline';
  return null;
}
/* The headline year-on-year inflation rate in a national CPI release, and its month. */
const CPI_TITLE = { USD: /^US CPI\b/i, EUR: /^Euro ?zone CPI\b|^Euro ?zone flash CPI\b/i, GBP: /^UK CPI\b/i, JPY: /^Japan national CPI\b/i, CHF: /^(Swiss|Switzerland) CPI\b/i, CAD: /^Canada CPI\b/i, AUD: /^Australia CPI\b/i, NZD: /^(NZ|New Zealand) CPI\b/i };
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function headlineCpi(c, e, date) {
  if (!CPI_TITLE[c] || !CPI_TITLE[c].test(e.title || '')) return null;
  /* Read clause by clause and skip any clause about a narrower measure (core,
     trimmed, services), so "core 0.5% y/y" is never taken for the headline.
     If `actual` only has the monthly change, try the `outcome` line. */
  const read = (s, bare) => {
    const cl = String(s || '').replace(/[−–]/g, '-').split(/[;(),]|\s[-—]\s| vs /);
    for (const x of cl) { const h = x.match(/headline ([+-]?\d+(?:\.\d+)?)%(\s*y\/y)?(?!\s*[qm]\/[qm])/i); if (h && (h[2] || bare)) return h[1]; }
    for (const x of cl) {
      if (/core|trim|median|common|services|energy|cpih|fcst|forecast|prior|prev/i.test(x)) continue;
      const v = x.match(/([+-]?\d+(?:\.\d+)?)% y\/y/i) || x.match(/y\/y ([+-]?\d+(?:\.\d+)?)%/i); if (v) return v[1];
    }
    return null;
  };
  const v = read(e.actual, /% y\/y/i.test(e.actual)) || read(e.outcome, false), m = v ? [v, v] : null;
  const p = String(e.title).match(/\(([A-Za-z]{3})[a-z]*\b/), q = String(e.title).match(/\(Q([1-4])/);
  const mo = q ? q[1] * 3 : p ? MON.indexOf(p[1].toLowerCase()) + 1 : 0;
  if (!m || !mo) return null;
  const rate = parseFloat(m[1]); if (!(rate > -5 && rate < 20)) return null;
  const y = +date.slice(0, 4) - (mo > +date.slice(5, 7) ? 1 : 0);
  return { period: y + '-' + String(mo).padStart(2, '0'), rate, released: date, id: e.id };
}
const short = v => v == null ? null : String(v).split(/[(;]/)[0].trim().slice(0, 24) || null;

const cal = load('calendar.json');
if (!cal || !Array.isArray(cal.events)) { console.error('surprise-build: data/calendar.json missing or malformed'); process.exit(1); }
const prev = load('surprises.json');
const seed = prev;
const kept = {}, grow = {}, infl = {};
CCYS.forEach(c => {
  const was = ((seed || {}).currencies || {})[c] || {};
  grow[c] = {}; (was.growth || []).forEach(r => { grow[c][r.id] = r; }); infl[c] = was.inflation || null;
  kept[c] = {}; ((((seed || {}).currencies || {})[c] || {}).recent || []).forEach(r => {
  kept[c][r.id] = { id: r.id, date: r.date, title: r.title, result: r.result, actual: prev ? r.actual : short(r.actual), forecast: prev ? r.forecast : short(r.forecast) };
}); });

let added = 0;
let events = cal.events;
if (ALSO) { const x = JSON.parse(fs.readFileSync(ALSO, 'utf8')); events = (x.events || Object.values(x)).concat(events); }
events.forEach(e => {
  const c = String(e.ccy || '').toUpperCase();
  if (!kept[c] || !e.actual) return;
  const date = String(e.ts || e.date || '').slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return;
  const cpi = headlineCpi(c, e, date);
  if (cpi && (!infl[c] || cpi.period > infl[c].period || (cpi.period === infl[c].period && cpi.released >= infl[c].released))) infl[c] = cpi;
  if (!/^(medium|high)$/i.test(String(e.impact || ''))) return;
  const result = judge(e);
  if (!result) return;
  const row = { id: e.id || (c + '-' + date + '-' + e.title), date, title: e.title || '', result, actual: short(e.actual), forecast: short(e.forecast) };
  if (!kept[c][row.id]) added++;
  kept[c][row.id] = row;
  if (GROWTH_CATS.test(String(e.category || '')) && !NOT_GROWTH.test(row.title)) grow[c][row.id] = row; else delete grow[c][row.id];
});

const currencies = {};
CCYS.forEach(c => {
  const newest = o => Object.values(o).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  const seen = {}, cut = new Date(Date.now() - GROWTH_DAYS * 864e5).toISOString().slice(0, 10);
  currencies[c] = {
    recent: newest(kept[c]).slice(0, WINDOW),
    growth: newest(grow[c]).filter(r => {
      if (r.date < cut) return false;
      const w = r.title.match(WEEKLY); if (!w) return true;
      const k = w[0].toLowerCase(); return seen[k] ? false : (seen[k] = true);
    }).slice(0, WINDOW),
    inflation: infl[c]
  };
});
const doc = {
  _about: 'Data surprises, built by tools/surprise-build.cjs from data/calendar.json (Claude). Newest first, last ' + WINDOW + ' medium or high importance releases per currency; growth = growth, jobs and spending only (past ' + GROWTH_DAYS + ' days); inflation = newest headline rate in the calendar.',
  updated: new Date().toISOString(), window: WINDOW, currencies
};
const summary = CCYS.map(c => c + ' ' + currencies[c].growth.map(r => r.result[0]).join('') + (infl[c] ? ' ' + infl[c].rate + '% ' + infl[c].period : '')).join('  ');
console.log('surprise-build: ' + added + ' new; ' + summary);
if (prev && JSON.stringify(prev.currencies) === JSON.stringify(currencies)) { console.log('surprise-build: nothing new'); process.exit(0); }
if (DRY) { console.log(JSON.stringify(doc, null, 1).slice(0, 1500)); process.exit(0); }
fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n');
console.log('surprise-build: wrote data/surprises.json');
