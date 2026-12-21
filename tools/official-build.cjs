#!/usr/bin/env node
/* Blue Street — the newest official numbers (Claude's tools; not switched on yet).

   Asks the statistics offices themselves, with no key or account, for the newest
   value of the releases that matter most, and writes data/official.json. An edition
   checks each result it looked up against this file: if they differ, this one wins.
   A source that doesn't answer keeps its last reading, with its own month.

   Usage: node tools/official-build.cjs [--dry]     (BS_DATA=folder for a test copy) */
'use strict';
const fs = require('fs'), path = require('path');
const DIR = process.env.BS_DATA || path.join(path.resolve(__dirname, '..'), 'data'), OUT = path.join(DIR, 'official.json');
const DRY = process.argv.includes('--dry');
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; BlueStreet-official/1.0; +https://github.com/ramismadi/Blue-Street)' };
const r1 = x => Math.round(x * 10) / 10;

async function get(url, opt) {
  let err;
  for (let i = 0; i < 2; i++) {
    const ctl = new AbortController(), k = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(url, Object.assign({ redirect: 'follow', signal: ctl.signal }, opt || {}, { headers: Object.assign({}, UA, (opt || {}).headers) }));
      if (!r.ok) throw new Error('answered ' + r.status);
      return await r.text();
    } catch (e) { err = e.name === 'AbortError' ? new Error('timed out') : e; } finally { clearTimeout(k); }
  }
  throw err;
}
/* From a series of {period: 'YYYY-MM' or 'YYYY-Qn', v}, oldest first: the newest value or change.
   A change needs the exact earlier period, so a missing month never turns into a two-month change. */
const back = (p, n) => {
  if (/Q/.test(p)) { const i = +p.slice(0, 4) * 4 + +p.slice(6) - 1 - n; return Math.floor(i / 4) + '-Q' + (i % 4 + 1); }
  const i = +p.slice(0, 4) * 12 + +p.slice(5, 7) - 1 - n; return Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
};
function measure(s, how, n) {
  const l = s[s.length - 1]; if (!l) throw new Error('no values');
  if (how === 'level') return { period: l.period, value: l.v };
  const b = s.find(x => x.period === back(l.period, n)); if (!b) throw new Error('no value for ' + back(l.period, n));
  return { period: l.period, value: how === 'pct' ? r1((l.v / b.v - 1) * 100) : r1(l.v - b.v) };
}

/* ---- the offices ---- */
const once = {}; const memo = (k, f) => once[k] || (once[k] = f());
const BLS_IDS = ['CUSR0000SA0', 'CUUR0000SA0', 'CUSR0000SA0L1E', 'CUUR0000SA0L1E', 'CES0000000001', 'LNS14000000', 'CES0500000003', 'WPSFD4'];
const bls = id => memo('bls', async () => {
  const y = new Date().getUTCFullYear();
  const j = JSON.parse(await get('https://api.bls.gov/publicAPI/v1/timeseries/data/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: BLS_IDS, startyear: String(y - 2), endyear: String(y) }) }));
  if (j.status !== 'REQUEST_SUCCEEDED') throw new Error('BLS said ' + String((j.message || [])[0] || j.status).slice(0, 90));
  const o = {}; j.Results.series.forEach(s => { o[s.seriesID] = s.data.filter(d => /^M(0\d|1[0-2])$/.test(d.period) && isFinite(parseFloat(d.value))).map(d => ({ period: d.year + '-' + d.period.slice(1), v: parseFloat(d.value) })).reverse(); });
  return o;
}).then(o => o[id] || []);
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const ons = (topic, id, set) => get('https://www.ons.gov.uk/' + topic + '/timeseries/' + id + '/' + set + '/data').then(t => JSON.parse(t).months.map(m => ({ period: m.year + '-' + String(MON.indexOf(m.month.slice(0, 3).toUpperCase()) + 1).padStart(2, '0'), v: parseFloat(m.value) })).filter(x => isFinite(x.v)));
const statcan = v => get('https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ vectorId: v, latestN: 14 }]) })
  .then(t => JSON.parse(t)[0].object.vectorDataPoint.map(d => ({ period: d.refPer.slice(0, 7), v: +d.value })));
const abs = (flow, key) => get('https://data.api.abs.gov.au/rest/data/ABS,' + flow + '/' + key + '?lastNObservations=14&format=csvfile').then(t => {
  const L = t.trim().split(/\r?\n/).map(l => l.split(',')), h = L[0], p = h.indexOf('TIME_PERIOD'), v = h.indexOf('OBS_VALUE');
  return L.slice(1).map(c => ({ period: c[p], v: parseFloat(c[v]) })).filter(x => isFinite(x.v)).sort((a, b) => a.period < b.period ? -1 : 1);
});
const euro = q => get('https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/' + q + '&format=JSON&lastTimePeriod=14').then(t => {
  const j = JSON.parse(t), ix = j.dimension.time.category.index;
  return Object.keys(ix).sort().map(p => ({ period: p, v: j.value[ix[p]] })).filter(x => x.v != null);
});

const P = 'economy/inflationandpriceindices', W = 'employmentandlabourmarket/peoplenotinwork/unemployment';
/* [id, currency, plain name, unit, series, how, periods back, page] */
const LIST = [
  ['us-cpi-yy', 'USD', 'US inflation, a year', '%', () => bls('CUUR0000SA0'), 'pct', 12], ['us-cpi-mm', 'USD', 'US inflation, a month', '%', () => bls('CUSR0000SA0'), 'pct', 1],
  ['us-core-cpi-yy', 'USD', 'US core inflation, a year', '%', () => bls('CUUR0000SA0L1E'), 'pct', 12], ['us-core-cpi-mm', 'USD', 'US core inflation, a month', '%', () => bls('CUSR0000SA0L1E'), 'pct', 1],
  ['us-payrolls', 'USD', 'US jobs added', 'K', () => bls('CES0000000001'), 'diff', 1], ['us-unemployment', 'USD', 'US unemployment rate', '%', () => bls('LNS14000000'), 'level'],
  ['us-earnings-mm', 'USD', 'US hourly pay, a month', '%', () => bls('CES0500000003'), 'pct', 1], ['us-ppi-mm', 'USD', 'US producer prices, a month', '%', () => bls('WPSFD4'), 'pct', 1],
  ['uk-cpi-yy', 'GBP', 'UK inflation, a year', '%', () => ons(P, 'd7g7', 'mm23'), 'level'], ['uk-core-cpi-yy', 'GBP', 'UK core inflation, a year', '%', () => ons(P, 'dko8', 'mm23'), 'level'],
  ['uk-unemployment', 'GBP', 'UK unemployment rate', '%', () => ons(W, 'mgsx', 'lms'), 'level'], ['uk-gdp-mm', 'GBP', 'UK monthly growth', '%', () => ons('economy/grossdomesticproductgdp', 'ecy2', 'mgdp'), 'pct', 1],
  ['uk-retail-mm', 'GBP', 'UK shop sales, a month', '%', () => ons('businessindustryandtrade/retailindustry', 'j5ek', 'drsi'), 'pct', 1],
  ['ca-cpi-yy', 'CAD', 'Canada inflation, a year', '%', () => statcan(41690973), 'pct', 12], ['ca-cpi-mm', 'CAD', 'Canada inflation, a month', '%', () => statcan(41690973), 'pct', 1],
  ['ca-unemployment', 'CAD', 'Canada unemployment rate', '%', () => statcan(2062815), 'level'], ['ca-jobs', 'CAD', 'Canada jobs added', 'K', () => statcan(2062811), 'diff', 1],
  ['ca-gdp-mm', 'CAD', 'Canada monthly growth', '%', () => statcan(65201210), 'pct', 1],
  ['au-cpi-yy', 'AUD', 'Australia inflation, a year (monthly)', '%', () => abs('CPI', '1.10001.10.50.M'), 'pct', 12], ['au-cpi-qq', 'AUD', 'Australia inflation, a quarter', '%', () => abs('CPI', '1.10001.10.50.Q'), 'pct', 1],
  ['au-unemployment', 'AUD', 'Australia unemployment rate', '%', () => abs('LF', 'M13.3.1599.20.AUS.M'), 'level'], ['au-jobs', 'AUD', 'Australia jobs added', 'K', () => abs('LF', 'M3.3.1599.20.AUS.M'), 'diff', 1],
  ['eu-cpi-yy', 'EUR', 'Euro-area inflation, a year', '%', () => euro('prc_hicp_minr?geo=EA&coicop18=TOTAL&unit=RCH_A'), 'level'],
  ['eu-unemployment', 'EUR', 'Euro-area unemployment rate', '%', () => euro('une_rt_m?geo=EA21&s_adj=SA&age=TOTAL&unit=PC_ACT&sex=T'), 'level']
];

(async () => {
  let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, 'utf8')).values || {}; } catch (e) { /* first run */ }
  const today = new Date().toISOString().slice(0, 10), values = {}, log = [];
  await Promise.all(LIST.map(async ([id, ccy, name, unit, src, how, n]) => {
    try {
      const m = measure(await src(), how, n), was = old[id];
      const age = (Date.now() - Date.parse(/Q/.test(m.period) ? m.period.slice(0, 4) + '-' + String(+m.period.slice(6) * 3).padStart(2, '0') : m.period)) / 864e5;
      if (age > (/Q/.test(m.period) ? 170 : 130)) throw new Error('newest is ' + m.period + ', too old');
      values[id] = { ccy, name, unit, period: m.period, value: r1(m.value), seen: was && was.period === m.period && was.value === r1(m.value) ? was.seen : today };
      log.push('OK  ' + id + ' ' + m.period + ' ' + values[id].value + unit);
    } catch (e) { if (old[id]) values[id] = old[id]; log.push('NO  ' + id + ': ' + String(e.message).slice(0, 140) + (old[id] ? ' (kept ' + old[id].period + ')' : '')); }
  }));
  console.log(log.sort().join('\n'));
  const doc = { _about: 'Newest official numbers, straight from the statistics offices (Claude; tools/official-build.cjs). Editions check results against it.', values: {} };
  LIST.forEach(([id]) => { if (values[id]) doc.values[id] = values[id]; });
  if (DRY || JSON.stringify(doc.values) === JSON.stringify(old)) return console.log(DRY ? 'dry run, nothing written' : 'nothing new');
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n'); console.log('wrote ' + OUT);
})();
