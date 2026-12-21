#!/usr/bin/env node
/* Blue Street — the calendar (Claude's job; runs in GitHub Actions).

   Keeps data/calendar.json and the meeting dates in data/banks.json current:
   1. Adds this week's events, times, forecasts and last readings from
      ForexFactory's public weekly export.
   2. Adds each central bank decision from data/bank-dates.json (the banks' own
      published dates) and sets next_meeting in banks.json.
   3. Drops events older than 14 days.
   Results, `outcome`, `why`, `if_beat` and `if_miss` are written by the editions and the
   News read. This script never changes a line they wrote, and never adds a result.
   If the feed is down, steps 2 and 3 still run.

   Usage: node tools/calendar-build.cjs [--dry] [--feed file.json]   (BS_DATA, BS_NOW for tests) */
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = process.env.BS_DATA || path.join(path.resolve(__dirname, '..'), 'data');
const args = process.argv.slice(2), DRY = args.includes('--dry');
const FEED_FILE = args.includes('--feed') ? args[args.indexOf('--feed') + 1] : null;
const NOW = process.env.BS_NOW ? new Date(process.env.BS_NOW) : new Date();
const FEEDS = ['https://nfs.faireconomy.media/ff_calendar_thisweek.json', 'https://nfs.faireconomy.media/ff_calendar_nextweek.json'];
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; BlueStreet-calendar/1.0; +https://github.com/ramismadi/Blue-Street)' };
const KEEP_DAYS = 14, AHEAD_DAYS = 14;
const DAY = 864e5;
const read = f => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch (e) { return null; } };

const PLACE = { USD: 'US', EUR: 'Eurozone', GBP: 'UK', JPY: 'Japan', CHF: 'Swiss', CAD: 'Canada', AUD: 'Australia', NZD: 'New Zealand', CNY: 'China' };
const SLUG = { USD: 'us', EUR: 'eur', GBP: 'gb', JPY: 'jp', CHF: 'chf', CAD: 'cad', AUD: 'aud', NZD: 'nzd', CNY: 'cny' };
const RANK = { low: 0, medium: 1, high: 2 };

/* One line per kind of release: [kind, how to recognise it, plain name, category,
   which way is good for the currency, how much it matters (by currency, or * for all)].
   First match wins, so the narrower ones come first. */
const KINDS = [
  ['decision', /^(federal funds rate|fomc decision|main refinancing rate|ecb decision|official bank rate|boe decision|boj policy rate|boj decision|overnight rate|boc decision|cash rate|rba decision|official cash rate|rbnz decision|snb policy rate|snb decision)$/i, null, 'central-bank', 'higher', { '*': 'high' }],
  ['presser', /press conference|presser/i, null, 'central-bank', null, { '*': 'high' }],
  ['minutes', /meeting minutes|summary of deliberations|meeting accounts|summary of opinions/i, null, 'central-bank', null, { '*': 'medium', JPY: 'low' }],
  ['speech', /\b(speaks|testifies|speech|testimony)\b/i, null, 'speech', null, { '*': 'low' }],
  ['tokyo-cpi', /tokyo.*cpi/i, 'Tokyo core CPI y/y', 'inflation', 'higher', { '*': 'medium' }],
  ['trimmed-cpi', /(trimmed|median|common) (mean )?cpi/i, null, 'inflation', 'higher', { '*': 'medium' }],
  ['de-cpi', /german.*cpi|cpi.*german/i, 'German CPI m/m', 'inflation', 'higher', { '*': 'medium' }],
  ['regional-cpi', /(french|spanish|italian|state|boj core).*cpi|cpi.*(french|spanish|italian)/i, null, 'inflation', 'higher', { '*': 'low' }],
  ['core-cpi', /core (cpi|hicp)(?!.*national)/i, 'core CPI', 'inflation', 'higher', { '*': 'medium', USD: 'high', JPY: 'medium' }],
  ['cpi', /\bcpi\b|\bhicp\b|consumer price/i, 'CPI', 'inflation', 'higher', { '*': 'high', CHF: 'medium', JPY: 'medium', CNY: 'medium' }],
  ['pce', /pce price/i, 'core PCE price index', 'inflation', 'higher', { '*': 'high' }],
  ['core-ppi', /core ppi/i, 'core PPI m/m', 'inflation', 'higher', { '*': 'low' }],
  ['ppi', /\bppi\b|producer price/i, 'PPI', 'inflation', 'higher', { '*': 'low', USD: 'medium' }],
  ['nfp', /non-?farm (employment change|payrolls)|^us jobs report/i, 'jobs report', 'jobs', 'higher', { '*': 'high' }, /adp/i],
  ['adp-weekly', /adp weekly/i, 'ADP weekly employment change', 'jobs', 'higher', { '*': 'low' }],
  ['adp', /\badp\b/i, 'ADP private jobs', 'jobs', 'higher', { '*': 'medium' }],
  ['claims', /unemployment claims|jobless claims/i, 'initial jobless claims', 'jobs', 'lower', { '*': 'medium' }],
  ['jolts', /jolts/i, 'job openings (JOLTS)', 'jobs', 'higher', { '*': 'medium' }],
  ['earnings', /average (hourly )?earnings|wage price|labor cash earnings|wage growth/i, 'wage growth', 'jobs', 'higher', { '*': 'medium' }],
  ['jobs', /employment change/i, 'employment change', 'jobs', 'higher', { '*': 'high', EUR: 'low', USD: 'medium' }],
  ['unemployment', /unemployment rate/i, 'unemployment rate', 'jobs', 'lower', { '*': 'medium', USD: 'high', GBP: 'high', CAD: 'high', AUD: 'medium', NZD: 'high', JPY: 'low', EUR: 'low' }],
  ['gdp-price', /gdp price/i, null, 'inflation', null, { '*': 'skip' }],
  ['gdp-final', /(final|third|revised) gdp|gdp.*\b(final|third)\b/i, 'GDP q/q (final)', 'growth', 'higher', { '*': 'medium', USD: 'high' }],
  ['gdp', /\bgdp\b/i, 'GDP', 'growth', 'higher', { '*': 'high', EUR: 'medium', CHF: 'medium', CAD: 'medium', CNY: 'medium' }],
  ['core-retail', /core retail/i, null, 'growth', 'higher', { '*': 'skip' }],
  ['retail', /retail sales/i, 'retail sales m/m', 'growth', 'higher', { '*': 'medium', EUR: 'low', CHF: 'low', JPY: 'low', CNY: 'low' }],
  ['core-durable', /core durable/i, null, 'growth', 'higher', { '*': 'skip' }],
  ['durable', /durable goods/i, 'durable goods orders m/m', 'growth', 'higher', { '*': 'medium' }],
  ['ism-services', /ism (services|non-manufacturing) pmi/i, 'ISM services index', 'growth', 'higher', { '*': 'high' }],
  ['ism', /ism manufacturing pmi/i, 'ISM manufacturing index', 'growth', 'higher', { '*': 'high' }],
  ['ism-prices', /ism manufacturing prices/i, null, 'inflation', 'higher', { '*': 'low' }],
  ['flash-services', /flash services pmi/i, 'flash services PMI', 'growth', 'higher', { '*': 'medium' }],
  ['flash-pmi', /flash.*pmis?/i, 'flash manufacturing PMI', 'growth', 'higher', { '*': 'medium', JPY: 'low' }],
  ['pmi', /\bpmi\b/i, null, 'growth', 'higher', { '*': 'low' }],
  ['tankan-services', /tankan.*non-?manufacturing/i, 'Tankan large services index', 'sentiment', 'higher', { '*': 'low' }],
  ['tankan', /tankan/i, 'Tankan large manufacturers index', 'sentiment', 'higher', { '*': 'medium' }],
  ['ifo', /\bifo\b/i, 'German ifo business climate', 'sentiment', 'higher', { '*': 'medium' }],
  ['zew-de', /german zew/i, 'German ZEW economic sentiment', 'sentiment', 'higher', { '*': 'medium' }],
  ['uom', /uom consumer sentiment|university of michigan/i, 'University of Michigan consumer sentiment', 'sentiment', 'higher', { '*': 'medium' }],
  ['uom-inflation', /uom inflation/i, null, 'inflation', null, { '*': 'low' }],
  ['confidence', /consumer confidence/i, 'consumer confidence', 'sentiment', 'higher', { '*': 'low', USD: 'medium', EUR: 'medium' }],
  ['philly', /philly fed/i, 'Philadelphia Fed manufacturing index', 'growth', 'higher', { '*': 'low' }],
  ['empire', /empire state/i, 'New York Fed manufacturing index', 'growth', 'higher', { '*': 'low' }],
  ['ip', /industrial production/i, 'industrial production m/m', 'growth', 'higher', { '*': 'low', USD: 'medium' }],
  ['trade', /trade balance/i, 'trade balance', 'trade', 'higher', { '*': 'low', USD: 'medium', AUD: 'medium' }],
  ['current-account', /current account/i, 'current account', 'trade', 'higher', { '*': 'low' }],
  ['new-homes', /new home sales/i, 'new home sales', 'housing', 'higher', { '*': 'low' }],
  ['existing-homes', /existing home sales/i, 'existing home sales', 'housing', 'higher', { '*': 'low' }],
  ['oil-stocks', /crude oil inventories|eia crude/i, 'oil stocks (EIA)', 'energy', null, { '*': 'low' }],
  ['gdt', /gdt price|dairy trade/i, 'Global Dairy Trade price index', 'commodities', 'higher', { '*': 'low' }],
  ['lpr', /loan prime rate/i, 'loan prime rate', 'rates', null, { '*': 'low' }],
  ['credit', /private sector credit/i, null, 'growth', 'higher', { '*': 'low' }],
  ['income', /personal (income|spending)/i, null, 'growth', null, { '*': 'skip' }]
];
/* When a release comes in several versions, keep the first of these that is there. */
const PREFER = { cpi: [/y\/y/i, /m\/m/i], 'core-cpi': [/m\/m/i, /y\/y/i], gdp: [/q\/q/i, /m\/m/i], ppi: [/m\/m/i], lpr: [/1-y/i], pce: [/core/i], earnings: [/3m|m\/m/i], decision: [/./] };

const country = t => /german/i.test(t) ? 'German' : /french/i.test(t) ? 'French' : /italian/i.test(t) ? 'Italian' : /spanish/i.test(t) ? 'Spanish' : null;
function kindOf(title) {
  for (const k of KINDS) if (k[1].test(title) && !(k[6] && k[6].test(title))) return k;
  return null;
}
const weight = (k, ccy) => k[5][ccy] || k[5]['*'];
/* A national figure of a euro member is a separate release from the euro-area one. */
const keyOf = (title, ccy) => { const k = kindOf(title); if (!k) return null; const c = country(title); return k[0] + (ccy === 'EUR' && c && !/^(de-|ifo|zew-de|regional)/.test(k[0]) ? ':' + c : ''); };
const wordsOf = t => new Set(String(t).toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !/^(speaks|president|governor|member|chair|fomc|with|from|data)$/.test(w)));
const alike = (a, b) => { const A = wordsOf(a), B = wordsOf(b); if (!A.size || !B.size) return 0; let n = 0; A.forEach(w => { if (B.has(w)) n++; }); return n / Math.min(A.size, B.size); };

function same(e, n) {
  if (e.ccy !== n.ccy) return false;
  const gap = Math.abs(Date.parse(e.ts || e.date) - Date.parse(n.ts));
  const a = keyOf(e.title, e.ccy), b = n._key;
  if (n._kind === 'speech' || a === 'speech') return a === b && gap < 1.5 * DAY && alike(e.title, n.title) >= 0.5;
  if (a && b) return a === b && gap < 1.5 * DAY;
  return gap < DAY && alike(e.title, n.title) >= 0.6;
}

function plainTitle(raw, ccy, k) {
  const unit = (/([mqy]\/[mqy])/i.exec(raw) || [])[1], c = country(raw);
  const place = c || PLACE[ccy];
  if (k && k[2]) { const name = k[2]; const t = /^(German|Tokyo)/.test(name) ? name : place + ' ' + name; return unit && !/[mqy]\/[mqy]/.test(t) ? t + ' ' + unit : t; }
  if (k && (k[0] === 'speech' || k[0] === 'presser')) return raw.replace(/\bBOJ\b/, 'BoJ').replace(/\bBOE\b/, 'BoE').replace(/\bBOC\b/, 'BoC').replace(/\bGov\b/, 'Governor');
  if (k && k[0] === 'minutes') return raw.replace(/^Monetary Policy Meeting Minutes$/, ({ AUD: 'RBA', JPY: 'BoJ' }[ccy] || place) + ' meeting minutes').replace(/\bBOC\b/, 'BoC');
  return c || new RegExp('^' + place, 'i').test(raw) ? raw : place + ' ' + raw;
}

function fromFeed(rows) {
  const out = [], pick = {};
  rows.forEach(r => {
    const ccy = String(r.country || '').toUpperCase();
    if (!PLACE[ccy] || /holiday/i.test(r.impact || '')) return;
    const at = new Date(r.date); if (isNaN(at)) return;
    const ff = { high: 'high', medium: 'medium', low: 'low' }[String(r.impact).toLowerCase()] || 'low';
    const k = kindOf(r.title || '');
    if (!k && ff === 'low') return;                       // small releases nobody trades on
    const w = k ? weight(k, ccy) : ff;
    if (w === 'skip') return;
    if (k && k[0] === 'speech' && ff === 'low' && !/\b(gov|governor|president|chair)\b/i.test(r.title)) return;
    if (k && (k[0] === 'pmi' || k[0] === 'regional-cpi') && ff === 'low') return;
    const n = { ccy, ts: at.toISOString().replace('.000Z', 'Z'), impact: RANK[w] >= RANK[ff] ? w : ff, category: k ? k[3] : 'data', title: plainTitle(r.title, ccy, k), better: k ? k[4] : null,
      forecast: r.forecast || null, previous: r.previous || null, _raw: r.title, _kind: k ? k[0] : null, _key: keyOf(r.title, ccy) };
    const slot = n._key && !['speech', 'presser', 'minutes'].includes(n._kind) ? ccy + '|' + n._key + '|' + n.ts.slice(0, 10) : null;
    if (slot && pick[slot]) {
      const order = PREFER[n._kind] || [], score = x => { const i = order.findIndex(p => p.test(x._raw)); return i < 0 ? 99 : i; };
      if (score(n) < score(pick[slot])) { out.splice(out.indexOf(pick[slot]), 1, n); pick[slot] = n; }
      return;
    }
    if (slot) pick[slot] = n;
    out.push(n);
  });
  return out;
}

/* Local clock time in a zone -> UTC instant. */
function utc(date, time, zone) {
  const guess = Date.parse(date + 'T' + time + ':00Z');
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const off = t => { const p = {}; f.formatToParts(new Date(t)).forEach(x => { p[x.type] = x.value; }); return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - t; };
  let t = guess - off(guess); t = guess - off(t);
  return new Date(t).toISOString().replace('.000Z', 'Z');
}
const localDay = zone => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(NOW);

(async () => {
  const cal = read('calendar.json'), banks = read('banks.json'), dates = read('bank-dates.json');
  if (!cal || !Array.isArray(cal.events)) { console.error('calendar-build: data/calendar.json missing or malformed'); process.exit(1); }
  const before = JSON.stringify(cal.events), banksBefore = JSON.stringify(banks);
  let rows = [], fed = 0;
  if (FEED_FILE) { rows = JSON.parse(fs.readFileSync(FEED_FILE, 'utf8')); fed = 1; }
  else for (const url of FEEDS) {
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
      const r = await fetch(url, { headers: UA, signal: ctl.signal }); clearTimeout(t);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(); if (!Array.isArray(j)) throw new Error('not a list');
      rows = rows.concat(j); fed++; console.log('feed: ' + j.length + ' events from ' + url.split('/').pop());
    } catch (e) { console.log('feed: ' + url.split('/').pop() + ' unavailable (' + (e && e.message) + ')'); }
  }

  const made = [];
  /* Central bank decisions, from the banks' own dates. */
  Object.entries((dates && dates.banks) || {}).forEach(([id, b]) => {
    const today = localDay(b.zone), next = b.decisions.find(d => d >= today);
    if (!next) { console.log('WARNING ' + id + ': no dates left in bank-dates.json'); return; }
    const row = ((banks && banks.banks) || []).find(x => x.id === id);
    if (row) {
      const eve = new Date(Date.parse(next) - DAY).toISOString().slice(0, 10);
      const nm = b.two_day ? { start: eve, end: next } : { start: next };
      if (JSON.stringify(row.next_meeting) !== JSON.stringify(nm)) { console.log(id + ': next decision ' + next + (row.next_meeting ? ' (was ' + (row.next_meeting.end || row.next_meeting.start) + ')' : '')); row.next_meeting = nm; }
    }
    const late = b.decisions.filter(d => d < today).pop();
    if (row && late && !(row.last_move && Math.abs(Date.parse(row.last_move.date) - Date.parse(late)) <= DAY) && (NOW - Date.parse(late)) < 10 * DAY) console.log('WARNING ' + id + ': decided on ' + late + ' but banks.json last_move is ' + ((row.last_move || {}).date || 'empty'));
    if (Date.parse(next) - NOW > AHEAD_DAYS * DAY) return;
    const e = { ccy: b.ccy, impact: 'high', category: 'central-bank', title: b.title, better: 'higher', forecast: null, previous: null, bank: id, sources: [b.source], _kind: 'decision', _key: 'decision', _raw: b.title };
    if (b.time) e.ts = utc(next, b.time, b.zone); else { e.ts = next + 'T03:00:00Z'; e._tbd = next; }
    made.push(e);
  });
  /* Forecasts for those come from the feed; the ECB's there is another rate (refinancing), so it is left out. */
  fromFeed(rows).forEach(n => {
    if (n._kind === 'decision') {
      const d = made.find(m => m._kind === 'decision' && m.ccy === n.ccy && Math.abs(Date.parse(m.ts) - Date.parse(n.ts)) < 1.5 * DAY);
      if (d) { if (n.ccy !== 'EUR') { d.forecast = n.forecast; d.previous = n.previous; } }
      else console.log('WARNING feed has a ' + n.ccy + ' rate decision on ' + n.ts.slice(0, 10) + ' that bank-dates.json lacks');
      return;
    }
    made.push(n);
  });

  let added = 0, touched = 0;
  const taken = new Set(), ids = new Set(cal.events.map(e => e.id));
  made.forEach(n => {
    const old = cal.events.find(e => !taken.has(e) && same(e, n));
    if (old) {
      taken.add(old);
      const was = JSON.stringify(old), mine = old.auto || {};
      const open = old.actual == null && Date.parse(old.ts || old.date) > NOW - 3600e3;
      if (open && !n._tbd && old.ts !== n.ts) { console.log('time: ' + old.id + ' ' + (old.ts || old.date) + ' -> ' + n.ts); old.ts = n.ts; delete old.date; delete old.time_tbd; }
      if (open) ['forecast', 'previous'].forEach(f => { if (n[f] && (old[f] == null || old[f] === mine[f]) && old[f] !== n[f]) { old[f] = n[f]; old.auto = Object.assign({}, old.auto, { [f]: n[f] }); } });
      if (old.better == null && n.better) old.better = n.better;
      if (n.bank && !old.bank) old.bank = n.bank;
      if (JSON.stringify(old) !== was) touched++;
      return;
    }
    let id = n.bank ? n.bank + '-' + (n._tbd || n.ts.slice(0, 10)).replace(/-/g, '') : SLUG[n.ccy] + '-' + (n._kind === 'speech' || !n._kind ? n._raw : n._key.replace(':', '-')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '-' + n.ts.slice(0, 10).replace(/-/g, '');
    for (let i = 2, base = id; ids.has(id); i++) id = base + '-' + i;
    ids.add(id);
    const e = { id }; if (n._tbd) { e.date = n._tbd; e.time_tbd = true; } else e.ts = n.ts;
    Object.assign(e, { ccy: n.ccy, impact: n.impact, category: n.category, title: n.title, actual: null, forecast: n.forecast, previous: n.previous, better: n.better, why: null, if_beat: null, if_miss: null, outcome: null });
    if (n.bank) e.bank = n.bank;
    e.sources = n.sources || [{ label: 'ForexFactory calendar', url: 'https://www.forexfactory.com/calendar' }];
    e.auto = { forecast: n.forecast, previous: n.previous };
    cal.events.push(e); taken.add(e); added++;
    console.log('new: ' + (e.ts || e.date) + ' ' + e.ccy + ' ' + e.impact.padEnd(6) + ' ' + e.title + (e.forecast ? '  (expected ' + e.forecast + ')' : ''));
  });
  /* An event the script added that has left the feed was cancelled or moved. */
  if (fed && rows.length > 20) {
    const t = rows.map(r => Date.parse(r.date)).filter(isFinite), lo = Math.max(Math.min(...t), +NOW), hi = Math.max(...t);
    cal.events = cal.events.filter(e => { const at = Date.parse(e.ts || e.date); const gone = e.auto && !e.bank && e.actual == null && !e.why && at > lo && at < hi && !taken.has(e); if (gone) console.log('gone: ' + e.id); return !gone; });
  }
  const n0 = cal.events.length;
  cal.events = cal.events.filter(e => Date.parse(e.ts || e.date) > NOW - KEEP_DAYS * DAY);
  cal.events.sort((a, b) => Date.parse(a.ts || a.date) - Date.parse(b.ts || b.date));
  console.log('calendar-build: ' + added + ' added, ' + touched + ' updated, ' + (n0 - cal.events.length) + ' old ones dropped, ' + cal.events.length + ' in all');
  if (DRY) return;
  if (JSON.stringify(cal.events) !== before) { cal.updated = NOW.toISOString(); fs.writeFileSync(path.join(DIR, 'calendar.json'), JSON.stringify(cal, null, 1) + '\n'); console.log('wrote calendar.json'); }
  if (banks && JSON.stringify(banks) !== banksBefore) { fs.writeFileSync(path.join(DIR, 'banks.json'), JSON.stringify(banks, null, 1) + '\n'); console.log('wrote banks.json'); }
})().catch(e => { console.error('calendar-build: ' + (e && e.stack || e)); process.exit(1); });
