#!/usr/bin/env node
/* Blue Street — source test (Claude). Asks each free official source for its data from GitHub's
   servers, where the scripts run, and prints what came back. Writes nothing. No keys, no accounts. */
'use strict';
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; BlueStreet-sources/1.0; +https://github.com/ramismadi/Blue-Street)' };
const Y = new Date().getUTCFullYear();
const last = (s, n) => s.trim().split(/\r?\n/).slice(-n).join(' // ');
const first = (s, n) => s.trim().split(/\r?\n/).slice(0, n).join(' // ');
const titles = s => [...s.matchAll(/<item[\s\S]*?<\/item>|<entry[\s\S]*?<\/entry>/g)].slice(0, 2).map(m => ((/<title[^>]*>([\s\S]*?)<\/title>/.exec(m[0]) || [])[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim().slice(0, 90) + ' [' + ((/<(?:pubDate|dc:date|updated|published)[^>]*>([^<]*)/.exec(m[0]) || [])[1] || 'no date') + ']').join(' // ');
const T = [
  ['US Treasury yields (csv)', `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${Y}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${Y}&page&_format=csv`, s => first(s, 3)],
  ['US Treasury yields (xml)', `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=${Y}`, s => { const e = s.split('<entry>').pop(); return ['NEW_DATE', 'BC_2YEAR', 'BC_10YEAR'].map(k => k + '=' + ((new RegExp('<d:' + k + '[^>]*>([^<]*)').exec(e) || [])[1])).join(' '); }],
  ['Fed target range (New York Fed)', 'https://markets.newyorkfed.org/api/rates/unsecured/effr/last/2.json', s => s.replace(/\s+/g, ' ').slice(0, 420)],
  ['Swiss policy rate (SNB)', 'https://data.snb.ch/api/cube/snbgwdzid/data/csv/en?fromDate=' + new Date(Date.now() - 15 * 864e5).toISOString().slice(0, 10), s => first(s, 5) + ' ... ' + last(s, 5)],
  ['Atlanta Fed rate odds (a)', 'https://www.atlantafed.org/-/media/documents/cenfis/market-probability-tracker/mpt_histdata.csv', s => first(s, 2) + ' ... ' + last(s, 3)],
  ['Atlanta Fed rate odds (page)', 'https://www.atlantafed.org/cenfis/market-probability-tracker', s => [...s.matchAll(/(?:href|src|data-[a-z-]+)="([^"]*(?:csv|xlsx|mpt)[^"]*)"/gi)].map(m => m[1]).slice(0, 12).join(' // ')],
  ['Bank of England curves zip', 'https://www.bankofengland.co.uk/-/media/boe/files/statistics/yield-curves/latest-yield-curve-data.zip', null],
  ['Bank of England curves page', 'https://www.bankofengland.co.uk/statistics/yield-curves', s => (s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').match(/[^.]*(?:January|Christmas|pause|not be published|resume)[^.]*\./gi) || []).slice(0, 4).join(' // ')],
  ['Global Dairy Trade', 'https://www.globaldairytrade.info/en/product-results/', s => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200)],
  ['Canada commodity index', 'https://www.bankofcanada.ca/valet/observations/group/BCPI_WEEKLY/json?recent=2', s => s.replace(/\s+/g, ' ').slice(-420)],
  ['Cleveland Fed inflation estimate', 'https://www.clevelandfed.org/-/media/files/webcharts/inflationnowcasting/nowcast_month.json', s => s.replace(/\s+/g, ' ').slice(0, 150) + ' ... ' + s.length],
  ['US inflation (BLS, no key)', 'https://api.bls.gov/publicAPI/v1/timeseries/data/CUSR0000SA0', s => s.slice(0, 380)],
  ['US jobs (BLS, no key)', 'https://api.bls.gov/publicAPI/v1/timeseries/data/CES0000000001', s => s.slice(0, 300)],
  ['US release dates (BLS)', 'https://www.bls.gov/schedule/news_release/bls.ics', s => s.length + ' bytes, ' + (s.match(/BEGIN:VEVENT/g) || []).length + ' events'],
  ['US release dates (BEA)', 'https://apps.bea.gov/API/signup/release_dates.json', s => s.replace(/\s+/g, ' ').slice(0, 300)],
  ['US growth and spending news (BEA)', 'https://apps.bea.gov/rss/rss.xml', titles],
  ['US Census indicators', 'https://www.census.gov/economic-indicators/indicator.xml', titles],
  ['UK inflation (ONS)', 'https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/d7g7/mm23/data', s => { const j = JSON.parse(s); return JSON.stringify(j.months.slice(-1)[0]) + ' next release ' + (j.description || {}).nextRelease; }],
  ['UK release dates (ONS)', 'https://api.beta.ons.gov.uk/v1/search/releases?limit=5&release-type=type-upcoming&sort=release_date_asc', s => s.slice(0, 400)],
  ['Euro-area inflation (Eurostat)', 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_manr?format=JSON&geo=EA&coicop=CP00&lastTimePeriod=3', s => s.replace(/\s+/g, ' ').slice(0, 500)],
  ['Canada inflation (StatCan)', 'https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods', s => s.slice(0, 500), { method: 'POST', body: '[{"vectorId":41690973,"latestN":2}]', headers: { 'Content-Type': 'application/json' } }],
  ['Australia statistics (ABS)', 'https://data.api.abs.gov.au/rest/data/ABS,CPI/1.10001.10.50.Q?lastNObservations=2&format=csvfile', s => first(s, 4)],
  ['Euro reference rates (ECB)', 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', s => ((/time='([^']+)'/.exec(s) || [])[1]) + ' ' + [...s.matchAll(/currency='(USD|JPY|GBP|CHF|AUD|CAD|NZD)' rate='([^']+)'/g)].map(m => m[1] + ' ' + m[2]).join(', ')],
  ['News: Fed', 'https://www.federalreserve.gov/feeds/press_monetary.xml', titles],
  ['News: Fed speeches', 'https://www.federalreserve.gov/feeds/speeches.xml', titles],
  ['News: ECB', 'https://www.ecb.europa.eu/rss/press.html', titles],
  ['News: Bank of England', 'https://www.bankofengland.co.uk/rss/news', titles],
  ['News: Swiss National Bank', 'https://www.snb.ch/public/en/rss/pressrel', titles],
  ['News: Reserve Bank of Australia', 'https://www.rba.gov.au/rss/rss-cb-media-releases.xml', titles],
  ['News: Bank of Canada', 'https://www.bankofcanada.ca/content_type/press-releases/feed/', titles],
  ['News: Bank of Japan', 'https://www.boj.or.jp/en/rss/whatsnew.xml', titles],
  ['News index (GDELT)', 'https://api.gdeltproject.org/api/v2/doc/doc?query=%22central%20bank%22%20rate%20sourcelang:english&mode=artlist&maxrecords=3&timespan=12h&format=json', s => s.slice(0, 400)]
];
/* The Atlanta Fed's file of market odds for the Fed: list its sheets and show its last rows. */
async function atlanta() {
  try {
    const fs = require('fs'), cp = require('child_process'), x = require('./xlsx.cjs');
    const r = await fetch('https://www.atlantafed.org/-/media/Project/Atlanta/FRBA/Documents/research-and-data/data/market-probability-tracker/mpt_histdata.xlsx', { headers: UA });
    fs.writeFileSync('/tmp/mpt.xlsx', Buffer.from(await r.arrayBuffer()));
    console.log('Atlanta Fed file: ' + r.status + ', ' + fs.statSync('/tmp/mpt.xlsx').size + ' bytes, modified ' + r.headers.get('last-modified'));
    const wb = cp.execSync('unzip -p /tmp/mpt.xlsx xl/workbook.xml').toString();
    const names = [...wb.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map(m => m[1]);
    console.log('sheets: ' + names.join(' | '));
    for (const n of names) {
      const rows = x.sheet('/tmp/mpt.xlsx', n); console.log('== ' + n + ': ' + rows.length + ' rows');
      rows.slice(0, 4).concat(rows.slice(-70)).forEach(q => console.log(JSON.stringify(q).slice(0, 260)));
    }
  } catch (e) { console.log('atlanta: ' + e.message); }
}
(async () => {
  if (process.argv.includes('--atlanta')) return atlanta();
  await Promise.all(T.map(async t => {
    const [name, url, show, opt] = t; const at = Date.now();
    try {
      const ctl = new AbortController(), k = setTimeout(() => ctl.abort(), 45000);
      const r = await fetch(url, Object.assign({ redirect: 'follow', signal: ctl.signal }, opt || {}, { headers: Object.assign({}, UA, (opt || {}).headers) }));
      const b = Buffer.from(await r.arrayBuffer()); clearTimeout(k);
      let s = ''; try { s = show ? show(b.toString('utf8')) : b.slice(0, 2).toString() + ' file'; } catch (e) { s = 'could not read: ' + e.message + ' | ' + b.toString('utf8').slice(0, 160).replace(/\s+/g, ' '); }
      t.out = (r.ok ? 'OK  ' : 'NO  ') + name + ' | ' + r.status + ' | ' + Math.round(b.length / 1024) + ' KB | ' + (Date.now() - at) + ' ms | modified ' + (r.headers.get('last-modified') || '-') + '\n      ' + String(s).slice(0, 700);
    } catch (e) { t.out = 'NO  ' + name + ' | ' + (e.name === 'AbortError' ? 'timed out' : e.message + ' ' + ((e.cause || {}).code || '')); }
  }));
  T.forEach(t => console.log(t.out));
  /* What the Bank of England's zip holds: the rate curve (OIS) as well as the bond curve? */
  try {
    const fs = require('fs'), cp = require('child_process');
    const r = await fetch('https://www.bankofengland.co.uk/-/media/boe/files/statistics/yield-curves/latest-yield-curve-data.zip', { headers: UA });
    fs.writeFileSync('/tmp/boe.zip', Buffer.from(await r.arrayBuffer()));
    console.log(cp.execSync('unzip -l /tmp/boe.zip').toString());
  } catch (e) { console.log('boe zip: ' + e.message); }
})();
