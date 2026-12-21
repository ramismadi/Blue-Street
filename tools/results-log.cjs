#!/usr/bin/env node
/* Blue Street — every result, kept for good (Claude's job; runs in GitHub Actions).

   Adds each release in data/calendar.json that has a result to data/history/results.csv, one line per
   release, with the figure, its unit and the forecast as plain numbers. The calendar forgets after two
   weeks and surprises.json keeps six per currency; this file is the memory the score can be tested on.
   A line is corrected if the calendar corrects its figure. Lines are never removed.

   Usage: node tools/results-log.cjs [--dry] [--from-git]   (--from-git also reads old versions of the calendar) */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = process.env.BS_ROOT || path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'data', 'history', 'results.csv');
const DRY = process.argv.includes('--dry');
const COLS = ['date', 'id', 'ccy', 'title', 'category', 'value', 'unit', 'basis', 'forecast', 'previous', 'better', 'impact', 'source', 'fetched'];

/* "+0.3% m/m (core +0.2%)" -> { v: 0.3, unit: "%", basis: "m/m" } */
function parse(x) {
  if (x == null) return { v: null };
  const s = String(x).replace(/[−–](?=\s?[\d$£€¥])/g, '-');
  const m = /(-|\+)?\s?([$£€¥])?(-)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(%|pp|bp|bps|K|M|B|T|bn|mn|tn)?(?![\d.])/.exec(s);
  if (!m) return { v: null };
  const v = parseFloat(m[4].replace(/,/g, '')) * (m[1] === '-' || m[3] === '-' ? -1 : 1);
  return { v, unit: (m[2] || '') + (m[5] || ''), basis: ((/\b([mqy]\/[mqy]|3m\/3m|ann\.)/i.exec(s.slice(m.index, m.index + 40)) || [])[1] || '').toLowerCase() };
}
const cell = v => { v = v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); return /[",]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
function read() {
  const rows = {};
  let t = ''; try { t = fs.readFileSync(OUT, 'utf8'); } catch (e) { return rows; }
  t.trim().split(/\r?\n/).slice(1).forEach(l => { const c = []; l.replace(/("(?:[^"]|"")*"|[^,]*)(,|$)/g, (_, a) => { c.push(a.startsWith('"') ? a.slice(1, -1).replace(/""/g, '"') : a); return ''; }); const o = {}; COLS.forEach((k, i) => { o[k] = c[i] || ''; }); rows[o.id] = o; });
  return rows;
}
function add(rows, cal, seen) {
  (cal.events || []).forEach(e => {
    if (e.actual == null || /speech|auction/.test(e.category || '') || /speaks|press conference|minutes|\breport\b.*(iea|opec|monthly)|(iea|opec).*report|stability review|outlook/i.test(e.title || '')) return;
    const a = parse(e.actual); if (a.v == null) return;
    /* A monthly result next to a yearly forecast is not a comparison: leave it out. */
    const like = x => x.v != null && !(x.basis && a.basis && x.basis !== a.basis) && !(x.unit && a.unit && x.unit !== a.unit) ? x.v : '';
    const old = rows[e.id];
    const src = (e.sources || []).map(s => typeof s === 'string' ? s : s.url || s.label).filter(Boolean)[0] || '';
    const row = { date: (e.ts || e.date || '').slice(0, 10), id: e.id, ccy: e.ccy, title: e.title, category: e.category, value: a.v, unit: a.unit, basis: a.basis || (/([mqy]\/[mqy])/i.exec(e.title || '') || [])[1] || '',
      forecast: like(parse(e.forecast)), previous: like(parse(e.previous)), better: e.better || '', impact: e.impact || '', source: src, fetched: old ? old.fetched : (seen || new Date().toISOString()).slice(0, 16) + 'Z' };
    /* 194,000 claims next to a forecast of 200 (thousand). */
    if (row.forecast && Math.abs(row.value / row.forecast) > 300 && Math.abs(row.value) > 5000) { row.value = +(row.value / 1000).toFixed(3); row.unit += 'K'; }
    rows[e.id] = row;
  });
}
const rows = read(), n0 = Object.keys(rows).length, before = JSON.stringify(rows);
if (process.argv.includes('--from-git')) {
  cp.execSync('git log --reverse --format=%H,%cI -- data/calendar.json', { cwd: ROOT, maxBuffer: 1 << 26 }).toString().trim().split('\n').forEach(l => {
    const [h, at] = l.split(',');
    try { add(rows, JSON.parse(cp.execSync('git show ' + h + ':data/calendar.json', { cwd: ROOT, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] })), new Date(at).toISOString()); } catch (e) { /* a broken old version */ }
  });
}
add(rows, JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'calendar.json'), 'utf8')));
const list = Object.values(rows).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1);
console.log('results-log: ' + (list.length - n0) + ' new, ' + list.length + ' in all' + (list.length ? ', ' + list[0].date + ' to ' + list[list.length - 1].date : ''));
if (!DRY && JSON.stringify(rows) !== before) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, COLS.join(',') + '\n' + list.map(r => COLS.map(k => cell(r[k])).join(',')).join('\n') + '\n'); }
