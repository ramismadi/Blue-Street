#!/usr/bin/env node
/* Blue Street — checks on how the currency score is worked out (Claude; runs in
   the "Data check" workflow). They use made-up inputs, need no network and write
   nothing. Usage: node tools/score-checks.cjs */
'use strict';
const assert = require('assert');
const S = require('./surprise-build.cjs'), B = require('./score-build.cjs');
const NOW = Date.parse('2026-12-21T21:00:00Z'), C = B.CCYS;
const all = f => Object.fromEntries(C.map(c => [c, f(c)]));
const RATE = { USD: 4.25, EUR: 2.75, GBP: 4, JPY: 1.5, CHF: 0, CAD: 2.75, AUD: 4.85, NZD: 3 };
const CPI = { USD: 3.7, EUR: 3.7, GBP: 3.6, JPY: 2.5, CHF: 1.5, CAD: 2.4, AUD: 4.9, NZD: 3.7 };
const base = () => ({
  now: NOW,
  banks: { banks: C.map(c => ({ ccy: c, rate: RATE[c].toFixed(2) + '%' })) },
  rates: { yields: all(c => ({ y2: RATE[c] + 0.4, chg_1m: 0, as_of: '2026-12-18' })), monthly: {} },
  surprises: { currencies: all(() => ({ growth: ['beat', 'miss', 'miss', 'miss'].map((result, i) => ({ id: 'x' + i, date: '2026-12-1' + i, result })) })) },
  cot: { report_date: '2026-12-16', markets: C.map(c => ({ id: c, hf: { pct: 50 } })) },
  marks: { fiscal: { USD: { mark: -1, why: 'x' } }, tot: {} },
  readings: { brent: { as_of: '2026-12-15', value: 90, before: 94 }, ausCom: { as_of: '2026-11-30', value: 95, before: 100 }, vix: { as_of: '2026-12-18', value: 17, median: 17, spread: 3 } },
  cpi: all(c => ({ period: c === 'NZD' ? '2026-09' : '2026-11', rate: CPI[c], quarterly: c === 'NZD' }))
});
const points = I => { const o = B.compute(I).currencies; return all(c => o[c].points); };
const near = (a, b, d, msg) => assert(Math.abs(a - b) <= d, msg + ' (' + a + ' vs ' + b + ')');

const T = {
  'the same inputs give the same score': () => assert.deepStrictEqual(B.compute(base()), B.compute(base())),
  'a failed download changes nothing while the last reading is recent': () => {
    const kept = base().readings;
    assert.deepStrictEqual(B.withKept({}, kept), kept);
    const I = base(); I.readings = B.withKept({ vix: kept.vix }, kept);
    assert.deepStrictEqual(points(I), points(base()));
    assert.deepStrictEqual(B.newestCpi({}, [], base().cpi), Object.fromEntries(Object.entries(base().cpi)));
  },
  'a reading that is too old is left out and the rest share its weight': () => {
    const I = base(); I.readings.brent.as_of = '2026-11-20'; const o = B.compute(I).currencies, n = B.compute(base()).currencies;
    ['CAD', 'JPY', 'EUR'].forEach(c => { assert(o[c].drivers.tot.missing); assert.strictEqual(o[c].drivers.tot.points, 0); near(o[c].drivers.rates.points, n[c].drivers.rates.points * 85 / 75, 0.11, c + ' rates should carry more weight'); });
    assert.deepStrictEqual(o.USD, n.USD);
  },
  'no driver can push a score past 10': () => {
    const I = base(); I.readings = {}; I.cot = null; I.cpi = {}; const o = B.compute(I).currencies;
    C.forEach(c => { assert(Math.abs(o[c].points) <= 10.05); assert(o[c].drivers.inflation.missing && o[c].drivers.positioning.missing); });
  },
  'hedge fund bets: no sudden step at any level, and always against the bet': () => {
    for (let p = 0; p < 100; p++) near(B.positioningValue(p), B.positioningValue(p + 1), 0.101, 'step at ' + p);
    assert.strictEqual(B.positioningValue(100), -2); assert.strictEqual(B.positioningValue(0), 2); [20, 50, 80].forEach(p => assert.strictEqual(B.positioningValue(p), 0));
  },
  'only drivers the price test covered are marked tested': () => {
    const o = B.compute(base()).currencies;
    assert(o.CAD.drivers.tot.tested && o.USD.drivers.rates.tested);
    assert(!o.AUD.drivers.tot.tested && !o.USD.drivers.tot.tested && !o.USD.drivers.growth.tested);
  },
  'numbers: a minus before a currency sign, ranges, dashes': () => {
    [['-$361.4B (4.4% of GDP)', -361.4], ['−1.2K', -1.2], ['+0.3% m/m', 0.3], ['4.00-4.25%', 4.25], ['US$12.5B', 12.5], ['$-3.1B', -3.1], ['<1.50%', 1.5]].forEach(([v, n]) => assert.strictEqual(S.firstNum(v), n, v));
    assert.strictEqual(S.judge({ better: 'higher', actual: '-$361.4B', forecast: '-$325B' }), 'miss');
    assert.strictEqual(S.judge({ better: 'higher', actual: '-$300B', forecast: '-$325B' }), 'beat');
    assert.strictEqual(S.judge({ better: 'lower', actual: '181K', forecast: '195K' }), 'beat');
  },
  'like is only compared with like': () => {
    const pmi = { better: 'higher', actual: '51.0 composite (mfg 55.0; services 54.0; prev composite 53.7)', forecast: 'mfg 54.0; services 53.0' };
    assert.strictEqual(S.judge(pmi), 'beat');                                              // the composite alone would read as a miss
    assert.strictEqual(S.judge(Object.assign({}, pmi, { forecast: 'mfg 56.0; services 53.0', outcome: 'Miss — composite soft' })), 'miss');   // split: the calendar's words decide
    assert.strictEqual(S.judge({ better: 'higher', actual: '51.0 composite', forecast: 'mfg 54.0' }), null);
    assert.strictEqual(S.judge({ better: 'higher', actual: '-43.5K', forecast: 'Unemployment 4.7%' }), null);
    assert.strictEqual(S.judge({ better: 'higher', actual: '0.2% m/m', forecast: '3.1% y/y' }), null);
  },
  'growth counts only the economy itself': () => {
    ['US non-farm employment change (Nov)', 'UK GDP (Oct) m/m', 'Germany flash PMIs (Dec)', 'Canada retail sales (Oct) m/m', 'KOF economic barometer (Oct)', 'US ISM services PMI (Nov)'].forEach(t => assert(S.isGrowth(t), t));
    ['ECB decision', 'UK CPI (Nov) y/y', 'US PPI (Nov) y/y', 'US current account (Q3)', 'US international trade balance (Oct)', 'Global Dairy Trade Event 415', 'China official PMIs (Oct)', 'US average hourly earnings m/m', 'New Zealand inflation expectations q/q'].forEach(t => assert(!S.isGrowth(t), t));
  },
  'inflation from the calendar: only a whole-country yearly headline': () => {
    const f = (ccy, title, actual, ts) => { const x = B.calendarCpi({ ccy, title, actual, ts: ts || '2026-12-17T10:00:00Z' }); return x && [x.period, x.rate]; };
    assert.deepStrictEqual(f('CAD', 'Canada CPI (Nov) y/y', '2.4% y/y (-0.6% m/m; median 2.0%, trim 1.7%)'), ['2026-11', 2.4]);
    assert.deepStrictEqual(f('JPY', 'Japan national CPI y/y (Nov)', '2.6% y/y core (headline 2.5% vs 2.3% prev)'), ['2026-11', 2.5]);
    assert.deepStrictEqual(f('CHF', 'Swiss CPI m/m (Oct)', '0.2% (vs 0.0% fcst, prev 0.0%); y/y 1.5% (vs 1.3% fcst); core 0.5% y/y'), ['2026-10', 1.5]);
    assert.deepStrictEqual(f('NZD', 'NZ CPI (Q3) q/q + y/y', '0.7% q/q (vs 0.8% exp); 3.7% y/y (vs 3.8% exp)'), ['2026-09', 3.7]);
    assert.deepStrictEqual(f('GBP', 'UK CPI (Dec) y/y', '3.5% y/y', '2027-01-20T07:00:00Z'), ['2026-12', 3.5]);
    [['USD', 'US core CPI (Nov) y/y', '2.9% y/y'], ['EUR', 'French flash CPI (Oct)', '+3.4% y/y'], ['EUR', 'Eurozone core flash CPI (Oct)', '2.5%'], ['JPY', 'Japan Tokyo core CPI (Nov) y/y', '+2.9% y/y'], ['CHF', 'Switzerland CPI (Nov) m/m', '-0.3%'], ['USD', 'US CPI (Oct)', '+0.4% m/m (core +0.3%); no y/y published'], ['AUD', 'China CPI (Sep)', '0.9% y/y'], ['AUD', 'Australia CPI (Q3 + Sep)', 'Trimmed +1.0% q/q; headline +1.3% q/q (vs 0.6% prior)'], ['NZD', 'New Zealand inflation expectations q/q (Q4)', '2.36%']]
      .forEach(([c, t, a]) => assert.strictEqual(f(c, t, a), null, t));
  },
  "New Zealand's quarterly inflation figure lasts until the next one is out": () => {
    const row = (f, area, per, v) => 'BIS,' + f + ',' + area + ',771,"Consumer prices, yearly",' + per + ',' + v;
    const x = B.bisRows(['DATAFLOW,FREQ,REF_AREA,UNIT_MEASURE,TITLE,TIME_PERIOD,OBS_VALUE', row('M', 'NZ', '2026-09', 3.7), row('M', 'CA', '2026-10', 3.1)].join('\n'));
    assert.deepStrictEqual([x.NZD.period, x.NZD.rate, x.NZD.quarterly, x.CAD.quarterly], ['2026-09', 3.7, true, false]);
    const I = base(); I.now = Date.parse('2027-01-25T12:00:00Z'); I.cpi.NZD = x.NZD; I.rates.yields = {};
    assert(!B.compute(I).currencies.NZD.drivers.inflation.missing);
  },
  'inflation: the newest month wins, the BIS wins a tie, a wild number is refused': () => {
    const bis = { CAD: { period: '2026-10', rate: 3.1 } }, ev = (a, m) => [{ ccy: 'CAD', title: 'Canada CPI (' + m + ') y/y', actual: a + '% y/y', ts: '2026-12-14T13:30:00Z' }];
    assert.strictEqual(B.newestCpi(bis, ev(2.4, 'Nov'), {}).CAD.rate, 2.4);
    assert.strictEqual(B.newestCpi(bis, ev(2.9, 'Oct'), {}).CAD.rate, 3.1);
    assert.strictEqual(B.newestCpi(bis, ev(24, 'Nov'), {}).CAD.rate, 3.1);
    assert.strictEqual(B.newestCpi({}, [], bis).CAD.rate, 3.1);
  }
};
let bad = 0;
const log = console.log; 
Object.entries(T).forEach(([name, fn]) => {
  console.log = () => {};                       // the builders' own notes are not part of the result
  let err = null; try { fn(); } catch (e) { err = e; }
  console.log = log;
  if (err) { bad++; console.error('FAILED  ' + name + '\n        ' + err.message.split('\n').slice(0, 6).join('\n        ')); } else console.log('ok      ' + name);
});
console.log('score-checks: ' + (Object.keys(T).length - bad) + ' of ' + Object.keys(T).length + ' passed');
process.exit(bad ? 1 : 0);
