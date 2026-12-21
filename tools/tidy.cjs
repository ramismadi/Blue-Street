#!/usr/bin/env node
/* Blue Street — keeps the data files small (Claude's job; the editions run it before each data push).

   - data/story.json: calls settled more than 14 days ago move to docs/archive/calls.json. The site
     doesn't show them; the archive keeps the record.
   - data/calendar.json: events older than 14 days are dropped (results live on in surprises.json).
   Running it twice changes nothing.
   Usage: node tools/tidy.cjs [--dry]   (BS_ROOT for tests) */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = process.env.BS_ROOT || path.resolve(__dirname, '..');
const DRY = process.argv.includes('--dry');
const CUT = Date.now() - 14 * 864e5;
const f = p => path.join(ROOT, p);
const load = (p, d) => { try { return JSON.parse(fs.readFileSync(f(p), 'utf8')); } catch (e) { return d; } };
const save = (p, o) => { if (DRY) return; fs.mkdirSync(path.dirname(f(p)), { recursive: true }); fs.writeFileSync(f(p), JSON.stringify(o, null, 1) + '\n'); };

const story = load('data/story.json', null);
if (story && Array.isArray(story.calls)) {
  const when = c => Date.parse(c.resolved || c.resolved_at || c.date || c.made || '');
  const old = story.calls.filter(c => c.status && c.status !== 'pending' && when(c) < CUT);
  if (old.length) {
    const arch = load('docs/archive/calls.json', { _about: 'Settled calls older than two weeks, moved out of data/story.json by tools/tidy.cjs. Not shown on the site.', calls: [] });
    const seen = new Set(arch.calls.map(c => JSON.stringify(c)));
    old.forEach(c => { if (!seen.has(JSON.stringify(c))) arch.calls.push(c); });
    story.calls = story.calls.filter(c => !old.includes(c));
    save('docs/archive/calls.json', arch); save('data/story.json', story);
  }
  console.log('tidy: ' + old.length + ' settled calls archived, ' + story.calls.length + ' kept');
}
const cal = load('data/calendar.json', null);
if (cal && Array.isArray(cal.events)) {
  const n = cal.events.length;
  cal.events = cal.events.filter(e => !(Date.parse(e.ts || e.date) < CUT));
  if (cal.events.length !== n) save('data/calendar.json', cal);
  console.log('tidy: ' + (n - cal.events.length) + ' old events dropped, ' + cal.events.length + ' kept');
}
