/* Blue Street — premium desk renderer. Plain static JS, no build step.
   Tabbed views (hash-routed: #today, #fx, #fx/USD, #learn, #positioning,
   #calendar, #news; old #story links land on the matching currency page), a theme picker, and edition data (story, macro engine,
   developing stories, news) from local JSON files. textContent-only DOM, no HTML injection. */

(function () {
  'use strict';

  /* Must equal the ?v= on app.js in index.html — bump both together. */
  var ASSET_VERSION = '174';

  /* Opened from the iPhone home screen? (No manifest, so the CSS
     display-mode query doesn't fire there.) Lifts the bottom bar clear of
     the home indicator. */
  if (window.navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)) {
    document.documentElement.classList.add('is-app');
  }

  var TABS = ['today', 'fx', 'positioning', 'calendar', 'event', 'news', 'article', 'learn', 'about'];   // views
  /* Rami, 2026-10-18: five tabs, one question each. Views without a tab of
     their own light up their parent. Rami, 2026-11-17: the Drivers tab became
     Learn, a hub with the live drivers on top; positioning's full board is a
     page under it. (Central banks moved into each currency's page, 2026-11-09.) */
  var TAB_PARENT = { positioning: 'learn', article: 'news', event: 'calendar', about: null };
  /* Theme catalogue. `sw` = swatch preview colors [background, accent, highlight].
     Token values live in style.css under [data-theme="<id>"]. */
  var THEMES = [
    { id: 'blue',      name: 'Blue Street', desc: 'Brand blue & ivory',  sw: ['#f6f2ea', '#0a84ff', '#f6f2ea'] },
    { id: 'night',     name: 'Night',     desc: 'Graphite & brand blue',  sw: ['#0b0c0f', '#0a84ff', '#f2f4f8'], dark: true }
  ];
  /* One colorway (a light + dark pair): the light/dark switch flips between
     the two. The colorway swatches only show when there are 2+ colorways. */
  var COLORWAYS = [
    { light: 'blue',   dark: 'night',  desc: 'Blue Street blue & ivory' }
  ];
  function colorwayOf(id) {
    for (var i = 0; i < COLORWAYS.length; i++) if (COLORWAYS[i].light === id || COLORWAYS[i].dark === id) return COLORWAYS[i];
    return COLORWAYS[0];
  }
  var SITE_TITLE = document.title;
  var story = null;      // story.json, once loaded

  document.addEventListener('DOMContentLoaded', init);

  /* Loading splash (brand sign on blue): hides once the edition renders,
     never earlier than 350 ms (no flash) or later than 2.5 s. */
  var splashT0 = Date.now();
  function hideSplash() {
    var sp = document.getElementById('splash');
    if (!sp || sp.classList.contains('out')) return;
    setTimeout(function () {
      sp.classList.add('out');
      setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 400);
    }, Math.max(0, 350 - (Date.now() - splashT0)));
  }
  setTimeout(hideSplash, 2500);

  function init() {
    checkFreshness();
    watchUpdates();
    initTheme();
    initSideNav();
    initTabs();
    startClock();
    initReveal();

    // Plain-words text lives in data/words.json (Claude's file); Herc's files
    // keep the numbers. words.json loads first and is merged in on render.
    var wordsP = fetchJSON('data/words.json').catch(function () { return {}; });
    function withWords(path, kind) {
      return Promise.all([fetchJSON(path), wordsP]).then(function (r) { return applyWords(kind, r[0], r[1]); });
    }
    withWords('data/story.json', 'story').then(function (d) {
      story = d;
      renderEdition(d);
      hideSplash();
      renderCcyCards(d);
      renderFocus();
      route();
      renderFx();
    }).catch(function () {
      note('#fx-cards', 'Story unavailable.');
      setText('#today-headline', 'Edition unavailable');
    });
    initGlossary();
    fetchJSON('data/learn.json').then(function (d) {
      learn.data = d;
      (d.lessons || []).forEach(function (l) { if (l && l.id) learn.byId[l.id] = l; });
      renderLearn();
    }).catch(function () { /* the glossary still shows */ });
    withWords('data/engine.json', 'engine').then(function (d) {
      renderEngine(d);
      stampEdition(d && d.updated);
      learn.engine = d;
      renderLearn();
    }).catch(function () {
      note('#engine-rows', 'Macro engine data unavailable.');
    });
    // Central bank rates come from data/policy.json (built from each bank's own
    // data, Rami 2026-11-17); banks.json keeps meetings and market odds.
    var policyP = fetchJSON('data/policy.json').catch(function () { return null; });
    Promise.all([withWords('data/banks.json', 'banks'), policyP]).then(function (r) {
      var d = r[0];
      applyPolicy(d, r[1]);
      renderBanks(d);
      (d.banks || []).forEach(function (b) { cal.banks[b.id] = b; });
      renderCalendar();
      renderFx();
    }).catch(function () { /* the currency pages and calendar do without */ });
    initCalendar();
    initFx();
    initStrips();
    initFocus();
    initCot();
    // The currency score (Rami, 2026-11-17): built by tools/score-build.cjs from
    // measured data; the editions' plain summaries come from words.json.
    fetchJSON('data/score.json').then(function (s) {
      return fetchJSON('data/words.json').catch(function () { return {}; }).then(function (w) { return applyWords('currencies', boardFrom(s), w); });
    }).then(function (d) {
      fx.data = d;
      syncPillars();
      renderFx();
      if (story) renderCcyCards(story);
    }).catch(function () {
      note('#fx-board', 'Currency data unavailable.');
      note('#today-gauges', 'Currency data unavailable.');
    });
    // Surprise momentum is optional: until the feed exists the site shows
    // when tracking starts.
    fetchJSON('data/surprises.json').then(function (d) {
      momentum.data = d;
      renderFx();
    }).catch(function () { /* not published yet */ });
    // Yields are optional too: the picker shows the rate gap's direction once
    // the feed exists.
    fetchJSON('data/rates.json').then(function (d) {
      rates.data = d;
      renderFx();
    }).catch(function () { /* not published yet */ });
    fetchJSON('data/calendar.json').then(function (d) {
      cal.data = d;
      if (d.updated) setText('#cal-updated', fmtDateTime(d.updated, true));
      renderCalendar();
      renderFx();
      renderFocus();
      renderLearn();   // live release numbers on an open explainer
    }).catch(function () {
      note('#cal-list', 'Calendar data unavailable.');
    });
    fetchJSON('data/latest.json').then(renderWire).catch(function () {
      note('#latest-items', 'Nothing developing right now.');
    });
    initNews();
    initCourseNav();
    fetchJSON('data/news.json').then(function (d) {
      news.data = d;
      renderNews();
      renderTodayNews();
      if (news.article) renderArticle();
      if (story) renderCcyCards(story);
      renderFx();   // "In the news" on currency pages
      renderEngine();   // the driver tiles' headlines
    }).catch(function () {
      note('#news-grid', 'News feed unavailable.');
      note('#today-news', 'News feed unavailable.');
    });
  }

  /* Self-update: home-screen web apps and browser caches can keep serving an
     old index.html (and therefore old assets). Re-fetch the page from the
     network; if it references a newer asset version, reload once. */
  function checkFreshness() {
    if (!window.fetch) return;
    fetch('index.html', { cache: 'reload' }).then(function (r) {
      return r.ok ? r.text() : '';
    }).then(function (html) {
      var m = /assets\/app\.js\?v=([\w.-]+)/.exec(html);
      if (!m || m[1] === ASSET_VERSION) return;
      var key = 'bluestreet-reloaded-' + m[1];
      try {
        if (sessionStorage.getItem(key)) return; // already tried once
        sessionStorage.setItem(key, '1');
      } catch (e) { return; }
      location.reload();
    }).catch(function () { /* offline — keep the current page */ });
  }

  /* words.json (Rami, 2026-10-19): the plain-words layer. Hercules writes the
     figures; Claude writes what they mean, in a file Herc never touches, so a
     data refresh can't put the number-heavy text back. Each section carries
     the date it was written for and only applies to data from that date or
     earlier — if Herc's file is newer, the page falls back to his text
     (still trimmed by the render clamps). */
  function wordsDay(t) { return String(t || '').slice(0, 10); }
  function applyWords(kind, d, w) {
    var sec = w && w[kind];
    if (!sec || !d) return d;
    // Rami, 2026-10-19: Claude owns the hawkish/neutral/dovish label (a judgment, not data).
    // It applies whatever day the data file is from; Herc no longer writes `bias`.
    if (kind === 'banks') {
      (d.banks || []).forEach(function (b) {
        var bx = sec.banks && sec.banks[b.id];
        if (bx && bx.bias) b.bias = bx.bias;
      });
    }
    var srcDay = wordsDay(kind === 'story' ? d.date : d.updated);
    if (sec.as_of && srcDay && srcDay > sec.as_of) return d;
    if (kind === 'story') {
      if (sec.headline) d.headline = sec.headline;
    } else if (kind === 'engine') {
      (d.rows || []).forEach(function (r) {
        if (sec.reads && sec.reads[r.id]) r.read = sec.reads[r.id];
      });
    } else if (kind === 'banks') {
      (d.banks || []).forEach(function (b) {
        var x = sec.banks && sec.banks[b.id];
        if (!x) return;
        if (!b.detail && b.priced && x.priced) b.detail = b.priced;
        if (x.summary) b.summary = x.summary;
        if (x.priced) b.priced = x.priced;
        if (x.why) b.why = x.why;       // plain Details text (Rami, 2026-10-19)
        if (x.watch) b.watch = x.watch;
      });
    } else if (kind === 'currencies') {
      // Rami, 2026-10-20: the pair picker and currency pages showed Herc's
      // shorthand driver notes. Claude's plain lines replace them; Herc keeps
      // the scores (which drive the board and the picker).
      (d.currencies || []).forEach(function (c) {
        var x = sec.currencies && sec.currencies[c.ccy];
        if (!x) return;
        if (x.summary) c.summary = x.summary;
        // Driver lines now come from the score script itself (2026-11-17).
      });
    }
    return d;
  }

  /* ---------------- helpers ---------------- */
  var loaded = {};   // path → raw text as rendered (see watchUpdates)
  function fetchJSON(path) {
    return fetch(path, {cache: 'no-store'}).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (t) {
      loaded[path] = t;
      return JSON.parse(t);
    });
  }

  /* Scheduled pushes (2 a.m. edition, 30-min wire, intraday actuals) land
     while the page sits open or a home-screen app waits in the background.
     Every few minutes while visible — and on returning to the page — re-fetch
     the data files and compare with what was rendered. Back after a long
     break: reload straight away. Mid-read: offer a refresh pill instead of
     yanking the page. */
  var CHECK_EVERY = 5 * 60 * 1000, AWAY_RELOAD = 10 * 60 * 1000;
  function watchUpdates() {
    var hiddenAt = 0;
    function check(autoReload) {
      // While a focus event is live, Focus Mode refreshes the wire in place.
      var paths = Object.keys(loaded).filter(function (p) {
        return !(p === 'data/latest.json' && focus.phase === 'live');
      });
      if (!paths.length || !window.fetch) return;
      Promise.all(paths.map(function (p) {
        return fetch(p, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : loaded[p]; })
          .catch(function () { return loaded[p]; });
      })).then(function (texts) {
        var changed = texts.some(function (t, i) { return t !== loaded[paths[i]]; });
        if (!changed) return;
        if (autoReload) location.reload();
        else showUpdatePill();
      });
    }
    setInterval(function () { if (!document.hidden) check(false); }, CHECK_EVERY);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      var away = hiddenAt ? Date.now() - hiddenAt : 0;
      checkFreshness();
      check(away >= AWAY_RELOAD);
    });
  }

  function showUpdatePill() {
    if ($('#update-pill')) return;
    var b = el('button', 'update-pill', 'New update · tap to refresh');
    b.id = 'update-pill';
    b.type = 'button';
    b.addEventListener('click', function () { location.reload(); });
    document.body.appendChild(b);
  }

  function $(sel) { return document.querySelector(sel); }

  function setText(sel, txt) {
    var n = $(sel);
    if (n) n.textContent = txt;
  }

  /* Small DOM helper — textContent only, no HTML injection. */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function note(sel, msg) {
    var t = $(sel);
    if (t) t.appendChild(el('p', 'meta', msg));
  }

  /* Only plain http(s) URLs become links; anything else renders as text. */
  function safeUrl(u) {
    try {
      var x = new URL(u);
      return (x.protocol === 'http:' || x.protocol === 'https:') ? x.href : null;
    } catch (e) {
      return null;
    }
  }

  function extLink(label, href) {
    var a = el('a', null, label);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }

  /* Normalise a source field to [{label, url}]. `source` may be a string,
     a {label, url} object, or an array of either; `url` links a single
     string source. */
  function sourceList(source, url) {
    var list = Array.isArray(source) ? source : [source];
    var out = [];
    list.forEach(function (s) {
      if (s == null || s === '') return;
      var label = typeof s === 'object' ? s.label : s;
      if (!label) return;
      var href = safeUrl(typeof s === 'object' ? s.url : (list.length === 1 ? url : null));
      out.push({ label: label, url: href });
    });
    return out;
  }

  /* Compact source chips: each linked source opens the article in a new tab. */
  function sourceChips(source, url) {
    var list = sourceList(source, url);
    var wrap = el('div', 'sources');
    wrap.appendChild(el('span', 'sources-lbl', list.length > 1 ? 'Sources' : 'Source'));
    if (!list.length) wrap.appendChild(el('span', 'chip muted', 'n/a'));
    list.forEach(function (s) {
      var chip;
      if (s.url) {
        chip = extLink(s.label, s.url);
        chip.className = 'chip';
        chip.title = 'Open on ' + new URL(s.url).hostname;
      } else {
        chip = el('span', 'chip muted', s.label);
      }
      wrap.appendChild(chip);
    });
    return wrap;
  }

  /* "2026-10-08T02:00:00-05:00" -> "Oct 8, 2:00 AM CT" */
  function fmtDateTime(iso, withYear) {
    try {
      var o = { timeZone: 'America/Chicago', month: 'short', day: 'numeric',
                hour: 'numeric', minute: '2-digit' };
      if (withYear) o.year = 'numeric';
      return new Date(iso).toLocaleString('en-US', o) + ' CT';
    } catch (e) {
      return iso;
    }
  }

  function relTime(iso) {
    var mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (!isFinite(mins) || mins < 0) return fmtDateTime(iso);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    if (mins < 24 * 60) return Math.round(mins / 60) + 'h ago';
    var then = new Date(iso), today = new Date();
    today.setHours(0, 0, 0, 0);
    then.setHours(0, 0, 0, 0);
    var days = Math.round((today - then) / 864e5);
    if (days <= 1) return 'yesterday';
    if (days < 7) return days + 'd ago';
    return fmtDateTime(iso);
  }

  /* ---------------- theme menu (dropdown) ---------------- */
  function themeById(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return null;
  }

  function swatchBg(t) {
    return 'linear-gradient(135deg, ' + t.sw[0] + ' 0 34%, ' + t.sw[1] + ' 34% 67%, ' + t.sw[2] + ' 67%)';
  }

  function initTheme() {
    var cur = document.documentElement.getAttribute('data-theme');
    if (!themeById(cur)) cur = 'blue';

    var mode = $('#mode-btn');
    if (mode) mode.addEventListener('click', function () {
      var t = themeById(document.documentElement.getAttribute('data-theme')) || THEMES[0];
      var cw = colorwayOf(t.id);
      applyTheme(t.dark ? cw.light : cw.dark, true);
    });

    var btn = $('#theme-btn'), list = $('#theme-list');
    if (!btn || !list) { applyTheme(cur, false); return; }

    // Menu: the colorways; picking one keeps the current light/dark mode.
    list.appendChild(el('div', 'tl-group', 'Colorway'));
    COLORWAYS.forEach(function (cw) {
      var item = el('button', 'tl-item');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('data-colorway', cw.light);
      item.appendChild(el('span', 'tm-swatch'));
      var txt = el('span', 'tl-text');
      var nm = el('span', 'tl-name');
      nm.appendChild(el('span', 'tl-cur'));
      nm.appendChild(el('span', 'tl-pair'));
      txt.appendChild(nm);
      txt.appendChild(el('span', 'tl-desc', cw.desc));
      item.appendChild(txt);
      item.appendChild(el('span', 'tl-check', '✓'));
      list.appendChild(item);
    });
    applyTheme(cur, false);

    function items() { return Array.prototype.slice.call(list.querySelectorAll('.tl-item')); }
    function open() {
      list.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      var sel = list.querySelector('[aria-checked="true"]') || items()[0];
      if (sel) sel.focus();
    }
    function close(refocus) {
      if (list.hidden) return;
      list.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      if (refocus) btn.focus();
    }

    btn.addEventListener('click', function () { if (list.hidden) open(); else close(false); });
    list.addEventListener('click', function (e) {
      var it = e.target.closest('.tl-item');
      if (!it) return;
      var cw = colorwayOf(it.getAttribute('data-colorway'));
      var dark = !!(themeById(document.documentElement.getAttribute('data-theme')) || {}).dark;
      applyTheme(dark ? cw.dark : cw.light, true);
      close(true);
    });
    list.addEventListener('keydown', function (e) {
      var all = items(), i = all.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        var n = all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length];
        if (n) n.focus();
        e.preventDefault();
      } else if (e.key === 'Home' || e.key === 'End') {
        all[e.key === 'Home' ? 0 : all.length - 1].focus();
        e.preventDefault();
      } else if (e.key === 'Escape') {
        close(true);
      } else if (e.key === 'Tab') {
        close(false);
      }
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('#theme-menu')) close(false);
    });
  }

  function applyTheme(id, save) {
    var t = themeById(id) || THEMES[0];
    var cw = colorwayOf(t.id), dark = !!t.dark;
    var root = document.documentElement;
    root.setAttribute('data-theme', t.id);
    root.setAttribute('data-mode', dark ? 'dark' : 'light');
    var btn = $('#theme-btn');
    if (btn) {
      btn.setAttribute('aria-label', 'Colorway: ' + t.name);
      btn.title = 'Colorway: ' + t.name;
    }
    var mode = $('#mode-btn');
    if (mode) {
      mode.setAttribute('aria-pressed', dark ? 'true' : 'false');
      var other = themeById(dark ? cw.light : cw.dark);
      mode.title = 'Switch to ' + (dark ? 'light' : 'dark') + ' mode (' + (other ? other.name : '') + ')';
    }
    var sw = $('#theme-swatch');
    if (sw) sw.style.background = swatchBg(t);
    Array.prototype.forEach.call(document.querySelectorAll('.tl-item'), function (b) {
      var c = colorwayOf(b.getAttribute('data-colorway'));
      var shown = themeById(dark ? c.dark : c.light), pair = themeById(dark ? c.light : c.dark);
      b.querySelector('.tm-swatch').style.background = swatchBg(shown);
      b.querySelector('.tl-cur').textContent = shown.name;
      b.querySelector('.tl-pair').textContent = ' · ' + pair.name;
      b.setAttribute('aria-checked', c === cw ? 'true' : 'false');
    });
    if (save) {
      try { localStorage.setItem('bluestreet-theme', t.id); } catch (e) { /* private mode */ }
    }
    syncSideTheme();
    // The phone's status-bar strip follows the theme's masthead colour.
    // Fresh tag each time: phones re-read a new tag more reliably than an edited one.
    Array.prototype.forEach.call(document.querySelectorAll('meta[name="theme-color"]'), function (m) { m.remove(); });
    var tc = document.createElement('meta'); tc.name = 'theme-color';
    tc.content = (getComputedStyle(root).getPropertyValue('--mast-1') || '#0a84ff').trim();
    document.head.appendChild(tc);
  }

  /* ---------------- tabs / routing ---------------- */
  function initTabs() {
    window.addEventListener('hashchange', route);
    window.addEventListener('popstate', route);
    // Home links (wordmark, Today tab) go to the clean site URL, no #today.
    document.addEventListener('click', function (e) {
      var a = e.target.closest('a[data-home]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      if (location.hash) history.pushState(null, '', location.pathname + location.search);
      route();
    });
    var bar = $('#tabs');
    // Arrow-key navigation between tabs.
    bar.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var tabs = Array.prototype.slice.call(bar.querySelectorAll('[role=tab]'));
      var i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      var next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      next.focus();
      next.click();
      e.preventDefault();
    });
    initTabSwipe(bar);
    route();
  }

  /* Phone tab bar gesture (Rami, 2026-11-09): press a tab and slide — a pill
     follows the finger from tab to tab, the bar swells a little while held
     and stretches like rubber past either end; letting go opens the tab under
     the finger. A plain tap still works as a tap. Desktop is untouched. */
  function initTabSwipe(bar) {
    var mq = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
    var nav = bar.closest('.tabbar');
    var pill = el('span', 'tab-pill');
    pill.setAttribute('aria-hidden', 'true');
    bar.insertBefore(pill, bar.firstChild);
    var g = null, swallowClick = false;
    // Links would otherwise start a native drag (or a long-press preview)
    // and cancel the slide.
    Array.prototype.forEach.call(bar.querySelectorAll('[role=tab]'), function (t) { t.setAttribute('draggable', 'false'); });
    bar.addEventListener('dragstart', function (e) { e.preventDefault(); });
    bar.addEventListener('contextmenu', function (e) { if (mq && mq.matches) e.preventDefault(); });
    function tabs() { return Array.prototype.slice.call(bar.querySelectorAll('[role=tab]')); }
    function place(x, w) {
      pill.style.width = w + 'px';
      pill.style.transform = 'translateX(' + x + 'px)';
    }
    function settle() {   // pill to the selected tab
      if (!(mq && mq.matches)) return;
      var on = bar.querySelector('[role=tab][aria-selected="true"]');
      if (!on) { pill.style.opacity = '0'; return; }
      pill.style.opacity = '1';
      place(on.offsetLeft, on.offsetWidth);
    }
    function tabAt(x) {
      var ts = tabs(), r0 = bar.getBoundingClientRect();
      for (var i = 0; i < ts.length; i++) {
        var r = ts[i].getBoundingClientRect();
        if (x >= r.left && x < r.right) return ts[i];
      }
      return x < r0.left + r0.width / 2 ? ts[0] : ts[ts.length - 1];
    }
    function hover(t) {
      if (g.over === t) return;
      if (g.over) g.over.classList.remove('tab-over');
      g.over = t;
      t.classList.add('tab-over');
      if (navigator.vibrate && g.moved) { try { navigator.vibrate(6); } catch (e) { /* no haptics */ } }
    }
    bar.addEventListener('pointerdown', function (e) {
      if (!(mq && mq.matches) || e.button) return;
      var t = e.target.closest('[role=tab]');
      if (!t) return;
      g = { id: e.pointerId, x0: e.clientX, moved: false, over: null, held: false };
      g.timer = setTimeout(function () { if (g) { g.held = true; nav.classList.add('tb-press'); } }, 180);
      nav.classList.add('tb-touch');
      hover(t);
    });
    bar.addEventListener('pointermove', function (e) {
      if (!g || e.pointerId !== g.id) return;
      var dx = e.clientX - g.x0;
      if (!g.moved && Math.abs(dx) < 8) return;
      if (!g.moved) {
        g.moved = true;
        nav.classList.add('tb-press', 'tb-drag');
        // only now take over the pointer, so a plain tap stays a tap
        try { bar.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
      }
      var br = bar.getBoundingClientRect();
      var w = g.over.offsetWidth;
      var x = e.clientX - br.left - w / 2;
      var min = tabs()[0].offsetLeft, last = tabs()[tabs().length - 1], max = last.offsetLeft;
      // Rubber band past the ends: the pill eases out, the bar stretches.
      var over = x < min ? x - min : x > max ? x - max : 0;
      var pull = over ? (over > 0 ? 1 : -1) * Math.min(Math.abs(over), 120) : 0;
      x = over ? (over < 0 ? min : max) + pull * 0.12 : x;
      place(x, w);
      // Stretch toward the pull, at most 2%, nudged so the far edge stays put.
      var sxv = 1 + Math.abs(pull) / 6000;
      nav.style.setProperty('--tb-sx', sxv.toFixed(4));
      nav.style.setProperty('--tb-tx', ((pull < 0 ? -1 : 1) * (sxv - 1) * nav.offsetWidth / 2).toFixed(2) + 'px');
      hover(tabAt(e.clientX));
    });
    function end(e) {
      if (!g || (e && e.pointerId !== g.id)) return;
      clearTimeout(g.timer);
      var go = g.moved && e && e.type === 'pointerup' ? g.over : null;
      if (g.over) g.over.classList.remove('tab-over');
      nav.classList.remove('tb-press', 'tb-drag', 'tb-touch');
      nav.style.setProperty('--tb-sx', '1');
      nav.style.setProperty('--tb-tx', '0px');
      g = null;
      if (go) {
        swallowClick = true;   // the click that follows a slide isn't a second tap
        setTimeout(function () { swallowClick = false; }, 400);
        if (go.getAttribute('aria-selected') === 'true') settle();
        else go.click();
      } else settle();
    }
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    bar.addEventListener('click', function (e) {
      if (swallowClick && e.isTrusted) { e.preventDefault(); e.stopPropagation(); swallowClick = false; }
    }, true);
    window.addEventListener('hashchange', function () { setTimeout(settle, 0); });
    window.addEventListener('popstate', function () { setTimeout(settle, 0); });
    window.addEventListener('resize', settle);
    if (mq && mq.addEventListener) mq.addEventListener('change', settle);
    tabSettle = settle;
  }
  var tabSettle = function () {};

  /* The browser tab says where you are (2026-11-16). */
  var PAGE_TITLES = { fx: 'Currencies', positioning: 'Positioning',
    calendar: 'Calendar', news: 'News', learn: 'Learn', about: 'About' };
  /* Each About & help page names its own browser tab (2026-12-12). */
  var INFO_TITLES = { about: 'About', method: 'How the scores work', guide: 'Help',
    faq: 'Questions and answers', schedule: 'Update schedule', sources: 'Sources', new: 'What’s new',
    privacy: 'Privacy & disclaimer', contact: 'Contact', feedback: 'Feedback' };
  function pageTitle(tab, h) {
    var t = PAGE_TITLES[tab];
    if (!t) return SITE_TITLE;
    if (tab === 'learn' && h[1] && learn.byId[h[1]]) return learn.byId[h[1]].title + ' — Blue Street';
    if (tab === 'about' && h[1] && INFO_TITLES[h[1]]) return INFO_TITLES[h[1]] + ' — Blue Street';
    var sub = (h[1] || '').toUpperCase();
    if (tab === 'fx' && /^[A-Z]{6}$/.test(sub)) return sub.slice(0, 3) + '/' + sub.slice(3) + ' — Blue Street';
    if ((tab === 'fx' || tab === 'news' || tab === 'positioning') && /^[A-Z]{3}$/.test(sub)) {
      t = (sub === 'XAU' ? 'Gold' : sub === 'OIL' ? 'Oil' : sub) + (tab === 'fx' ? '' : ' · ' + t);
    }
    return t + ' — Blue Street';
  }
  function route() {
    var h = (location.hash || '#today').slice(1).split('/');
    if (h[0] === 'wire' || h[0] === 'flash') {   // Wire → Flash (2026-10-09) → merged into News (2026-10-18)
      h[0] = 'news';
      history.replaceState(null, '', '#' + h.join('/'));
    }
    if (h[0] === 'story') {     // Story view retired 2026-11-09: a chapter lands on its currency page
      h = (chapterHref(+h[1]) || '#fx').slice(1).split('/');
      history.replaceState(null, '', '#' + h.join('/'));
    }
    if (h[0] === 'banks') {     // Central banks moved into each currency's page (2026-11-09)
      h = ['fx'];
      history.replaceState(null, '', '#fx');
    }
    if (h[0] === 'drivers' || h[0] === 'engine') {   // Drivers became the Learn hub (2026-11-17)
      h = ['learn'];
      history.replaceState(null, '', '#learn');
    }
    var tab = TABS.indexOf(h[0]) >= 0 ? h[0] : 'today';
    var parent = tab in TAB_PARENT ? TAB_PARENT[tab] : tab;
    TABS.forEach(function (t) { var v = $('#view-' + t); if (v) v.hidden = t !== tab; });
    Array.prototype.forEach.call(document.querySelectorAll('#tabs [role=tab]'), function (a) {
      var on = a.getAttribute('data-tab') === parent;
      a.setAttribute('aria-selected', on ? 'true' : 'false');
      a.tabIndex = on ? 0 : -1;
    });
    tabSettle();
    if (tab === 'fx') {
      fx.focus = (h[1] || '').toUpperCase();
      renderFx();
    }
    if (tab === 'learn') renderLearn();
    if (tab === 'fx') setTimeout(queueScroll, 60);
    if (tab === 'event') { cal.event = h.slice(1).join('/'); renderEvent(); } else cal.event = '';
    if (tab === 'about') {   // About & help (Rami, 2026-11-09): one page at a time
      var pg = h[1] || 'about';
      if (!document.querySelector('.info-page[data-page="' + pg + '"]')) pg = 'about';
      Array.prototype.forEach.call(document.querySelectorAll('.info-page'), function (x) { x.hidden = x.getAttribute('data-page') !== pg; });
      var cur = '';
      Array.prototype.forEach.call(document.querySelectorAll('#info-nav a'), function (a) {
        if (a.getAttribute('data-page') === pg) { a.setAttribute('aria-current', 'page'); cur = a.textContent; } else a.removeAttribute('aria-current');
      });
      setText('#info-current', cur || INFO_TITLES[pg] || 'About & help');
      syncInfoPicker(true);
      if (pg === 'schedule') renderSchedule(); else stopSchedule();
    } else stopSchedule();
    if (tab === 'news') {
      var nm = (h[1] || '').toUpperCase();
      news.ccy = NEWS_MKTS.indexOf(nm) >= 0 ? nm : '';
      renderNews();
    }
    if (tab === 'article') {
      news.article = h.slice(1).join('/');
      renderArticle();
    } else {
      news.article = '';
      document.title = pageTitle(tab, h);
    }
    if (tab === 'positioning') {
      cot.focus = (h[1] || '').toUpperCase();
      renderCot();
    }
    updateSideNav(tab, parent);
    var active = $('#tab-' + (parent || tab));
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    var backY = tab === 'news' && news.listHash === location.hash && news.listY ? news.listY : 0;
    window.scrollTo(0, backY);
    if (backY) setTimeout(function () { window.scrollTo(0, backY); }, 60);
    if (tab === 'learn') learnScrollBack();
    syncReturnPill();
    syncLessonArrows();
    // Returning to a view at scroll 0 fires no scroll event: reveal now.
    measureScenes();
    queueScroll();
  }

  /* ---------------- side menu (optional layout) ----------------
     Rami, 2026-10-18: the same sections can sit in a collapsible side menu
     instead of the top tab bar. Choice saved per browser:
     localStorage bluestreet-nav = top|side, bluestreet-nav-collapsed = 1.
     Wide screens: a fixed rail (full or icons-only). Narrow screens: a
     drawer that slides in from the masthead button. */
  var NAV_ITEMS = [
    { id: 'today', label: 'Today', href: './', home: true, badge: 'focus-badge',
      ico: 'M3 3h10v10H3z M5.5 6h5 M5.5 8.5h5 M5.5 11h3' },
    { id: 'fx', label: 'Currencies', href: '#fx',
      ico: 'M6 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z M10 4.6a3.5 3.5 0 1 1 0 6.8' },
    { id: 'news', label: 'News', href: '#news',
      ico: 'M2.5 4.5h9v8h-9z M11.5 6.5h2v5a1 1 0 0 1-2 0 M4.5 6.5h5 M4.5 8.5h5 M4.5 10.5h3' },
    { id: 'learn', label: 'Learn', href: '#learn',
      ico: 'M2.5 3.5H7a1.5 1.5 0 0 1 1 .5v9a1.5 1.5 0 0 0-1-.5H2.5z M13.5 3.5H9a1.5 1.5 0 0 0-1 .5v9a1.5 1.5 0 0 1 1-.5h4.5z' },
    { id: 'calendar', label: 'Calendar', href: '#calendar',
      ico: 'M2.5 4h11v9.5h-11z M2.5 7h11 M5.5 2.5v3 M10.5 2.5v3' },
    { id: 'about', label: 'About & help', href: '#about', minor: true,
      ico: 'M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2z M8 7.2v4 M8 4.8v.2' }
  ];
  var nav = { mode: 'top', collapsed: false };
  function navIcon(d) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('class', 'sn-ico');
    svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
    return svg;
  }
  function isNarrow() { return window.matchMedia && window.matchMedia('(max-width: 980px)').matches; }
  function initSideNav() {
    try {
      nav.mode = localStorage.getItem('bluestreet-nav') === 'side' ? 'side' : 'top';
      nav.collapsed = localStorage.getItem('bluestreet-nav-collapsed') === '1';
    } catch (e) { /* private mode */ }
    // The top tab bar gets the same icons as the side menu (Rami, 2026-10-19).
    NAV_ITEMS.forEach(function (it) {
      var tab = document.querySelector('#tabs [data-tab="' + it.id + '"]');
      if (tab && !tab.querySelector('.sn-ico')) tab.insertBefore(navIcon(it.ico), tab.firstChild);
    });
    var box = $('#sidenav');
    if (!box) return;
    // Brand symbol at the top of the menu (links home).
    var logo = el('a', 'sn-logo');
    logo.href = './';
    logo.setAttribute('data-home', '');
    logo.setAttribute('aria-label', 'Blue Street — back to Today');
    var NS = 'http://www.w3.org/2000/svg', sv = document.createElementNS(NS, 'svg');
    sv.setAttribute('viewBox', '84 80 362 352');
    sv.setAttribute('class', 'sn-mark');
    sv.setAttribute('aria-hidden', 'true');
    var r = document.createElementNS(NS, 'rect');
    [['x', 92], ['y', 88], ['width', 30], ['height', 336], ['rx', 15]].forEach(function (a) { r.setAttribute(a[0], a[1]); });
    var pa = document.createElementNS(NS, 'path');
    pa.setAttribute('d', 'M108 150 H384 L438 210 L384 270 H108 Z');
    pa.setAttribute('stroke-width', '14');
    pa.setAttribute('stroke-linejoin', 'round');
    sv.appendChild(r); sv.appendChild(pa);
    logo.appendChild(sv);
    var wm = el('span', 'sn-label sn-brand', 'BLUE');
    wm.setAttribute('aria-label', 'Blue Street');
    var st = el('span', 'wm-st', 'ST');
    st.setAttribute('aria-hidden', 'true');
    wm.appendChild(st);
    logo.appendChild(wm);
    box.appendChild(logo);
    var list = el('nav', 'sn-list');
    NAV_ITEMS.forEach(function (it) {
      var a = el('a', 'sn-item' + (it.minor ? ' minor' : ''));
      a.href = it.href;
      if (it.home) a.setAttribute('data-home', '');
      a.setAttribute('data-nav', it.id);
      a.title = it.label;
      a.appendChild(navIcon(it.ico));
      a.appendChild(el('span', 'sn-label', it.label));
      if (it.badge) {
        var b = el('span', 'badge sn-badge');
        b.setAttribute('data-mirror', it.badge);
        b.hidden = true;
        a.appendChild(b);
      }
      list.appendChild(a);
      if (it.subs) {
        var sub = el('div', 'sn-subs');
        it.subs.forEach(function (sv) {
          var sa = el('a', 'sn-sub', sv[1]);
          sa.href = '#' + sv[0];
          sa.setAttribute('data-nav-sub', sv[0]);
          sub.appendChild(sa);
        });
        list.appendChild(sub);
      }
    });
    box.appendChild(list);
    var foot = el('div', 'sn-foot');
    var col = el('button', 'sn-btn sn-collapse');
    col.type = 'button';
    col.appendChild(navIcon('M10 4l-4 4 4 4'));
    col.appendChild(el('span', 'sn-label', 'Collapse'));
    col.addEventListener('click', function () { setNav('side', !nav.collapsed); });
    var top = el('button', 'sn-btn sn-top');
    top.type = 'button';
    top.appendChild(navIcon('M2.5 3.5h11 M2.5 6.5h11 M5 9.5l3 3 3-3'));
    top.appendChild(el('span', 'sn-label', 'Tabs on top'));
    top.title = 'Move the sections back to the top bar';
    top.addEventListener('click', function () {
      if (nav.mode === 'side') setNav('top', nav.collapsed);
      else { openDrawer(false); setNav('side', false); }
    });
    // Look: light/dark + colorway (Rami, 2026-10-19: these live in the menu,
    // which frees the masthead for the session chips on a phone).
    var look = el('div', 'sn-look');
    var modeB = el('button', 'sn-btn sn-mode');   // an iOS-style switch, brand blue when on
    modeB.type = 'button';
    modeB.setAttribute('role', 'switch');
    modeB.setAttribute('aria-checked', 'false');
    modeB.appendChild(navIcon('M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z'));
    modeB.appendChild(el('span', 'sn-label', 'Dark mode'));
    modeB.appendChild(el('span', 'sn-switch'));
    modeB.addEventListener('click', function () {
      var t = themeById(document.documentElement.getAttribute('data-theme')) || THEMES[0];
      var cw = colorwayOf(t.id);
      applyTheme(t.dark ? cw.light : cw.dark, true);
    });
    look.appendChild(modeB);
    var sw = el('div', 'sn-swatches');
    sw.setAttribute('role', 'radiogroup');
    sw.setAttribute('aria-label', 'Colorway');
    COLORWAYS.forEach(function (cw) {
      var b = el('button', 'sn-swatch');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('data-colorway', cw.light);
      b.title = cw.desc;
      b.setAttribute('aria-label', cw.desc);
      sw.appendChild(b);
    });
    sw.addEventListener('click', function (e) {
      var b = e.target.closest('[data-colorway]');
      if (!b) return;
      var cw = colorwayOf(b.getAttribute('data-colorway'));
      var dark = !!(themeById(document.documentElement.getAttribute('data-theme')) || {}).dark;
      applyTheme(dark ? cw.dark : cw.light, true);
    });
    if (COLORWAYS.length > 1) look.appendChild(sw);   // nothing to pick with one colorway
    foot.appendChild(look);
    foot.appendChild(col);
    foot.appendChild(top);
    box.appendChild(foot);

    // Close the drawer after choosing a section on a phone.
    box.addEventListener('click', function (e) {
      if (e.target.closest('a') && isNarrow()) openDrawer(false);
    });
    $('#sidenav-scrim').addEventListener('click', function () { openDrawer(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && box.classList.contains('open')) openDrawer(false);
    });
    $('#nav-btn').addEventListener('click', function () {
      if (isNarrow()) { openDrawer(!box.classList.contains('open')); return; }
      if (nav.mode === 'top') setNav('side', false);
      else setNav('side', !nav.collapsed);
    });
    // Mirror the tab-bar badges (live-thread count, focus LIVE).
    function syncBadges() {
      Array.prototype.forEach.call(box.querySelectorAll('[data-mirror]'), function (m) {
        var src = document.getElementById(m.getAttribute('data-mirror'));
        m.textContent = src ? src.textContent : '';
        m.hidden = !src || src.hidden || !src.textContent;
      });
    }
    if (window.MutationObserver) {
      var mo = new MutationObserver(syncBadges);
      ['wire-count', 'focus-badge'].forEach(function (id) {
        var n = document.getElementById(id);
        if (n) mo.observe(n, { attributes: true, childList: true, characterData: true, subtree: true });
      });
    }
    syncBadges();
    window.addEventListener('resize', function () { if (!isNarrow()) openDrawer(false); });
    applyNav();
  }
  function setNav(mode, collapsed) {
    nav.mode = mode;
    nav.collapsed = !!collapsed;
    try {
      localStorage.setItem('bluestreet-nav', mode);
      localStorage.setItem('bluestreet-nav-collapsed', nav.collapsed ? '1' : '0');
    } catch (e) { /* private mode */ }
    if (mode === 'top') openDrawer(false);
    applyNav();
  }
  function applyNav() {
    var root = document.documentElement, side = nav.mode === 'side';
    root.setAttribute('data-nav', nav.mode);
    if (side && nav.collapsed) root.setAttribute('data-nav-collapsed', ''); else root.removeAttribute('data-nav-collapsed');
    var box = $('#sidenav');
    if (box) box.hidden = !side && !box.classList.contains('open');
    var btn = $('#nav-btn');
    if (btn) {
      btn.setAttribute('aria-pressed', side ? 'true' : 'false');
      var ph = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;   // phones: settings sheet
      btn.setAttribute('aria-label', ph ? 'Settings' : 'Side menu');
      btn.title = ph ? 'Settings' : isNarrow() ? 'Menu' : (!side ? 'Show the sections as a side menu' : (nav.collapsed ? 'Expand the side menu' : 'Collapse the side menu'));
    }
    var col = box && box.querySelector('.sn-collapse .sn-label');
    if (col) col.textContent = nav.collapsed ? 'Expand' : 'Collapse';
    var lay = box && box.querySelector('.sn-top .sn-label');
    if (lay) lay.textContent = side ? 'Tabs on top' : 'Tabs on the side';
    syncSideTheme();
    // The masthead height changes when the tab bar hides; re-measure.
    setTimeout(function () { window.dispatchEvent(new Event('resize')); }, 30);
  }
  /* Side-menu look controls mirror the current theme. */
  function syncSideTheme() {
    var box = $('#sidenav');
    if (!box) return;
    var t = themeById(document.documentElement.getAttribute('data-theme')) || THEMES[0];
    var dark = !!t.dark, cw = colorwayOf(t.id);
    var mb = box.querySelector('.sn-mode');
    if (mb) mb.setAttribute('aria-checked', dark ? 'true' : 'false');
    Array.prototype.forEach.call(box.querySelectorAll('.sn-swatch'), function (b) {
      var c = colorwayOf(b.getAttribute('data-colorway'));
      var shown = themeById(dark ? c.dark : c.light);
      if (shown) b.style.background = swatchBg(shown);
      b.setAttribute('aria-checked', c === cw ? 'true' : 'false');
    });
  }

  function openDrawer(on) {
    var box = $('#sidenav'), scrim = $('#sidenav-scrim');
    if (!box) return;
    if (on) box.hidden = false;
    box.classList.toggle('open', !!on);
    if (!on && nav.mode !== 'side') setTimeout(function () { if (!box.classList.contains('open')) box.hidden = true; }, 260);
    if (scrim) scrim.hidden = !on;
    document.documentElement.classList.toggle('sn-locked', !!on);
  }
  function updateSideNav(tab, parent) {
    var box = $('#sidenav');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('[data-nav]'), function (a) {
      var on = a.getAttribute('data-nav') === (parent || tab);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-nav-sub]'), function (a) {
      if (a.getAttribute('data-nav-sub') === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  /* First two sentences of a headline (one if two run past ~45 words).
     A sentence ends at . ! or ? followed by a space and a capital, digit or
     quote — so "4.5%" and "U.S." don't split. */
  function shortHeadline(t) { return firstSentences(t, 2, 45); }
  /* First `max` sentences; drops trailing ones while the total runs past `words`. */
  function firstSentences(t, max, words) {
    if (!t) return t;
    var out = [], start = 0;
    for (var i = 0; i < t.length && out.length < max; i++) {
      if ('.!?'.indexOf(t[i]) < 0) continue;
      var j = i + 1;
      while (j < t.length && '"\'”’)'.indexOf(t[j]) >= 0) j++;
      if (j < t.length && t[j] !== ' ') continue;
      var k = j; while (k < t.length && t[k] === ' ') k++;
      if (k < t.length && !/[A-Z0-9"“'‘]/.test(t[k])) continue;
      if (/(^|\s)[A-Z]\.$/.test(t.slice(Math.max(0, i - 2), i + 1))) continue;   // U.S.
      out.push(t.slice(start, j).trim());
      start = k;
    }
    if (!out.length) return t.trim();
    if (out.length < max && start < t.length) { /* fewer sentences than max: keep the rest too */ out.push(t.slice(start).trim()); }
    while (out.length > 1 && out.join(' ').split(/\s+/).length > words) out.pop();
    return out.join(' ');
  }

  /* ---------------- clock + sessions ---------------- */
  function startClock() {
    function tick() {
      var now = new Date();
      // The reader's own time, with its zone (Rami, 2026-11-16: not UTC).
      var tz = '';
      try {
        tz = (new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(now)
          .filter(function (x) { return x.type === 'timeZoneName'; })[0] || {}).value || '';
      } catch (e) { /* old browser: time only */ }
      setText('#clock-utc', now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + (tz ? ' ' + tz : ''));
      renderSessions(now);
      tickRelTimes();
    }
    tick();
    // Fire just after each minute turns over, so the clock is never behind.
    (function next() { setTimeout(function () { tick(); next(); }, 60000 - (Date.now() % 60000) + 150); })();
    setInterval(tick, 30000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  }

  /* FX sessions, each judged on its own city's clock so daylight-saving
     shifts are handled automatically (Intl time zones):
       Sydney 07:00–16:00, Tokyo 09:00–18:00, London 08:00–17:00,
       New York 08:00–17:00 — local time, Monday–Friday.
     On top of that the FX week runs Sunday 17:00 → Friday 17:00 New York
     time, so nothing shows open over the weekend. Holidays are not modelled. */
  var SESSIONS = [
    { code: 'SYD', city: 'Sydney',   tz: 'Australia/Sydney', open: 7 * 60, close: 16 * 60 },
    { code: 'TYO', city: 'Tokyo',    tz: 'Asia/Tokyo',       open: 9 * 60, close: 18 * 60 },
    { code: 'LDN', city: 'London',   tz: 'Europe/London',    open: 8 * 60, close: 17 * 60 },
    { code: 'NYC', city: 'New York', tz: 'America/New_York', open: 8 * 60, close: 17 * 60 }
  ];
  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  /* Weekday (0–6) and minutes after midnight in a given time zone. */
  function zoned(now, tz) {
    var parts = {};
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(now).forEach(function (p) { parts[p.type] = p.value; });
    return { wd: WD[parts.weekday], mins: (parseInt(parts.hour, 10) % 24) * 60 + parseInt(parts.minute, 10) };
  }

  function fxWeekOpen(now) {
    var ny = zoned(now, 'America/New_York');
    if (ny.wd === 6) return false;                       // Saturday
    if (ny.wd === 0) return ny.mins >= 17 * 60;          // Sunday from 17:00
    if (ny.wd === 5) return ny.mins < 17 * 60;           // Friday until 17:00
    return true;
  }

  /* Minutes until the FX week reopens (Sunday 17:00 New York). */
  function minsUntilMarketOpen(now) {
    var ny = zoned(now, 'America/New_York');
    var days = (7 - ny.wd) % 7;                          // to Sunday
    return days * 1440 + 17 * 60 - ny.mins;
  }

  function hm(mins) {
    if (mins >= 1440) return Math.floor(mins / 1440) + 'd ' + Math.floor((mins % 1440) / 60) + 'h';
    var h = Math.floor(mins / 60), m = mins % 60;
    return (h ? h + 'h ' : '') + m + 'm';
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* Minutes until this session next opens (local weekdays only). */
  function minsUntilOpen(z, s) {
    for (var d = 0; d <= 7; d++) {
      var wd = (z.wd + d) % 7;
      if (wd === 0 || wd === 6) continue;
      if (d === 0 && z.mins >= s.open) continue;
      return d * 1440 + s.open - z.mins;
    }
    return null;
  }

  function renderSessions(now) {
    var box = $('#sessions');
    if (!box) return;
    var marketOpen = fxWeekOpen(now);
    box.textContent = '';
    SESSIONS.forEach(function (s) {
      var z = zoned(now, s.tz);
      var weekday = z.wd >= 1 && z.wd <= 5;
      var open = marketOpen && weekday && z.mins >= s.open && z.mins < s.close;
      var hours = pad2(s.open / 60) + ':00–' + pad2(s.close / 60) + ':00 local';
      var status;
      if (open) {
        status = 'open · closes in ' + hm(s.close - z.mins);
      } else {
        var wait = minsUntilOpen(z, s);
        // Over the weekend a session can't open before the FX week does.
        if (!marketOpen && wait != null) wait = Math.max(wait, minsUntilMarketOpen(now));
        status = (marketOpen ? 'closed' : 'closed — FX market shut for the weekend') +
          (wait != null ? ' · opens in ' + hm(wait) : '');
      }
      var chip = el('span', 'sess' + (open ? ' open' : ''), s.code);
      chip.title = s.city + ' ' + hours + ' — ' + status;
      chip.setAttribute('aria-label', s.city + ' session ' + status);
      box.appendChild(chip);
      renderSessionClock(s, z, open, hours, status);
    });
  }

  /* Calendar: one analog clock per FX session, showing that city's local time
     (Rami, 2026-10-19). Out of session = greyed out; in session = lit with a
     warm light from the top down. Built once, hands updated on every tick. */
  function renderSessionClock(s, z, open, hours, status) {
    var box = $('#sess-clocks');
    if (!box) return;
    var NS = 'http://www.w3.org/2000/svg';
    var fig = box.querySelector('[data-sess="' + s.code + '"]');
    if (!fig) {
      fig = el('figure', 'sclock');
      fig.setAttribute('data-sess', s.code);
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      svg.setAttribute('class', 'sclock-face');
      svg.setAttribute('aria-hidden', 'true');
      var mk = function (tag, attrs, cls) {
        var n = document.createElementNS(NS, tag);
        Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
        if (cls) n.setAttribute('class', cls);
        svg.appendChild(n);
        return n;
      };
      var gid = 'glow-' + s.code;
      var defs = document.createElementNS(NS, 'defs');
      var lg = document.createElementNS(NS, 'linearGradient');
      lg.setAttribute('id', gid); lg.setAttribute('x1', '0'); lg.setAttribute('y1', '0'); lg.setAttribute('x2', '0'); lg.setAttribute('y2', '1');
      [['0', '#ffd48a', '0.95'], ['0.55', '#ffe6bd', '0.35'], ['1', '#fff4e0', '0']].forEach(function (st) {
        var stop = document.createElementNS(NS, 'stop');
        stop.setAttribute('offset', st[0]); stop.setAttribute('stop-color', st[1]); stop.setAttribute('stop-opacity', st[2]);
        lg.appendChild(stop);
      });
      defs.appendChild(lg);
      svg.appendChild(defs);
      mk('circle', { cx: 50, cy: 50, r: 46 }, 'sc-dial');
      mk('circle', { cx: 50, cy: 50, r: 46, fill: 'url(#' + gid + ')' }, 'sc-glow');
      for (var k = 0; k < 12; k++) {
        var a = k * Math.PI / 6, r1 = k % 3 ? 39 : 35;
        mk('line', { x1: 50 + r1 * Math.sin(a), y1: 50 - r1 * Math.cos(a), x2: 50 + 42 * Math.sin(a), y2: 50 - 42 * Math.cos(a) }, k % 3 ? 'sc-tick' : 'sc-tick major');
      }
      mk('line', { x1: 50, y1: 50, x2: 50, y2: 27 }, 'sc-hour');
      mk('line', { x1: 50, y1: 50, x2: 50, y2: 15 }, 'sc-min');
      mk('circle', { cx: 50, cy: 50, r: 3.2 }, 'sc-pin');
      fig.appendChild(svg);
      var cap = el('figcaption');
      cap.appendChild(el('span', 'sc-city', s.code));
      cap.appendChild(el('span', 'sc-time mono'));
      fig.appendChild(cap);
      box.appendChild(fig);
    }
    var h = Math.floor(z.mins / 60), m = z.mins % 60;
    fig.querySelector('.sc-hour').setAttribute('transform', 'rotate(' + ((h % 12) * 30 + m * 0.5) + ' 50 50)');
    fig.querySelector('.sc-min').setAttribute('transform', 'rotate(' + (m * 6) + ' 50 50)');
    fig.querySelector('.sc-time').textContent = pad2(h) + ':' + pad2(m);
    fig.classList.toggle('open', !!open);
    fig.title = s.city + ' · ' + hours + ' — ' + status;
    fig.setAttribute('aria-label', s.city + ' ' + pad2(h) + ':' + pad2(m) + ', session ' + status);
  }

  /* ---------------- About & help (2026-12-12) ---------------- */
  /* The grouped page list sits open beside the page on wide screens; on
     phones it folds into a "page picker" that closes after each pick. */
  function infoNarrow() { return window.matchMedia && window.matchMedia('(max-width: 760px)').matches; }
  function syncInfoPicker(picked) {
    var d = $('#info-picker');
    if (!d) return;
    if (!infoNarrow()) d.open = true;
    else if (picked) d.open = false;
  }
  window.addEventListener('resize', function () { syncInfoPicker(false); });
  (function () {
    var d = $('#info-picker');
    if (!d) return;
    if (infoNarrow()) d.open = false;
    // On wide screens the list is the sidebar: it never folds away.
    d.addEventListener('toggle', function () { if (!infoNarrow() && !d.open) d.open = true; });
  })();

  /* Help search and FAQ filter (2026-12-12): short answers first, the
     detail a tap away. Search reads the questions and answers already on
     these pages, so there's nothing extra to keep in step. */
  function helpNorm(t) {
    return (t || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ');
  }
  function helpHit(text, words) {
    for (var i = 0; i < words.length; i++) if (text.indexOf(words[i]) < 0) return false;
    return true;
  }
  var HELP_PAGES = [
    ['What Blue Street is', '#about', 'about who made covers currencies gold oil believes'],
    ['How the scores work', '#about/method', 'score strength points weights factors drivers rates inflation growth tested'],
    ['Update schedule', '#about/schedule', 'schedule edition editions time times next london new york open close weekend saturday sunday'],
    ['Sources', '#about/sources', 'sources data where from central banks reuters cftc fred'],
    ['Privacy & disclaimer', '#about/privacy', 'privacy tracking disclaimer advice cookies fonts'],
    ["What's new", '#about/new', 'new changes updates recent']
  ];
  (function () {
    var input = $('#help-search'), out = $('#help-results');
    if (!input || !out) return;
    function run() {
      var q = helpNorm(input.value).trim();
      out.textContent = '';
      if (q.length < 2) { out.hidden = true; return; }
      var words = q.split(' '), n = 0;
      var list = el('div', 'faq');
      Array.prototype.forEach.call(document.querySelectorAll('.info-page[data-page="faq"] .faq details, .info-page[data-page="method"] .faq details'), function (d) {
        if (n >= 6 || !helpHit(helpNorm(d.textContent), words)) return;
        var c = d.cloneNode(true);
        c.open = false;
        list.appendChild(c);
        n++;
      });
      var links = el('div', 'help-pages');
      HELP_PAGES.forEach(function (pg) {
        if (!helpHit(helpNorm(pg[0] + ' ' + pg[2]), words)) return;
        var a = el('a', null, pg[0]);
        a.href = pg[1];
        links.appendChild(a);
      });
      Array.prototype.forEach.call(document.querySelectorAll('.guide-steps .gs-head'), function (h) {
        var li = h.parentNode;
        if (!helpHit(helpNorm(li.textContent), words)) return;
        var a = el('a', null, h.querySelector('b').textContent + ' tab');
        a.href = h.getAttribute('href');
        links.appendChild(a);
      });
      if (n) out.appendChild(list);
      if (links.firstChild) {
        out.appendChild(el('p', 'hr-label', n ? 'Pages' : 'Pages that match'));
        out.appendChild(links);
      }
      if (!n && !links.firstChild) out.appendChild(el('p', 'hr-none', 'Nothing matches yet. Try another word, or browse the questions and answers.'));
      out.hidden = false;
    }
    input.addEventListener('input', run);
  })();
  (function () {
    var input = $('#faq-search'), none = $('#faq-none');
    if (!input) return;
    input.addEventListener('input', function () {
      var q = helpNorm(input.value).trim(), words = q ? q.split(' ') : [], shown = 0, hits = [];
      Array.prototype.forEach.call(document.querySelectorAll('.info-page[data-page="faq"] .faq-group'), function (g) {
        var any = 0;
        Array.prototype.forEach.call(g.querySelectorAll('details'), function (d) {
          var ok = !words.length || helpHit(helpNorm(d.textContent), words);
          d.hidden = !ok;
          if (ok) { any++; if (words.length) hits.push(d); }
        });
        g.hidden = !any;
        shown += any;
      });
      // Open the answers when the filter leaves only a few.
      hits.forEach(function (d) { d.open = hits.length <= 3; });
      if (none) none.hidden = shown > 0;
    });
  })();

  /* Update schedule: today's editions on a day line, in Chicago time (the
     clock the editions run on), with the reader's own time beside it. */
  var lastEditionIso = '';
  var schedTimer = 0;
  var SCHED_WEEKDAY = [[2, 0, 'London open'], [8, 30, 'New York open'], [16, 0, 'New York close']];
  var SCHED_WEEKEND = [[8, 30, 'Weekend edition']];
  function chicagoParts(d) {
    var parts = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour12: false, year: 'numeric', month: 'numeric',
      day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' })
      .formatToParts(d).forEach(function (x) { parts[x.type] = x.value; });
    return parts;
  }
  function schedClock(h, m) {
    return (h % 12 || 12) + ':' + pad2(m) + (h < 12 ? ' AM' : ' PM');
  }
  function fmtLeft(ms) {
    var mins = Math.max(1, Math.round(ms / 60000)), h = Math.floor(mins / 60), m = mins % 60;
    return h ? h + (h === 1 ? ' hour' : ' hours') + (m ? ' ' + m + ' min' : '') : m + ' min';
  }
  function stopSchedule() { if (schedTimer) { clearInterval(schedTimer); schedTimer = 0; } }
  function renderSchedule() {
    stopSchedule();
    drawSchedule();
    schedTimer = setInterval(drawSchedule, 60000);
  }
  function drawSchedule() {
    var box = $('#sched-live'), line = $('#sl-day');
    if (!box || !line) return;
    var now = new Date(), cp;
    try { cp = chicagoParts(now); } catch (e) { box.hidden = true; return; }
    var weekend = cp.weekday === 'Sat' || cp.weekday === 'Sun';
    var slots = weekend ? SCHED_WEEKEND : SCHED_WEEKDAY;
    var nowMin = (parseInt(cp.hour, 10) % 24) * 60 + parseInt(cp.minute, 10);
    // The reader's offset from Chicago, in minutes, to show their own time.
    var wall = Date.UTC(+cp.year, +cp.month - 1, +cp.day, parseInt(cp.hour, 10) % 24, +cp.minute);
    var chiOffset = Math.round((wall - Math.floor(now.getTime() / 60000) * 60000) / 60000);   // Chicago minus UTC
    var localOffset = -now.getTimezoneOffset();
    var shift = localOffset - chiOffset;
    function local(h, m) {
      if (!shift) return '';
      var t = ((h * 60 + m + shift) % 1440 + 1440) % 1440;
      return schedClock(Math.floor(t / 60), t % 60) + ' your time';
    }
    var nx = nextEdition(now, lastEditionIso);
    var nxMin = -1;
    if (nx) {
      var np = chicagoParts(nx);
      if (np.day === cp.day) nxMin = (parseInt(np.hour, 10) % 24) * 60 + parseInt(np.minute, 10);
    }

    line.textContent = '';
    var track = el('div', 'sl-track');
    [0, 6, 12, 18].forEach(function (h) {
      var tk = el('span', 'sl-tick', h === 0 ? '12 AM' : h === 12 ? 'Noon' : (h % 12) + (h < 12 ? ' AM' : ' PM'));
      tk.style.left = (h / 24 * 100) + '%';
      track.appendChild(tk);
    });
    var fill = el('span', 'sl-fill');
    fill.style.width = (nowMin / 1440 * 100) + '%';
    track.appendChild(fill);
    var nowDot = el('span', 'sl-now');
    nowDot.style.left = (nowMin / 1440 * 100) + '%';
    nowDot.title = 'Now';
    track.appendChild(nowDot);
    var cards = el('ol', 'sl-cards' + (slots.length === 1 ? ' one' : ''));
    slots.forEach(function (sl) {
      var at = sl[0] * 60 + sl[1];
      var state = at === nxMin ? 'next' : at <= nowMin ? 'done' : 'later';
      var dot = el('span', 'sl-dot ' + state);
      dot.style.left = (at / 1440 * 100) + '%';
      track.appendChild(dot);
      var li = el('li', 'sl-card ' + state);
      li.appendChild(el('span', 'sl-state', state === 'next' ? 'Next' : state === 'done' ? 'Out' : 'Later today'));
      li.appendChild(el('b', null, sl[2]));
      li.appendChild(el('span', 'sl-time', schedClock(sl[0], sl[1]) + ' CT'));
      var lt = local(sl[0], sl[1]);
      if (lt) li.appendChild(el('span', 'sl-local', lt));
      cards.appendChild(li);
    });
    var nowLbl = el('p', 'sl-nowlbl', 'Now: ' + schedClock(parseInt(cp.hour, 10) % 24, +cp.minute) + ' CT, ' +
      (weekend ? 'the weekend (currency markets are closed)' : cp.weekday === 'Fri' && nowMin >= 960 ? 'Friday after the close' : 'a trading day'));
    line.appendChild(track);
    line.appendChild(cards);

    var head = $('#sl-next');
    head.textContent = '';
    if (nx) {
      var name = editionName(new Date(nx.getTime() - 30 * 60000).toISOString()) || 'Next edition';
      if (name !== 'Weekend edition') name += ' edition';
      head.appendChild(el('span', 'sl-kicker', 'Next edition'));
      head.appendChild(el('b', null, name));
      var np2 = chicagoParts(nx), today = np2.day === cp.day;
      var whenTxt = (today ? 'ready by ' : 'ready ' + np2.weekday.replace('Sat', 'Saturday').replace('Sun', 'Sunday').replace('Mon', 'Monday')
        .replace('Tue', 'Tuesday').replace('Wed', 'Wednesday').replace('Thu', 'Thursday').replace('Fri', 'Friday') + ' by ') +
        schedClock(parseInt(np2.hour, 10) % 24, +np2.minute) + ' CT';
      var lt2 = local(parseInt(np2.hour, 10) % 24, +np2.minute);
      head.appendChild(el('span', 'sl-when', whenTxt + (lt2 ? ' (' + lt2 + ')' : '') + ', in ' + fmtLeft(nx - now) + '.'));
    }
    setText('#sl-note', nowLbl.textContent + '.');
    box.hidden = false;
  }

  /* ---------------- edition / today ---------------- */
  /* Which edition is on screen and how old it is (2026-11-16). The edition's
     name comes from when its words were written, read in Chicago time, the
     clock the schedule runs on: London open before 5 AM, New York open before
     noon, New York close after; one edition a day at weekends. */
  function editionName(iso) {
    var d = new Date(iso);
    if (!isFinite(d)) return '';
    var parts = {};
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', hour12: false })
        .formatToParts(d).forEach(function (x) { parts[x.type] = x.value; });
    } catch (e) { return ''; }
    if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return 'Weekend edition';
    var hr = parseInt(parts.hour, 10) % 24;
    return hr < 5 ? 'London open' : hr < 12 ? 'New York open' : 'New York close';
  }
  /* When the next edition is due, as an instant. The schedule is in Chicago
     time: 2:00 AM, 8:30 AM and 4:00 PM on weekdays, 8:30 AM at weekends. */
  /* The next scheduled edition after the one on screen. Editions land before
     their time (the New York open is out by about 8:20 for 8:30), so a slot
     the current edition already filled is skipped (Rami, 2026-11-17). */
  function nextEdition(now, editionIso) {
    var parts = {};
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour12: false, year: 'numeric', month: 'numeric',
        day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
        .formatToParts(now).forEach(function (x) { parts[x.type] = +x.value; });
    } catch (e) { return null; }
    // "Chicago wall clock" as if it were UTC; the gap to the real instant is the zone offset.
    var wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
    var offset = wall - Math.floor(now.getTime() / 1000) * 1000;
    var ed = editionIso ? Date.parse(editionIso) : NaN, edWall = isNaN(ed) ? null : ed + offset;
    for (var d = 0; d < 4; d++) {
      var day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + d));
      var wd = day.getUTCDay(), slots = (wd === 0 || wd === 6) ? [[8, 30]] : [[2, 0], [8, 30], [16, 0]];
      for (var i = 0; i < slots.length; i++) {
        var t = day.getTime() + (slots[i][0] * 60 + slots[i][1]) * 60000;
        var filled = edWall != null && edWall <= t && t - edWall <= 90 * 60000;
        if (t > wall + 60000 && !filled) return new Date(t - offset);
      }
    }
    return null;
  }

  function stampEdition(iso) {
    if (iso && (!lastEditionIso || Date.parse(iso) > Date.parse(lastEditionIso))) lastEditionIso = iso;
    var name = iso ? editionName(iso) : '';
    if (!name) return;
    setText('#edition-name', ' · ' + name);
    var box = $('#hero-stamp');
    if (!box) return;
    box.textContent = '';
    box.appendChild(document.createTextNode((name === 'Weekend edition' ? name : name + ' edition') + ' · '));
    box.appendChild(relTimeEl(iso));
    var nx = nextEdition(new Date(), iso);
    if (nx) {
      var sameDay = nx.toDateString() === new Date().toDateString();
      box.appendChild(document.createTextNode(' · next at ' + nx.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) +
        (sameDay ? '' : ' ' + nx.toLocaleDateString('en-US', { weekday: 'short' }))));
    }
    box.hidden = false;
  }
  function renderEdition(d) {
    if (d.date) {
      var p = d.date.split('-');
      var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      var label = months[parseInt(p[1], 10) - 1] + ' ' + parseInt(p[2], 10) + ', ' + p[0];
      setText('#edition-date', label);
      setText('#hero-date', '· ' + label);
    }
    // Rami, 2026-10-19: Today's read is 1–2 sentences, max. The editions are
    // told so; this keeps the page honest if a long one slips through.
    // Rami, 2026-11-09: the whole read, big, rising in word by word.
    var h = $('#today-headline');
    h.textContent = '';
    (shortHeadline(d.headline) || 'Today’s edition').split(/\s+/).forEach(function (w, i) {
      if (i) h.appendChild(document.createTextNode(' '));
      var sp = el('span', 'hw', w);
      sp.style.setProperty('--i', i);
      h.appendChild(sp);
    });
    queueScroll();
  }

  /* Numbers inside a data point get emphasis (split + textContent, no HTML). */
  var NUM_RE = /([+\-−~]?[$¥€£]?\d+(?:[.,]\d+)*(?:[–-]\d+(?:[.,]\d+)*)?(?:\s?(?:%|bp|T|k|bn)\b|%)?)/;
  function withFigures(node, text) {
    String(text).split(NUM_RE).forEach(function (part, i) {
      if (!part) return;
      node.appendChild(i % 2 ? el('b', 'fig mono', part) : document.createTextNode(part));
    });
    return node;
  }

  /* Today by currency (Rami, 2026-10-19 as Today's chapter cards; moved to
     Currencies 2026-11-09, as a side-scrolling row at full size): currency,
     lean, today's read (1–3 sentences), the top related headlines, and
     "More on …" into that currency's page, which carries the full read.
     Today gets a mini version (flag, name, lean, one line). Re-rendered when
     news.json / currencies.json land. */
  function chapterHref(n) {
    var chs = (story && story.chapters) || [];
    if (!(n >= 1 && n <= chs.length)) return null;
    var code = chapterCcy(chs[n - 1], n - 1);
    return code ? '#fx/' + code : '#fx';
  }
  function chapterFor(code) {
    var chs = (story && story.chapters) || [];
    for (var i = 0; i < chs.length; i++) if (chapterCcy(chs[i], i) === code) return chs[i];
    return null;
  }
  function leanMark(code) {
    var lean = chapterLean(code);
    if (!lean) return null;
    var L = NEWS_LEAN[lean.dir];
    var lt = el('span', 'chc-lean ' + L.cls);
    lt.appendChild(trendIcon(L.cls));
    lt.title = lean.title;
    lt.appendChild(el('span', 'sr-only', lean.title));
    return lt;
  }
  function renderCcyCards(d) {
    renderMiniCards(d);
    var box = $('#fx-cards'), qbox = $('#fx-quiet');
    if (!box) return;
    box.textContent = '';
    var chs = d.chapters || [];
    var quiet = [];
    chs.forEach(function (ch, i) {
      // Hercules flags a chapter `quiet` when nothing really changed since the
      // last edition: it folds into one line under the row.
      var code = chapterCcy(ch, i);
      var href = code ? '#fx/' + code : '#fx';
      var li = el('li');
      var card = el('article', 'card ch-card gl-scope');

      var head = el('header', 'chc-head');
      if (code) head.appendChild(flagEl(code));
      var h = el('h2', 'chc-title');
      var ha = el('a', null, ch.title);
      ha.href = href;
      h.appendChild(ha);
      head.appendChild(h);
      var lt = leanMark(code);
      if (lt) head.appendChild(lt);
      card.appendChild(head);

      var read = el('p', 'chc-read');
      withFigures(read, firstSentences(ch.teaser || ch.fx || '', 3, 60));
      card.appendChild(read);

      var items = code ? topNewsFor(code, 3) : [];
      if (items.length) {
        var nw = el('div', 'chc-news');
        nw.appendChild(el('h3', 'section-label', 'In the news'));
        var ul = el('ul');
        items.forEach(function (it) {
          var nli = el('li');
          var a = el('a', 'chc-hl');
          a.href = newsHref(it);
          var x = (it.impact || []).filter(function (y) { return y && y.ccy === code; })[0];
          if (x) { var Lx = NEWS_LEAN[x.dir] || NEWS_LEAN.mixed; var ic = el('span', 'chc-ic ' + Lx.cls); ic.appendChild(trendIcon(Lx.cls)); a.appendChild(ic); }
          a.appendChild(el('span', 'chc-hl-t', it.headline));
          nli.appendChild(a);
          var m = el('span', 'chc-src meta');
          m.appendChild(document.createTextNode((it.source || '') + ' · '));
          m.appendChild(newsWhenEl(it));
          nli.appendChild(m);
          ul.appendChild(nli);
        });
        nw.appendChild(ul);
        card.appendChild(nw);
      }

      var more = el('a', 'chc-more', 'More on ' + ch.title + ' →');
      more.href = href;
      card.appendChild(more);
      li.appendChild(card);
      box.appendChild(li);
    });
    if (qbox) {
      qbox.textContent = '';
      qbox.hidden = !quiet.length;
      if (quiet.length) {
        qbox.appendChild(el('span', 'quiet-lbl', 'Quiet today'));
        quiet.forEach(function (i, k) {
          if (k) qbox.appendChild(document.createTextNode(' · '));
          var a = el('a', null, chs[i].title);
          a.href = chapterHref(i + 1);
          qbox.appendChild(a);
        });
        qbox.appendChild(el('span', 'quiet-note', 'No new story since the last edition.'));
      }
    }
    updateStripNav();
  }

  /* Today's "By currency" row (Rami, 2026-11-09): a small version of the
     card above — flag and name, the lean at top right, one line of the
     read. Tap = that currency's page. */
  function renderMiniCards(d) {
    var box = $('#today-ccys');
    if (!box) return;
    box.textContent = '';
    (d.chapters || []).forEach(function (ch, i) {
      var code = chapterCcy(ch, i);
      var li = el('li');
      var a = el('a', 'mini-card card');
      a.href = code ? '#fx/' + code : '#fx';
      var head = el('span', 'mc-head');
      if (code) head.appendChild(flagEl(code));
      head.appendChild(el('b', 'mc-title', ch.title));
      var lt = leanMark(code);
      if (lt) head.appendChild(lt);
      a.appendChild(head);
      a.appendChild(el('span', 'mc-read', firstSentences(ch.teaser || ch.fx || '', 1, 40)));
      // Say it's tappable (Rami, 2026-11-09): same place the tile goes.
      a.appendChild(el('span', 'mc-more', 'See more →'));
      li.appendChild(a);
      box.appendChild(li);
    });
    updateStripNav();
  }

  /* Lean for a chapter card: the strength-board score for a currency (sum of
     pillar scores), else the News read for gold / oil. Evidence, not a call. */
  function chapterLean(code) {
    if (!code) return null;
    var c = fx.data && fxGet(code);
    if (c) {
      var sc = fxScore(c);
      return { dir: sc > 0 ? 'bullish' : sc < 0 ? 'bearish' : 'mixed',
        title: 'Pillars net ' + (sc > 0 ? '+' : '') + sc + ' for ' + code + ' — evidence, not a call' };
    }
    var nr = news.data && news.data.narratives && news.data.narratives[code];
    if (nr && NEWS_LEAN[nr.lean]) return { dir: nr.lean, title: 'Headlines lean ' + nr.lean + ' — evidence, not a call' };
    return null;
  }
  /* Highest-impact recent headlines touching a market (news.json). */
  function topNewsFor(code, n) {
    var all = ((news.data && news.data.items) || []).filter(function (it) {
      return it && it.headline && (it.ts || it.date) && newsTouches(it, code);
    });
    all.sort(function (a, b) { return (newsImpact(b) - newsImpact(a)) || (newsTime(b) - newsTime(a)); });
    return all.slice(0, n);
  }

  /* Which market a chapter is about: currencies.json `chapter` join, else
     the chapter title. */
  var CCY_TITLE = [[/new zealand|kiwi/i, 'NZD'], [/austral|aussie/i, 'AUD'], [/canad|loonie/i, 'CAD'],
    [/\b(us|u\.s\.)\s+dollar|greenback/i, 'USD'], [/\beuro\b/i, 'EUR'], [/pound|sterling|\bgbp\b/i, 'GBP'],
    [/\byen\b/i, 'JPY'], [/franc|swiss/i, 'CHF'], [/\bgold\b/i, 'XAU'], [/\boil\b|crude|brent|\bwti\b/i, 'OIL']];
  function chapterCcy(ch, i) {
    var list = (fx.data && fx.data.currencies) || [];
    for (var k = 0; k < list.length; k++) if (+list[k].chapter === i + 1) return list[k].ccy;
    for (var j = 0; j < CCY_TITLE.length; j++) if (CCY_TITLE[j][0].test(ch.title || '')) return CCY_TITLE[j][1];
    return null;
  }
  /* ---------------- reveal on scroll ----------------
     [data-reveal] blocks (Focus Mode) fade up as they enter the viewport;
     Today's read gets --p (0 → 1) as it scrolls away, for the blur and lift;
     --mast-h is the masthead height. Reduced motion: all shown, no blur. */
  var sx = { raf: 0, mast: 0, reduced: false };

  function initReveal() {
    var mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var setReduced = function () {
      sx.reduced = !!(mq && mq.matches);
      document.documentElement.classList.toggle('no-motion', sx.reduced);
      measureScenes();
      queueScroll();
    };
    setReduced();
    if (mq && mq.addEventListener) mq.addEventListener('change', setReduced);
    window.addEventListener('scroll', queueScroll, { passive: true });
    window.addEventListener('resize', function () { measureScenes(); queueScroll(); });
  }

  function queueScroll() {
    if (!sx.raf) sx.raf = requestAnimationFrame(updateScroll);
  }

  function measureScenes() {
    var m = $('.masthead');
    sx.mast = m ? m.offsetHeight : 0;
    document.documentElement.style.setProperty('--mast-h', sx.mast + 'px');
  }

  function updateScroll() {
    sx.raf = 0;
    var vh = window.innerHeight;
    // The pair picker is no longer docked to the bottom of the screen
    // (Rami, 2026-12-08); it only shows when scrolled to.
        // Today's read blurs and lifts away as you scroll past it.
    var hero = $('#t-hero');
    if (hero && hero.offsetParent) {
      var r = hero.getBoundingClientRect();
      var p = sx.reduced ? 0 : Math.min(1, Math.max(0, (sx.mast - r.top) / Math.max(1, r.height * 0.75)));
      hero.style.setProperty('--p', p.toFixed(4));
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-reveal]'), function (n) {
      if (sx.reduced || n.getBoundingClientRect().top < vh * 0.9) n.classList.add('in');
    });
  }

  /* ---------------- the full read (on each currency's page) ----------------
     Rami, 2026-11-09: the Story chapter view is retired; a chapter's full
     read sits on its currency page. Prose leads, under its labels (The story
     so far / What changed / What it means / What's next); figures sit in a
     Details drawer; then the scenarios and sources. */
  function chapterRead(ch) {
    var wrap = el('section', 'fd-read');
    wrap.appendChild(el('h2', 'section-label', 'The full read'));
    var body = el('div', 'narrative gl-scope');
    var fxSecs = narrativeSections(ch.fx);
    if (ch.fx && !fxSecs[0].label) {   // older editions: an unlabelled FX takeaway
      var fxc = el('div', 'fx-callout');
      fxc.appendChild(el('span', 'callout-lbl', 'What it means for FX'));
      fxc.appendChild(el('p', null, ch.fx));
      body.appendChild(fxc);
      fxSecs = [];
    }
    narrativeSections(ch.meaning).concat(fxSecs).forEach(function (sec) {
      if (!sec.text) return;
      var part = el('section', 'narr' + (/watch|next/i.test(sec.label || '') ? ' narr-watch' : ''));
      if (sec.label) part.appendChild(el('h3', 'narr-lbl', sec.label));
      part.appendChild(el('p', 'narr-p', sec.label ? sec.text.charAt(0).toUpperCase() + sec.text.slice(1) : sec.text));
      body.appendChild(part);
    });
    wrap.appendChild(body);
    if ((ch.numbers || []).length) {
      var det = drawer('Details', ch.numbers.length + (ch.numbers.length === 1 ? ' figure' : ' figures'));
      var ul = el('ul', 'numbers');
      ch.numbers.forEach(function (n) { ul.appendChild(withFigures(el('li'), n)); });
      det.appendChild(ul);
      wrap.appendChild(det);
    }
    if (ch.scenarios) wrap.appendChild(scenarioSwitch(ch.scenarios));
    // Sources sit behind a tap, like the figures: no fine print up front.
    var n = sourceList(ch.sources || ch.source, ch.source_url).length;
    if (n) {
      var src = sourceChips(ch.sources || ch.source, ch.source_url);
      var sd = drawer('Sources', n + (n === 1 ? ' source' : ' sources'));
      sd.appendChild(src);
      wrap.appendChild(sd);
    }
    return wrap;
  }

  /* Split narrative prose on its section labels. Text before the first label
     (or prose with none) comes back as one unlabelled section. */
  // "The story so far" and "What's next" are the current labels; "Thread" and
  // "What to watch" are older editions' names for the same sections.
  var NARR_RE = /(?:^|\s)(The story so far|What changed|Thread|What it means|What[\u2019']s next|What to watch)\s*:\s*/g;
  var NARR_SHOW = { 'Thread': 'The story so far', 'What to watch': 'What\u2019s next' };
  function narrativeSections(text) {
    text = String(text || '').trim();
    var out = [], m, last = 0, label = null;
    NARR_RE.lastIndex = 0;
    while ((m = NARR_RE.exec(text))) {
      var chunk = text.slice(last, m.index).trim();
      if (chunk || label) out.push({ label: label, text: chunk });
      label = NARR_SHOW[m[1]] || m[1].replace("'", '\u2019');
      last = NARR_RE.lastIndex;
    }
    out.push({ label: label, text: text.slice(last).trim() });
    return out;
  }

  /* Tap-to-reveal drawer for figures and raw numbers (prose-first rule). */
  function drawer(label, hint) {
    var d = el('details', 'drawer');
    var sm = el('summary');
    sm.appendChild(el('span', 'drawer-lbl', label));
    if (hint) sm.appendChild(el('span', 'drawer-hint', hint));
    d.appendChild(sm);
    return d;
  }

  /* Base / Bull / Bear as a segmented control: one scenario visible at a time. */
  function scenarioSwitch(sc) {
    var box = el('div', 'scenarios');
    var head = el('div', 'sc-head');
    head.appendChild(el('h2', 'section-label', 'Scenarios'));
    var seg = el('div', 'segmented');
    seg.setAttribute('role', 'tablist');
    seg.setAttribute('aria-label', 'Scenario');
    head.appendChild(seg);
    box.appendChild(head);
    var body = el('p', 'sc-body');
    body.setAttribute('aria-live', 'polite');
    box.appendChild(body);

    var keys = [['base', 'Base'], ['bull', 'Bull'], ['bear', 'Bear']].filter(function (k) {
      return sc[k[0]];
    });
    function pick(key) {
      Array.prototype.forEach.call(seg.children, function (b) {
        b.setAttribute('aria-selected', b.getAttribute('data-k') === key ? 'true' : 'false');
      });
      body.className = 'sc-body sc-' + key;
      body.textContent = sc[key];
    }
    keys.forEach(function (k) {
      var b = el('button', 'seg sc-' + k[0], k[1]);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('data-k', k[0]);
      b.addEventListener('click', function () { pick(k[0]); });
      seg.appendChild(b);
    });
    if (keys.length) pick(keys[0][0]);
    return box;
  }

  /* ---------------- macro engine ---------------- */
  var NUMWORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

  var engineData = null;
  /* Rami, 2026-11-17: the drivers are compact tiles in a side-scrolling row,
     like the currency cards: icon and name, today's read in 1–2 sentences, its top two headlines, and
     "More on …" into the driver's own page (#learn/driver-<id>), which holds
     the full read, the by-currency breakdown, sources and the lesson. */
  var DRIVER_ICO = {
    policy: 'M2.5 6.5L8 3l5.5 3.5 M4 7.5v4.5 M6.7 7.5v4.5 M9.3 7.5v4.5 M12 7.5v4.5 M2.5 13.5h11',
    growth: 'M2.5 12.5l3.5-4 3 2.5 4.5-6 M10 5h3.5v3.5',
    inflation: 'M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2z M8 11V5 M5.5 7.5L8 5l2.5 2.5',
    risk: 'M2.5 11.5a5.5 5.5 0 1 1 11 0 M8 11.5l2.6-3.6',
    tot: 'M8 2.5c2 3 4 5 4 7a4 4 0 0 1-8 0c0-2 2-4 4-7z',
    positioning: 'M8 3v10 M3 5h10 M3 5l-1.5 4h3z M13 5l-1.5 4h3z M5.5 13h5',
    fiscal: 'M3.5 2.5h7l2 2v9h-9z M5.5 7h5 M5.5 9.5h5 M5.5 12h3'
  };
  var NEWS_PILLAR = { rates: 'policy', commodities: 'tot' };   // news.json pillar ids → engine ids
  function driverIcon(id) {
    var svg = navIcon(DRIVER_ICO[id] || DRIVER_ICO.risk);
    svg.setAttribute('class', 'drv-ico');
    return svg;
  }
  function driverHref(id) { return '#learn/driver-' + encodeURIComponent(id); }
  function driverNews(id, n) {
    var items = ((news.data && news.data.items) || []).filter(function (it) {
      return it && it.headline && (it.ts || it.date) && (NEWS_PILLAR[it.pillar] || it.pillar) === id;
    });
    items.sort(function (a, b) { return (newsTime(b) - newsTime(a)) || (newsImpact(b) - newsImpact(a)); });
    return items.slice(0, n);
  }
  var MAP_NAMES = { policy: 'Policy', growth: 'Growth', inflation: 'Inflation', risk: 'Risk', tot: 'Terms of trade',
    positioning: 'Positioning', fiscal: 'Fiscal', gap: 'Rate gap', flows: 'Money flows', price: 'Price' };

  /* ---- The map (built 2026-12-21; off the hub since the course, kept for
     Unit 8): Growth + Inflation → Policy → Rate gap → Money flows → Price,
     with Risk, Terms of trade, Positioning and Fiscal feeding in from the
     sides. Arrow thickness is the driver's weight in the score (Risk counts
     for nothing, so it is dotted). Tap a driver to open it in place. Stacks
     top to bottom under 760px. Not called anywhere yet. ---- */
  var lmap = { open: '', width: 0, bound: false };
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) {
    var n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  function mapWeight(id) {
    var w = fx.data && (fx.data.weights || {})[DRIVER_SCORE_KEY[id] || id];
    return w == null ? null : +w || 0;
  }
  function mapIsDriver(id) { return !!DRIVER_ICO[id]; }
  function mapNode(svg, id, x, y, w, h) {
    var drv = mapIsDriver(id);
    var g = svgEl('g', { 'class': 'lm-node ' + (drv ? 'lm-drv' : 'lm-step') + (lmap.open === id ? ' open' : ''), 'data-id': id });
    if (drv) {
      g.setAttribute('role', 'button');
      g.setAttribute('tabindex', '0');
      g.setAttribute('aria-expanded', lmap.open === id ? 'true' : 'false');
      g.setAttribute('aria-controls', 'lm-panel');
    }
    g.appendChild(svgEl('rect', { x: x, y: y, width: w, height: h, rx: 10 }));
    var name = svgEl('text', { x: x + w / 2, y: y + h / 2 + 5, 'class': 'lm-name', 'text-anchor': 'middle' });
    name.textContent = MAP_NAMES[id];
    g.appendChild(name);
    svg.appendChild(g);
  }
  // An arrow from (x1,y1) to (x2,y2), leaving and arriving along the given
  // directions ('h' or 'v'); `id` names the driver whose weight sets its width.
  function mapEdge(svg, x1, y1, x2, y2, dir1, dir2, id) {
    var w = id ? mapWeight(id) : null, dotted = id && w === 0;
    var sw = !id ? 2 : dotted ? 1.6 : 1.5 + (w || 0) / 30 * 4.5;
    var head = 7 + Math.min(sw, 4);
    // arrive along the end direction; stop short so the head ends on the node
    var ux = dir2 === 'h' ? (x2 >= x1 ? 1 : -1) : 0, uy = dir2 === 'v' ? (y2 >= y1 ? 1 : -1) : 0;
    var ex = x2 - ux * head, ey = y2 - uy * head;
    var c1 = dir1 === 'h' ? [(x1 + ex) / 2, y1] : [x1, (y1 + ey) / 2];
    var c2 = dir2 === 'h' ? [(x1 + ex) / 2, ey] : [ex, (y1 + ey) / 2];
    var on = id && lmap.open === id ? ' open' : '';
    var kind = (id ? ' drv' : ' step') + (dotted ? ' dotted' : '') + on;
    svg.appendChild(svgEl('path', { d: 'M' + x1 + ',' + y1 + ' C' + c1.join(',') + ' ' + c2.join(',') + ' ' + ex + ',' + ey,
      'class': 'lm-edge' + kind, 'stroke-width': sw.toFixed(2) }));
    var hw = head * 0.55;
    var pts = ux ? [[x2, y2], [ex, ey - hw], [ex, ey + hw]] : [[x2, y2], [ex - hw, ey], [ex + hw, ey]];
    svg.appendChild(svgEl('polygon', { 'class': 'lm-head' + kind,
      points: pts.map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ') }));
  }
  function mapSvg(w, h, label) {
    var svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, 'class': 'lm-svg' });
    if (label) { svg.setAttribute('role', 'group'); svg.setAttribute('aria-label', label); }
    return svg;
  }
  function mapPanel(id) {
    var row = ((engineData || {}).rows || []).filter(function (r) { return r.id === id; })[0] || {};
    var lesson = learn.byId['driver-' + id];
    var p = el('div', 'lm-panel');
    p.id = 'lm-panel';
    var hd = el('div', 'lm-panel-head');
    var ic = el('span', 'drv-badge');
    ic.appendChild(driverIcon(id));
    hd.appendChild(ic);
    hd.appendChild(el('h3', 'lm-panel-t', row.title || MAP_NAMES[id]));
    p.appendChild(hd);
    if (lesson && lesson.lead) p.appendChild(el('p', 'lm-how', firstSentences(lesson.lead, 1, 40)));
    if (row.read) {
      var t = el('p', 'lm-today');
      t.appendChild(el('b', null, 'Today. '));
      t.appendChild(document.createTextNode(firstSentences(row.read, 2, 45)));
      p.appendChild(t);
    }
    if (lesson) {
      var a = el('a', 'more', 'More on ' + MAP_NAMES[id] + ' \u2192');
      a.href = driverHref(id);
      p.appendChild(a);
    }
    return p;
  }
  function drawMapWide(box, W) {
    var H = 296, nw = Math.min(160, Math.floor((W - 4 * 40) / 5)), nh = 60, fh = 56;
    var gap = (W - 5 * nw) / 4;
    function cx(i) { return i * (nw + gap); }
    var my = H / 2 - nh / 2;
    var svg = mapSvg(W, H, 'How the drivers connect');
    var top = 4, bot = H - fh - 4;
    // edges first, so nodes sit on top
    mapEdge(svg, cx(0) + nw, top + fh / 2 + 18, cx(1), my + nh / 2 - 8, 'h', 'h', 'growth');
    mapEdge(svg, cx(0) + nw, bot + fh / 2 - 18, cx(1), my + nh / 2 + 8, 'h', 'h', 'inflation');
    mapEdge(svg, cx(1) + nw, my + nh / 2, cx(2), my + nh / 2, 'h', 'h', 'policy');
    mapEdge(svg, cx(2) + nw, my + nh / 2, cx(3), my + nh / 2, 'h', 'h', null);
    mapEdge(svg, cx(3) + nw, my + nh / 2, cx(4), my + nh / 2, 'h', 'h', null);
    mapEdge(svg, cx(2) + nw / 2, top + fh, cx(2) + nw / 2, my, 'v', 'v', 'fiscal');
    mapEdge(svg, cx(3) + nw / 2, top + fh, cx(3) + nw / 2, my, 'v', 'v', 'risk');
    mapEdge(svg, cx(3) + nw / 2, bot, cx(3) + nw / 2, my + nh, 'v', 'v', 'tot');
    mapEdge(svg, cx(4) + nw / 2, bot, cx(4) + nw / 2, my + nh, 'v', 'v', 'positioning');
    mapNode(svg, 'growth', cx(0), top + 18, nw, fh);
    mapNode(svg, 'inflation', cx(0), bot - 18, nw, fh);
    mapNode(svg, 'policy', cx(1), my, nw, nh);
    mapNode(svg, 'gap', cx(2), my, nw, nh);
    mapNode(svg, 'flows', cx(3), my, nw, nh);
    mapNode(svg, 'price', cx(4), my, nw, nh);
    mapNode(svg, 'fiscal', cx(2), top, nw, fh);
    mapNode(svg, 'risk', cx(3), top, nw, fh);
    mapNode(svg, 'tot', cx(3), bot, nw, fh);
    mapNode(svg, 'positioning', cx(4), bot, nw, fh);
    box.appendChild(svg);
    if (lmap.open) box.appendChild(mapPanel(lmap.open));
  }
  // Phones: the main line runs down the left, the side drivers join from the
  // right. Each step is its own row so an opened driver unfolds right under it.
  function drawMapNarrow(box, W) {
    var mw = Math.round(W * 0.47), fw = W - mw - 44, nh = 56, fh = 50, link = 34;
    var mx = 0, fx0 = W - fw;
    var rows = [
      { main: null, pair: ['growth', 'inflation'] },
      { main: 'policy', from: 'policy' },
      { main: 'gap', feed: ['fiscal'], from: null },
      { main: 'flows', feed: ['risk', 'tot'], from: null },
      { main: 'price', feed: ['positioning'] }
    ];
    rows.forEach(function (r, i) {
      var svg, h;
      if (r.pair) {   // Growth and Inflation side by side, both into Policy
        var pw = Math.floor((W - 12) / 2);
        h = fh + link + 14;
        svg = mapSvg(W, h);
        mapEdge(svg, pw / 2, fh, mw / 2 - 12, h, 'v', 'v', 'growth');
        mapEdge(svg, W - pw / 2, fh, mw / 2 + 12, h, 'v', 'v', 'inflation');
        mapNode(svg, 'growth', 0, 0, pw, fh);
        mapNode(svg, 'inflation', W - pw, 0, pw, fh);
        box.appendChild(svg);
        r.pair.forEach(function (id) { if (lmap.open === id) box.appendChild(mapPanel(id)); });
        return;
      }
      var feed = r.feed || [];
      h = Math.max(nh, feed.length * fh + (feed.length - 1) * 8);
      svg = mapSvg(W, h);
      var my = 0;   // a step fed by two drivers grows to meet both
      feed.forEach(function (id, j) {
        var fy = j * (fh + 8);
        var ty = feed.length > 1 ? fy + fh / 2 : h / 2;
        mapEdge(svg, fx0, fy + fh / 2, mx + mw, ty, 'h', 'h', id);
        mapNode(svg, id, fx0, fy, fw, fh);
      });
      mapNode(svg, r.main, mx, my, mw, h);
      box.appendChild(svg);
      if (lmap.open === r.main || feed.indexOf(lmap.open) >= 0) box.appendChild(mapPanel(lmap.open));
      if (i < rows.length - 1) {
        var lk = mapSvg(W, link);
        lk.setAttribute('class', 'lm-svg lm-link');
        mapEdge(lk, mw / 2, 0, mw / 2, link, 'v', 'v', r.from || null);
        box.appendChild(lk);
      }
    });
  }
  function renderLearnMap() {
    var box = $('#engine-rows');
    if (!box) return;
    var W = Math.floor(box.clientWidth);
    if (!W) return;   // hidden: drawn when Learn opens
    lmap.width = W;
    box.textContent = '';
    if (W >= 700 && window.innerWidth >= 760) drawMapWide(box, W);
    else drawMapNarrow(box, W);
    if (!lmap.bound) {
      lmap.bound = true;
      var toggle = function (g) {
        var id = g.getAttribute('data-id');
        lmap.open = lmap.open === id ? '' : id;
        renderLearnMap();
        var again = box.querySelector('.lm-node[data-id="' + id + '"]');
        if (again) again.focus({ preventScroll: true });
      };
      box.addEventListener('click', function (e) {
        var g = e.target.closest && e.target.closest('.lm-drv');
        if (g) toggle(g);
      });
      box.addEventListener('keydown', function (e) {
        var g = e.target.closest && e.target.closest('.lm-drv');
        if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(g); }
        if (e.key === 'Escape' && lmap.open) {
          var id = lmap.open;
          lmap.open = '';
          renderLearnMap();
          var n = box.querySelector('.lm-node[data-id="' + id + '"]');
          if (n) n.focus({ preventScroll: true });
        }
      });
      var t = null;
      window.addEventListener('resize', function () {
        clearTimeout(t);
        t = setTimeout(function () { if (box.clientWidth && Math.floor(box.clientWidth) !== lmap.width) renderLearnMap(); }, 120);
      });
    }
  }
  function renderEngine(d) {
    d = d || engineData;
    if (!d) return;
    engineData = d;
    if (/^#learn\/driver-/.test(location.hash)) renderLearn();   // its page picks up late data
  }

  /* One pillar across the board: which currencies it supports or weighs on
     this edition, each with its plain one-line note (plainNote guards
     against raw shorthand), strongest first; the rest in one line. */
  function pillarByCurrency(id) {
    if (!fx.data) return null;
    var pos = [], neg = [], zero = [];
    fxRanked().forEach(function (c) {
      var d = (c.drivers || {})[id], v = d ? +d.score || 0 : 0;
      (v > 0 ? pos : v < 0 ? neg : zero).push({ c: c, d: d, v: v });
    });
    var wrap = el('div', 'pbc');
    var ul = el('ul', 'pbc-list');
    pos.concat(neg).forEach(function (x) {
      var li = el('li', x.v > 0 ? 'pos' : 'neg');
      var a = el('a', 'pbc-ccy');
      a.href = '#fx/' + x.c.ccy;
      a.appendChild(flagEl(x.c.ccy));
      a.appendChild(el('b', 'mono', x.c.ccy));
      var tag = el('span', 'pt-tag ' + (x.v > 0 ? 'bull' : 'bear'));
      tag.appendChild(trendIcon(x.v > 0 ? 'bull' : 'bear'));
      tag.appendChild(document.createTextNode(x.v > 0 ? 'Supports' : 'Weighs'));
      a.appendChild(tag);
      li.appendChild(a);
      li.appendChild(el('p', 'pbc-note', driverNote(x.d) ? driverNote(x.d)
        : (x.v > 0 ? 'Working in the ' + inName(x.c.name) + '’s favour this edition.' : 'Working against the ' + inName(x.c.name) + ' this edition.')));
      ul.appendChild(li);
    });
    if (ul.children.length) wrap.appendChild(ul);
    if (zero.length) wrap.appendChild(el('p', 'meta pbc-zero', (pos.length || neg.length ? 'Not moving: ' : 'Not moving any currency today: ') +
      zero.map(function (x) { return x.c.ccy; }).join(', ') + '.'));
    return { node: wrap, hint: pos.length + ' supported · ' + neg.length + ' weighed on' };
  }

  /* ---------------- central banks ----------------
     data/banks.json. Rami, 2026-11-09: no page of its own any more — each
     bank sits on its currency's page (bankSection), and the Calendar opens
     with the upcoming decisions across every bank (renderBanks). */
  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  function ymd(str) {               // "2026-10-27" -> local Date at midnight
    var p = (str || '').split('-');
    return p.length === 3 ? new Date(+p[0], +p[1] - 1, +p[2]) : null;
  }

  function fmtMeeting(m) {
    var a = ymd(m.start), b = ymd(m.end);
    if (!a) return '';
    var out = MONTHS[a.getMonth()] + ' ' + a.getDate();
    if (b && +b !== +a) out += '–' + (b.getMonth() === a.getMonth() ? '' : MONTHS[b.getMonth()] + ' ') + b.getDate();
    return out;
  }

  /* Days from today to the meeting; null if it has passed. */
  function daysUntil(m) {
    var a = ymd(m.start), b = ymd(m.end) || a;
    if (!a) return null;
    var t = new Date(); t = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    if (b < t) return null;
    return Math.max(0, Math.round((a - t) / 864e5));
  }

  function inDays(n) {
    return n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days';
  }



  /* Rami, 2026-10-19: the trend line next to the bias shows which way it tends to push
     the currency. Hawkish (rates up) lifts it, dovish (rates down) weighs on it,
     neutral goes sideways. Same line and colours as the News tab. */
  var BIAS = {
    hawkish: ['Hawkish', 'bull', 'tends to support'],
    dovish: ['Dovish', 'bear', 'tends to weigh on'],
    neutral: ['Neutral', 'mixed', 'is not pushing']
  };

  function renderBanks(d) {
    var box = $('#cal-banks');
    if (!box) return;
    box.textContent = '';
    var banks = (d.banks || []).map(function (b) {
      var nm = b.next_meeting && b.next_meeting.start ? b.next_meeting : null;
      return { b: b, nm: nm, days: nm ? daysUntil(nm) : null };
    }).filter(function (o) { return o.days != null; })
      .sort(function (x, y) { return x.days - y.days; });
    banks.forEach(function (o) {
      var b = o.b, li = el('li');
      var a = el('a', 'cb-tile card');
      a.href = '#fx/' + b.ccy;
      /* Badge on its own line up top; flag + bank name on the line below, so the
         name keeps the full card width and never wraps mid-word (Rami, 2026-11-09). */
      if (b.bias && BIAS[b.bias]) {
        var BX = BIAS[b.bias], bp = el('span', 'mt-bias ' + BX[1]);
        bp.appendChild(trendIcon(BX[1]));
        bp.appendChild(document.createTextNode(BX[0]));
        var bw = el('span', 'cb-badge');
        bw.appendChild(bp);
        a.appendChild(bw);
      }
      var top = el('span', 'cb-top');
      top.appendChild(flagEl(b.ccy));
      top.appendChild(el('b', null, b.short));
      a.appendChild(top);
      a.appendChild(el('span', 'cb-when', fmtMeeting(o.nm)));
      a.appendChild(el('span', 'cb-in meta', inDays(o.days)));
      li.appendChild(a);
      box.appendChild(li);
    });
    $('#cal-banks-row').hidden = !banks.length;
    initStrips();
    updateStripNav();
  }

  /* A currency's central bank, on its page (Rami, 2026-11-09): rate, stance,
     last move, next decision with a countdown, what markets expect, the
     plain summary; why and what to watch, and the sources, behind a tap.
     Herc's number-heavy text never shows here (plainText). */
  function plainText(t, max) {
    t = String(t || '');
    return !!t && t.length <= (max || 400) && (t.match(/\d/g) || []).length <= 14 && !/[;~→|]|\(\w+:|\+\d/.test(t) &&
      // trader shorthand never reads as plain words (Rami, 2026-11-09)
      !/\b(bid|offered|\d+Y|bps?|[ymq]\/[ymq]|FOMC|NFP|OIS|TFF|DXY|hawks?|doves?)\b/.test(t);
  }
  function bankSection(c) {
    var b = cal.banks[c.bank];
    if (!b) return null;
    var sec = el('section', 'hub-sec hub-bank card gl-scope');
    var hd = el('div', 'hb-head');
    var nmb = el('div');
    nmb.appendChild(el('p', 'section-label hb-lbl', 'Central bank'));
    nmb.appendChild(el('h2', 'hb-name', b.name));
    hd.appendChild(nmb);
    if (b.bias && BIAS[b.bias]) {
      var BX = BIAS[b.bias], bp = el('span', 'bias-pill hb-bias ' + BX[1]);
      bp.appendChild(el('span', null, BX[0]));
      bp.appendChild(trendIcon(BX[1]));
      bp.title = BX[0] + ': ' + BX[2] + ' the ' + inName(c.name);
      hd.appendChild(bp);
    }
    sec.appendChild(hd);

    var facts = el('div', 'hb-facts');
    function fact(lbl, val, sub, cls) {
      var f = el('div', 'hb-fact' + (cls ? ' ' + cls : ''));
      f.appendChild(el('span', 'mt-lbl', lbl));
      if (typeof val === 'string') f.appendChild(el('span', 'mt-val', val)); else f.appendChild(val);
      if (sub) f.appendChild(el('span', 'mt-sub', sub));
      facts.appendChild(f);
    }
    if (b.rate) fact('Interest rate', b.rate, b.rate_label || '');
    var mv = b.last_move;
    if (mv && mv.bp != null) {
      var d0 = ymd(mv.date);
      fact('Last move', mv.bp > 0 ? 'Raised ' + (mv.bp / 100).toFixed(2) + ' pt' : mv.bp < 0 ? 'Cut ' + (Math.abs(mv.bp) / 100).toFixed(2) + ' pt' : 'Held',
        d0 ? MONTHS[d0.getMonth()] + ' ' + d0.getDate() + ', ' + d0.getFullYear() : '');
    }
    var nm = b.next_meeting && b.next_meeting.start ? b.next_meeting : null;
    if (nm) {
      var dn = daysUntil(nm);
      var cd = el('span', 'mt-val mono', dn == null ? '—' : dn === 0 ? 'Today' : dn + (dn === 1 ? ' day' : ' days'));
      fact('Next decision', cd, fmtMeeting(nm));
    }
    if (b.priced && plainText(b.priced, 120)) {
      var pr = b.priced.replace(/^[A-Z][a-z]+:\s*/, '');
      fact('Markets expect', pr.charAt(0).toUpperCase() + pr.slice(1), nm ? 'At the ' + fmtMeeting(nm) + ' meeting' : '', 'wide');
    }
    sec.appendChild(facts);

    if (plainText(b.summary)) sec.appendChild(el('p', 'hb-summary', firstSentences(b.summary, 3, 70)));
    var notes = [['What’s driving it', b.why], ['What to watch', b.watch]].filter(function (r) { return r[1] && plainText(r[1], 500); });
    notes.forEach(function (r) {
      var det = drawer(r[0]);
      det.appendChild(el('p', 'hb-note', r[1]));
      sec.appendChild(det);
    });
    var srcN = (b.sources || []).length;
    if (srcN) {
      var sd = drawer('Sources', srcN + (srcN === 1 ? ' source' : ' sources'));
      sd.appendChild(sourceChips(b.sources));
      sec.appendChild(sd);
    }
    return sec;
  }

  /* ---------------- positioning (COT) ----------------
     data/cot.json (Claude's weekly job; numbers from assets/cot.js) → how
     hedge funds are leaning on each market compared with their own usual
     since 2015. One dot per row (hedge funds), coloured by lean; real money
     only surfaces when it disagrees. Rami, 2026-10-19: no legend, no
     how-to — the row says it in words.
     Safety net: no file, or a report behind → build live from the CFTC in
     the reader's browser with the same code. */
  var cot = { data: null, live: false, focus: '', loading: false };
  /* What a group is betting, in words, from its net position (flip, net as a
     share of open interest). For = betting the market rises. */
  function cotStance(g) {
    var f = g.flip, a = Math.abs(f);
    if (a < 2) return { text: 'Evenly split', tone: 'flat', sign: 0 };
    return { text: (a < 8 ? 'Leaning' : a < 20 ? 'Betting' : 'Strongly') + (f > 0 ? ' for' : ' against'), tone: f > 0 ? 'bull' : 'bear', sign: f > 0 ? 1 : -1 };
  }
  function cotPos(g) { return Math.min(97, Math.max(3, 50 + g.flip)); }
  /* Near an extreme for the hedge funds' net position since 2015? */
  function cotExtreme(m) {
    if (m.hf.pct <= 10) return m.hf.pct < 2 ? 'Lowest since 2015' : 'Near its low since 2015';
    if (m.hf.pct >= 90) return m.hf.pct > 98 ? 'Highest since 2015' : 'Near its high since 2015';
    return '';
  }

  function initCot() {
    fetchJSON('data/cot.json').then(function (d) {
      cot.data = d;
      renderCot();
      if (window.BlueStreetCOT && BlueStreetCOT.isStale(d.report_date)) cotLive();
    }).catch(function () { cotLive(); });
  }

  function cotLive() {
    if (cot.loading || !window.BlueStreetCOT || !window.fetch) { renderCot(); return; }
    cot.loading = true;
    renderCot();
    BlueStreetCOT.build().then(function (d) {
      if (!cot.data || d.report_date > cot.data.report_date) { cot.data = d; cot.live = true; }
    }).catch(function () { /* keep the snapshot */ }).then(function () {
      cot.loading = false;
      renderCot();
      renderFx();
    });
  }

  function cotMarket(id) {
    var ms = (cot.data && cot.data.markets) || [];
    for (var i = 0; i < ms.length; i++) if (ms[i].id === id) return ms[i];
    return null;
  }

  function fmtSigned(x) {
    if (x == null) return '—';
    return (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toLocaleString('en-US');
  }
  function fmtCount(x) { return x == null ? '—' : (x < 0 ? '−' : '') + Math.abs(x).toLocaleString('en-US'); }
  function ordinalN(p) {
    if (p < 0.5) return '<1st';
    if (p > 99.5) return '>99th';
    var r = Math.round(p), s = ['th', 'st', 'nd', 'rd'], v = r % 100;
    return r + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  function fmtDay(ymd, opts) {
    try {
      return new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US',
        Object.assign({ timeZone: 'UTC', month: 'short', day: 'numeric' }, opts || {}));
    } catch (e) { return ymd; }
  }
  /* Next CFTC release after this report: the Friday 3 days after the next
     Tuesday, 3:30 PM New York — shown in the reader's zone. */
  function cotNextRelease(reportDate) {
    var t = new Date(reportDate + 'T00:00:00Z');
    var fri = new Date(t.getTime() + 10 * 864e5);
    var ymd = fri.toISOString().slice(0, 10);
    // 3:30 PM New York = 19:30 UTC (EDT) or 20:30 UTC (EST)
    var probe = new Date(ymd + 'T19:30:00Z');
    var nyH = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(probe);
    var at = nyH === 15 ? probe : new Date(ymd + 'T20:30:00Z');
    return at;
  }

  function stretch(m) { return Math.abs(m.hf.pct - 50); }

  /* Net position on one track: against ← even → for. Hedge funds = filled dot,
     real money = ring; both coloured by which way they lean. */
  function cotGauge(m) {
    var hs = cotStance(m.hf), rs = m.rm ? cotStance(m.rm) : null;
    var g = el('div', 'cg');
    g.setAttribute('role', 'img');
    g.setAttribute('aria-label', 'Hedge funds ' + hs.text.toLowerCase() + ' ' + m.name + (rs ? ', real money ' + rs.text.toLowerCase() : ''));
    var tr = el('div', 'cg-track');
    tr.appendChild(el('i', 'cg-mid'));
    if (m.rm) {
      var r = el('b', 'cg-rm tone-' + rs.tone);
      r.style.left = cotPos(m.rm) + '%';
      tr.appendChild(r);
    }
    var h = el('b', 'cg-hf tone-' + hs.tone);
    h.style.left = cotPos(m.hf) + '%';
    tr.appendChild(h);
    g.appendChild(tr);
    return g;
  }

  /* Weekly net bars (hedge funds), zero line, first/last dates. */
  function cotBars(hist, key, label) {
    var pts = hist.filter(function (h) { return h[key] != null; });
    var wrap = el('figure', 'cb');
    wrap.appendChild(el('figcaption', 'cb-cap', label));
    if (pts.length < 2) return wrap;
    var NS = 'http://www.w3.org/2000/svg', W = 260, H = 70, pad = 2;
    var max = Math.max.apply(null, pts.map(function (p) { return Math.abs(p[key]); })) || 1;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'cb-svg');
    svg.setAttribute('aria-hidden', 'true');
    var bw = (W - pad * 2) / pts.length, mid = H / 2;
    pts.forEach(function (p, i) {
      var v = p[key], hgt = Math.max(1, Math.abs(v) / max * (mid - 3));
      var r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', (pad + i * bw + bw * 0.15).toFixed(2));
      r.setAttribute('width', (bw * 0.7).toFixed(2));
      r.setAttribute('y', (v >= 0 ? mid - hgt : mid).toFixed(2));
      r.setAttribute('height', hgt.toFixed(2));
      r.setAttribute('class', (v >= 0 ? 'cb-pos' : 'cb-neg') + (i === pts.length - 1 ? ' cb-last' : ''));
      var t = document.createElementNS(NS, 'title');
      t.textContent = fmtDay(p.d) + ': ' + fmtSigned(v);
      r.appendChild(t);
      svg.appendChild(r);
    });
    var z = document.createElementNS(NS, 'line');
    z.setAttribute('x1', 0); z.setAttribute('x2', W);
    z.setAttribute('y1', mid); z.setAttribute('y2', mid);
    z.setAttribute('class', 'cb-zero');
    svg.appendChild(z);
    wrap.appendChild(svg);
    var ax = el('div', 'cb-axis meta');
    ax.appendChild(el('span', null, fmtDay(pts[0].d)));
    ax.appendChild(el('span', null, fmtDay(pts[pts.length - 1].d)));
    wrap.appendChild(ax);
    return wrap;
  }

  function cotFigures(g, label) {
    var box = el('div', 'cf');
    box.appendChild(el('p', 'cf-lbl', label));
    var dl = el('dl', 'cf-grid');
    [
      ['Net position', fmtSigned(g.net) + ' contracts · ' + (g.flip > 0 ? '+' : '') + g.flip.toFixed(1) + '% of open interest'],
      ['Longs · shorts', fmtCount(g.long) + ' · ' + fmtCount(g.short)],
      ['Rank since 2015 (low → high)', ordinalN(g.pct) + ' percentile'],
      ['Change over 1 week · 4 weeks', fmtSigned(g.chg1) + ' · ' + fmtSigned(g.chg4)]
    ].forEach(function (r) {
      dl.appendChild(el('dt', null, r[0]));
      dl.appendChild(el('dd', 'mono', r[1]));
    });
    box.appendChild(dl);
    return box;
  }

  function cotRow(m) {
    var d = el('details', 'cot-row gl-scope');
    d.id = 'cot-' + m.id;
    if (cot.focus === m.id) d.open = true;
    var s = el('summary', 'cot-sum');
    s.appendChild(el('span', 'cot-id mono', m.id));
    s.appendChild(el('span', 'cot-name', m.name));
    s.appendChild(cotGauge(m));
    var hs = cotStance(m.hf), rs = m.rm ? cotStance(m.rm) : null;
    var zl = el('span', 'cot-zone');
    [['hf', 'Hedge funds', hs], m.rm ? ['rm', 'Real money', rs] : null].forEach(function (r) {
      if (!r) return;
      var ln = el('span', 'cs-line');
      ln.appendChild(el('i', 'cs-mk ' + r[0] + ' tone-' + r[2].tone));
      ln.appendChild(el('span', 'cs-who', r[1]));
      ln.appendChild(el('b', 'tone-' + r[2].tone, r[2].text));
      zl.appendChild(ln);
    });
    s.appendChild(zl);
    var flags = el('span', 'cot-flags');
    var xt = cotExtreme(m);
    if (xt) flags.appendChild(el('span', 'cot-flag ext', xt));
    if (m.split) flags.appendChild(el('span', 'cot-flag split', 'Real money disagrees'));
    s.appendChild(flags);
    d.appendChild(s);

    var body = el('div', 'cot-body');
    body.appendChild(el('p', 'cot-prose', m.summary));
    body.appendChild(el('p', 'meta cot-means', 'Betting for means betting on ' + m.long_means + '.'));
    var charts = el('div', 'cot-charts');
    charts.appendChild(cotBars(m.history, 'hf', 'Hedge funds · weekly net bet, 26 weeks (up = for)'));
    if (m.rm) charts.appendChild(cotBars(m.history, 'rm', 'Real money · weekly net bet, 26 weeks (up = for)'));
    body.appendChild(charts);
    var det = drawer('Details', 'the numbers');
    var figs = el('div', 'cot-figs');
    figs.appendChild(cotFigures(m.hf, m.hf_label || 'Hedge funds'));
    if (m.rm) figs.appendChild(cotFigures(m.rm, m.rm_label || 'Real money'));
    det.appendChild(figs);
    det.appendChild(el('p', 'meta', m.contract + ' · ' + (m.report === 'TFF' ? 'Traders in Financial Futures' : 'Disaggregated') +
      ' report, futures only · open interest ' + fmtCount(m.oi) + ' · positions as of ' + fmtDay(m.as_of, { year: 'numeric' })));
    det.appendChild(sourceChips(cot.data.sources || []));
    body.appendChild(det);
    if (m.kind === 'fx' && m.id !== 'USD') {
      var a = el('a', 'more', m.name + ' page →');
      a.href = '#fx/' + m.id;
      body.appendChild(a);
    } else if (m.id === 'USD') {
      var u = el('a', 'more', 'US dollar page →');
      u.href = '#fx/USD';
      body.appendChild(u);
    }
    d.appendChild(body);
    return d;
  }

  /* The takeaway, in plain words: any extreme, the biggest bets, where the two
     camps disagree, and the biggest move of the month. */
  function cotTakeaway(ms) {
    var lines = [];
    var ext = ms.filter(function (m) { return m.hf.pct <= 10 || m.hf.pct >= 90; })
      .sort(function (a, b) { return stretch(b) - stretch(a); });
    if (ext.length) {
      lines.push(ext.slice(0, 2).map(function (m) {
        return 'Hedge funds are betting ' + (m.hf.pct <= 10 ? 'less' : 'more') + ' on ' + m.ref + ' rising than at almost any time since 2015.';
      }).join(' ') + ' When positioning is this lopsided, a sharp move the other way is more likely.');
    } else {
      lines.push('Nothing is at an extreme this week. No bet is close to its high or low since 2015.');
    }
    var fxs = ms.filter(function (m) { return m.kind === 'fx'; }).sort(function (a, b) { return b.hf.flip - a.hf.flip; });
    if (fxs.length > 1) {
      var up = fxs[0], dn = fxs[fxs.length - 1], bits = [];
      if (up.hf.flip >= 2) bits.push('their biggest bet is on ' + up.ref);
      if (dn.hf.flip <= -2) bits.push('their biggest bet against is ' + dn.ref);
      if (bits.length) lines.push('Among currencies, ' + bits.join(' and ') + '.');
    }
    var splits = ms.filter(function (m) { return m.split; });
    if (splits.length) {
      var nm = splits.map(function (m) { return m.ref; });
      lines.push('Real money disagrees with the hedge funds on ' + (nm.length > 1 ? nm.slice(0, -1).join(', ') + ' and ' + nm[nm.length - 1] : nm[0]) + '.');
    }
    var mover = ms.slice().filter(function (m) { return m.hf.chg4 != null && m.oi; })
      .sort(function (a, b) { return Math.abs(b.hf.chg4) / b.oi - Math.abs(a.hf.chg4) / a.oi; })[0];
    if (mover) {
      var sh = Math.abs(mover.hf.chg4) / mover.oi * 100, long = mover.hf.net >= 0;
      lines.push('Biggest shift over the past month: hedge funds ' + (sh >= 10 ? 'sharply ' : '') +
        ((long ? mover.hf.chg4 > 0 : mover.hf.chg4 < 0) ? 'added to' : 'cut') + ' their bet ' + (long ? 'on ' : 'against ') + mover.ref + '.');
    }
    return lines;
  }

  /* Learn hub's positioning row (2026-11-17): this week's takeaway, with the
     full board one tap away on its own page. */
  function renderLearnCot() {
    if (location.hash === '#learn/driver-positioning') renderLearn();   // its hub shows this week's lines
    var sec = $('#learn-cot');
    if (!sec) return;
    sec.textContent = '';
    var ms = (cot.data && cot.data.markets) || [];
    var lines = ms.length ? cotTakeaway(ms) : [];
    sec.hidden = !lines.length;
    if (!lines.length) return;
    var hd = el('div', 't-row-head');
    hd.appendChild(el('h2', 'section-label', 'Positioning'));
    var a = el('a', 'more', 'Full board →');
    a.href = '#positioning';
    hd.appendChild(a);
    sec.appendChild(hd);
    var card = el('div', 'card cot-take');
    card.appendChild(el('p', 'kicker', 'This week'));
    var ul = el('ul', 'cot-lines');
    lines.forEach(function (l) { ul.appendChild(el('li', null, l)); });
    card.appendChild(ul);
    sec.appendChild(card);
  }

  function renderCot() {
    renderLearnCot();
    var box = $('#cot-body');
    if (!box) return;
    box.textContent = '';
    var d = cot.data;
    if (!d || !(d.markets || []).length) {
      setText('#cot-meta', cot.loading ? 'Loading the latest report from the CFTC…' : 'Positioning data unavailable.');
      return;
    }
    var nxt = cotNextRelease(d.report_date);
    var meta = 'Positions as of ' + fmtDay(d.report_date, { weekday: 'short', year: 'numeric' }) +
      ' · next report ' + nxt.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) +
      (cot.live ? ' · computed live from the CFTC' : '');
    if (cot.loading) meta += ' · checking for a newer report…';
    setText('#cot-meta', meta);

    var ms = d.markets;
    var top = el('section', 'card cot-take');
    top.appendChild(el('p', 'kicker', 'This week'));
    var ul = el('ul', 'cot-lines');
    cotTakeaway(ms).forEach(function (l) { ul.appendChild(el('li', null, l)); });
    top.appendChild(ul);
    box.appendChild(top);

    [['fx', 'Currencies', 'What the big traders are betting on each one'],
     ['commodity', 'Commodities', 'The same bet, for the markets that feed the terms-of-trade pillar']].forEach(function (grp) {
      var list = ms.filter(function (m) { return m.kind === grp[0]; })
        .sort(function (a, b) { return Math.abs(b.hf.flip) - Math.abs(a.hf.flip); });
      if (!list.length) return;
      var sec = el('section', 'card cot-group');
      var hd = el('div', 'cot-group-head');
      hd.appendChild(el('h2', 'section-label', grp[1]));
      hd.appendChild(el('span', 'meta', grp[2]));
      sec.appendChild(hd);
      var ax = el('div', 'cot-axis meta');
      ax.appendChild(el('span', 'ca-l', 'Betting against'));
      ax.appendChild(el('span', 'ca-m', 'Even'));
      ax.appendChild(el('span', 'ca-r', 'Betting for'));
      sec.appendChild(ax);
      list.forEach(function (m) { sec.appendChild(cotRow(m)); });
      box.appendChild(sec);
    });

    var about = el('section', 'card cot-how');
    var ab = drawer('About this data', 'where it comes from');
    [
      'Every Friday the CFTC publishes what big traders hold in US futures, as of the Tuesday before. Hedge funds are the fast, trend-following money; real money means slower asset managers.',
      'The dot shows each group’s net position: right of the middle means more of its money is betting the market rises, left means falling. Positioning is context, not a signal, and it runs about three days behind.'
    ].forEach(function (t) { ab.appendChild(el('p', null, t)); });
    ab.appendChild(sourceChips(d.sources || []));
    about.appendChild(ab);
    box.appendChild(about);

    if (cot.focus) {
      var row = $('#cot-' + cot.focus);
      if (row && row.scrollIntoView) setTimeout(function () { row.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
    }
  }

  /* Currency page: one line on positioning, linking to the tab. */


  /* ---------------- calendar ----------------
     data/calendar.json → filterable, time-zone-aware event list.
     Each event: ts (UTC ISO) or date + time_tbd; ccy; impact; title;
     actual/forecast/previous; better ("higher"/"lower" = good for the
     currency); why / if_beat / if_miss; chapter (story link); bank (joins
     banks.json); sources. Reader prefs persist in localStorage. */
  var CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
  var TZS = [
    ['local', 'Local time'], ['America/Chicago', 'Chicago (CT)'], ['America/New_York', 'New York (ET)'],
    ['Europe/London', 'London'], ['Asia/Tokyo', 'Tokyo'], ['UTC', 'UTC']
  ];
  var cal = {
    data: null,
    banks: {},
    open: {},
    prefs: { range: 'next', ccy: [], tz: 'local' },
    small: {},   // days whose smaller events are shown (this visit)
    event: '',
    timer: null
  };

  function makePips(level) {
    var p = el('span', 'pips pips-' + level);
    for (var i = 0; i < 3; i++) p.appendChild(el('i'));
    return p;
  }

  function loadCalPrefs() {
    try {
      var p = JSON.parse(localStorage.getItem('bluestreet-cal') || 'null');
      if (p && typeof p === 'object') {
        // Rami, 2026-11-09: two ranges only, Coming up and Past week.
        cal.prefs.range = p.range === 'past' ? 'past' : 'next';
        if (Array.isArray(p.ccy)) cal.prefs.ccy = p.ccy;
        if (p.tz) cal.prefs.tz = p.tz;
      }
    } catch (e) { /* defaults */ }
  }
  function saveCalPrefs() {
    try { localStorage.setItem('bluestreet-cal', JSON.stringify(cal.prefs)); } catch (e) { /* private mode */ }
  }

  function tzOpt() { return cal.prefs.tz === 'local' ? undefined : cal.prefs.tz; }



  /* "YYYY-MM-DD" of a Date in the chosen zone. */
  function dayKeyOf(date) {
    var parts = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: tzOpt(), year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
    return parts.year + '-' + parts.month + '-' + parts.day;
  }
  function keyAdd(key, n) {
    var p = key.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.toISOString().slice(0, 10);
  }
  function keyDow(key) {
    var p = key.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay();
  }
  function keyLabel(key, todayKey) {
    var p = key.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    var lbl = d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
    if (key === todayKey) return 'Today · ' + lbl;
    if (key === keyAdd(todayKey, 1)) return 'Tomorrow · ' + lbl;
    if (key === keyAdd(todayKey, -1)) return 'Yesterday · ' + lbl;
    return lbl;
  }
  function fmtClock(date) {
    return date.toLocaleTimeString('en-US', { timeZone: tzOpt(), hour: 'numeric', minute: '2-digit' });
  }

  function evWhen(e) { return e.ts ? new Date(e.ts) : null; }
  /* Short zone name for a time ("CDT"), in the reader's chosen zone. */
  function tzAbbr(date) {
    try {
      var parts = (date || new Date()).toLocaleTimeString('en-US', { timeZone: tzOpt(), timeZoneName: 'short' }).split(' ');
      return parts[parts.length - 1];
    } catch (e) { return ''; }
  }
  function evKey(e) { var w = evWhen(e); return w ? dayKeyOf(w) : e.date; }
  /* Sort value: timed events by instant; date-only events at the start of their day. */
  function evSort(e) {
    var w = evWhen(e);
    if (w) return w.getTime();
    var p = (e.date || '').split('-');
    return Date.UTC(+p[0], +p[1] - 1, +p[2]) - 1;
  }
  function evUpcoming(e, now, todayKey) {
    var w = evWhen(e);
    return w ? w.getTime() >= now.getTime() : (e.date >= todayKey);
  }

  function num(v) {
    if (v == null) return null;
    var n = parseFloat(String(v).replace(/[,%$¥€£\s]/g, '').replace(/[KMBT]$/i, ''));
    return isFinite(n) ? n : null;
  }
  /* 'good' | 'bad' | 'inline' | null — actual vs forecast, from the currency's view. */
  function surprise(e) {
    var a = num(e.actual), f = num(e.forecast);
    if (a == null || f == null || !e.better) return null;
    if (a === f) return 'inline';
    var up = a > f;
    return (e.better === 'higher' ? up : !up) ? 'good' : 'bad';
  }

  function countdown(ms) {
    if (ms <= 0) return 'now';
    var m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
    if (d) return d + 'd ' + h + 'h';
    if (h) return h + 'h ' + mm + 'm';
    var s = Math.floor((ms % 60000) / 1000);
    return mm + 'm ' + (s < 10 ? '0' : '') + s + 's';
  }

  function initCalendar() {
    loadCalPrefs();
    var sel = $('#cal-tz');
    if (sel) {
      TZS.forEach(function (t) {
        var o = el('option', null, t[1]);
        o.value = t[0];
        sel.appendChild(o);
      });
      sel.value = cal.prefs.tz;
      sel.addEventListener('change', function () { cal.prefs.tz = sel.value; saveCalPrefs(); renderCalendar(); });
    }
    // Rami, 2026-11-09: few controls. Coming up / Past week, and the
    // currencies tucked behind one button; smaller events per day on a tap.
    var range = $('#cal-range');
    if (range) range.addEventListener('click', function (e) {
      var b = e.target.closest('[data-range]');
      if (!b) return;
      cal.prefs.range = b.getAttribute('data-range'); saveCalPrefs(); renderCalendar();
    });
    var cbtn = $('#cal-ccy-btn'), cc = $('#cal-ccy');
    if (cbtn && cc) {
      cbtn.addEventListener('click', function () {
        cc.hidden = !cc.hidden;
        cbtn.setAttribute('aria-expanded', cc.hidden ? 'false' : 'true');
      });
      ['ALL'].concat(CCYS).forEach(function (c) {
        var b = el('button', 'fchip ccy');
        b.type = 'button';
        b.setAttribute('data-ccy', c);
        if (c !== 'ALL') b.appendChild(flagEl(c));
        b.appendChild(document.createTextNode(c === 'ALL' ? 'All' : c));
        cc.appendChild(b);
      });
      cc.addEventListener('click', function (e) {
        var b = e.target.closest('[data-ccy]');
        if (!b) return;
        var c = b.getAttribute('data-ccy');
        if (c === 'ALL') cal.prefs.ccy = [];
        else {
          var i = cal.prefs.ccy.indexOf(c);
          if (i >= 0) cal.prefs.ccy.splice(i, 1); else cal.prefs.ccy.push(c);
          if (cal.prefs.ccy.length === CCYS.length) cal.prefs.ccy = [];
        }
        saveCalPrefs(); renderCalendar();
      });
    }
    document.addEventListener('click', function (e) {
      var ics = e.target.closest('[data-ics]');
      if (ics) { downloadIcs(ics.getAttribute('data-ics')); return; }
      var sm = e.target.closest('[data-small]');
      if (sm) { var k = sm.getAttribute('data-small'); cal.small[k] = !cal.small[k]; renderCalendar(); }
    });
    if (!cal.timer) cal.timer = setInterval(tickCalendar, 1000);
  }

  /* Coming up = today and the next six days; Past week = the seven days
     before today plus today's released events. Currency filter applies. */
  function filtered(now) {
    var evs = (cal.data && cal.data.events) || [];
    var todayKey = dayKeyOf(now);
    var past = cal.prefs.range === 'past';
    var lo = past ? keyAdd(todayKey, -7) : todayKey, hi = past ? todayKey : keyAdd(todayKey, 6);
    return evs.filter(function (e) {
      var k = evKey(e);
      if (!k || k < lo || k > hi) return false;
      if (past && k === todayKey && evUpcoming(e, now, todayKey)) return false;
      if (cal.prefs.ccy.length && cal.prefs.ccy.indexOf(e.ccy) < 0) return false;
      return true;
    }).sort(function (a, b) { return past ? evSort(b) - evSort(a) : evSort(a) - evSort(b); });
  }

  /* Plain figures: the lead number of a forecast or result, with m/m, y/y
     and q/q in words; the rest stays on the event's page. "+0.3% m/m (core
     +0.2%); no y/y published" → "+0.3% on the month". */
  function plainFig(v) {
    if (v == null || v === '') return '';
    var t = String(v).split(/;|\s\(|\s\/\s|\s·\s|\s—\s/)[0].trim();
    t = t.replace(/\bm\/m\b/g, 'on the month').replace(/\by\/y\b/g, 'on the year').replace(/\bq\/q\b/g, 'on the quarter');
    return t.length > 42 ? '' : t;
  }
  var SP_WORD = { good: 'Beat', bad: 'Missed', inline: 'In line' };

  /* The red Now line: the clock, then how long until the next event
     (Rami, 2026-12-08). The clock and countdown tick in tickCalendar. */
  function nowLine(now, evs) {
    var nl = el('div', 'now-line');
    var pill = el('span', 'now-pill');
    pill.appendChild(el('b', 'now-clock', 'Now · ' + fmtClock(now)));
    var next = null;
    evs.forEach(function (e) {
      var w = evWhen(e);
      if (w && w.getTime() > now.getTime() && !e.time_tbd && (!next || w < evWhen(next))) next = e;
    });
    if (next) {
      var w = evWhen(next);
      pill.appendChild(document.createTextNode(' · next in '));
      var cd = el('b', 'now-cd', countdown(w - now));
      cd.setAttribute('data-ts', w.getTime());
      pill.appendChild(cd);
      pill.appendChild(document.createTextNode(' · ' + next.ccy + ' ' + next.title));
    }
    nl.appendChild(pill);
    return nl;
  }

  function renderCalendar() {
    if (!cal.data) return;
    var now = new Date();
    var todayKey = dayKeyOf(now);
    cal.dayKey = todayKey;

    Array.prototype.forEach.call(document.querySelectorAll('#cal-range [data-range]'), function (b) {
      b.setAttribute('aria-selected', b.getAttribute('data-range') === cal.prefs.range ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('#cal-ccy [data-ccy]'), function (b) {
      var c = b.getAttribute('data-ccy');
      var on = c === 'ALL' ? !cal.prefs.ccy.length : cal.prefs.ccy.indexOf(c) >= 0;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var cbtn = $('#cal-ccy-btn');
    if (cbtn) {
      var n = cal.prefs.ccy.length;
      cbtn.textContent = n ? (n === 1 ? cal.prefs.ccy[0] : n + ' currencies') : 'All currencies';
      cbtn.classList.toggle('on', !!n);
    }
    var sel = $('#cal-tz');
    if (sel && sel.options.length) sel.options[0].textContent = 'Local time (' + (tzAbbr() || 'device') + ')';

    renderUpNext(now);
    if (cal.event) renderEvent();

    var list = $('#cal-list');
    list.textContent = '';
    var evs = filtered(now);
    if (!evs.length) {
      var empty = el('div', 'card cal-empty');
      empty.appendChild(el('p', null, cal.prefs.ccy.length ? 'Nothing for these currencies in this window.' : 'Nothing scheduled in this window.'));
      list.appendChild(empty);
      return;
    }
    // Group by day; smaller (low-impact) events fold behind a link per day.
    var days = [], byDay = {};
    evs.forEach(function (e) {
      var k = evKey(e);
      if (!byDay[k]) { byDay[k] = []; days.push(k); }
      byDay[k].push(e);
    });
    days.forEach(function (k) {
      var all = byDay[k];
      var big = all.filter(function (e) { return e.impact !== 'low'; });
      var small = all.length - big.length;
      var shown = cal.small[k] ? all : big;
      var group = el('section', 'cal-day card' + (k === todayKey ? ' today' : '') + (k < todayKey ? ' past' : ''));
      group.appendChild(el('h3', 'cal-day-head', keyLabel(k, todayKey)));
      var nowDrawn = cal.prefs.range === 'past';
      if (!shown.length) group.appendChild(el('p', 'meta cr-none', 'No major events.'));
      shown.forEach(function (e) {
        if (k === todayKey && !nowDrawn && evUpcoming(e, now, todayKey) && evWhen(e)) {
          group.appendChild(nowLine(now, evs));
          nowDrawn = true;
        }
        group.appendChild(eventRow(e, now, todayKey));
      });
      if (k === todayKey && !nowDrawn && shown.length) {
        group.appendChild(nowLine(now, evs));
      }
      if (small) {
        var more = el('button', 'cr-small', cal.small[k] ? 'Hide smaller events' : 'Show ' + small + ' smaller event' + (small === 1 ? '' : 's'));
        more.type = 'button';
        more.setAttribute('data-small', k);
        group.appendChild(more);
      }
      list.appendChild(group);
    });
  }

  /* One event row (Rami, 2026-11-09): time, flag, the event, and one plain
     line — what's expected, or once it's out, Beat / Missed / In line with
     the actual. A tap opens the event's own page. */
  function eventRow(e, now, todayKey) {
    var w = evWhen(e), up = evUpcoming(e, now, todayKey), sp = surprise(e);
    var a = el('a', 'cr imp-' + e.impact + (up ? '' : ' past'));
    a.href = '#event/' + encodeURIComponent(e.id);
    a.appendChild(el('span', 'cr-time mono', w && !e.time_tbd ? fmtClock(w) : 'TBD'));
    var tag = el('span', 'cr-tag');
    if (FLAG_FILE[e.ccy]) tag.appendChild(flagEl(e.ccy));
    tag.appendChild(el('span', 'mono', e.ccy));
    var pips = makePips(e.impact);
    pips.title = e.impact.charAt(0).toUpperCase() + e.impact.slice(1) + ' impact';
    tag.appendChild(pips);
    a.appendChild(tag);
    var body = el('span', 'cr-body');
    body.appendChild(el('span', 'cr-name', e.title));
    var line = el('span', 'cr-line');
    var act = plainFig(e.actual), fc = plainFig(e.forecast);
    if (!up && act) {
      if (sp) line.appendChild(el('span', 'cr-sp sp-' + sp, SP_WORD[sp]));
      line.appendChild(document.createTextNode(act + (fc && sp ? ' vs ' + fc + ' expected' : '')));
    } else if (fc) {
      line.appendChild(document.createTextNode('Expected ' + fc));
    }
    if (line.childNodes.length) body.appendChild(line);
    a.appendChild(body);
    if (up && w) {
      var cd = el('span', 'cr-cd mono', countdown(w - now));
      cd.setAttribute('data-ts', w.getTime());
      a.appendChild(cd);
    } else a.appendChild(el('span', 'cr-cd'));
    return a;
  }

  /* An event's own page (#event/<id>; Rami, 2026-11-09). Plain words only:
     anything that reads like raw shorthand is left out (plainText). */
  function renderEvent() {
    var box = $('#event-body');
    if (!box) return;
    box.textContent = '';
    var back = el('a', 'more art-back', '← Calendar');
    back.href = '#calendar';
    box.appendChild(back);
    if (!cal.data) { box.appendChild(el('p', 'meta', 'Loading…')); return; }
    var id = decodeURIComponent(cal.event), e = null;
    (cal.data.events || []).forEach(function (x) { if (x.id === id) e = x; });
    if (!e) {
      var gone = el('div', 'card art-gone');
      gone.appendChild(el('h1', 'display', 'This event isn’t on the calendar any more'));
      var nl = el('a', 'btn', 'Go to the Calendar →');
      nl.href = '#calendar';
      gone.appendChild(nl);
      box.appendChild(gone);
      return;
    }
    document.title = e.title + ' — Blue Street';
    var now = new Date(), todayKey = dayKeyOf(now), w = evWhen(e), up = evUpcoming(e, now, todayKey), sp = surprise(e);
    var c = el('article', 'card evp gl-scope');
    var k = evKey(e);
    c.appendChild(el('p', 'kicker', keyLabel(k, todayKey) + (w && !e.time_tbd ? ' · ' + fmtClock(w) + ' ' + tzAbbr(w) : '') +
      ' · ' + e.impact.charAt(0).toUpperCase() + e.impact.slice(1) + ' impact'));
    var h = el('h1', 'display evp-title');
    if (FLAG_FILE[e.ccy]) h.appendChild(flagEl(e.ccy));
    h.appendChild(document.createTextNode(' ' + e.title));
    c.appendChild(h);

    var facts = el('div', 'hb-facts');
    function fact(lbl, val, sub) {
      if (!val) return;
      var f = el('div', 'hb-fact');
      f.appendChild(el('span', 'mt-lbl', lbl));
      if (typeof val === 'string') f.appendChild(el('span', 'mt-val', val)); else f.appendChild(val);
      if (sub) f.appendChild(el('span', 'mt-sub', sub));
      facts.appendChild(f);
    }
    if (up && w) {
      var cd = el('span', 'mt-val mono', countdown(w - now));
      cd.setAttribute('data-ts', w.getTime());
      fact('Starts in', cd);
    }
    var act = plainFig(e.actual), fc = plainFig(e.forecast), pv = plainFig(e.previous);
    if (!up && act) fact('Result', act, sp ? SP_WORD[sp] + (sp === 'inline' ? '' : sp === 'good' ? ', good for the ' + e.ccy : ', bad for the ' + e.ccy) : '');
    fact('Expected', fc);
    fact('Last time', pv);
    if (facts.childNodes.length) c.appendChild(facts);

    if (e.outcome && !up && plainText(e.outcome, 500)) {
      var oc = el('section', 'narr');
      oc.appendChild(el('h2', 'narr-lbl', 'What it meant'));
      oc.appendChild(el('p', 'narr-p', e.outcome));
      c.appendChild(oc);
    }
    if (e.why && plainText(e.why, 400)) {
      var wy = el('section', 'narr');
      wy.appendChild(el('h2', 'narr-lbl', 'Why it matters'));
      wy.appendChild(el('p', 'narr-p', e.why));
      c.appendChild(wy);
    }
    if (up || !e.outcome) {
      var cb = e.category === 'central-bank';
      [[e.if_beat, cb ? 'If it’s more hawkish than expected' : 'If it beats', 'sc-bull'],
       [e.if_miss, cb ? 'If it’s more dovish than expected' : 'If it misses', 'sc-bear']].forEach(function (r) {
        if (!r[0] || !plainText(r[0], 400)) return;
        var b = el('section', 'evp-if ' + r[2]);
        b.appendChild(el('h2', 'narr-lbl', r[1]));
        b.appendChild(el('p', 'narr-p', r[0]));
        c.appendChild(b);
      });
    }
    var links = el('div', 'ev-links evp-links');
    if (CCYS.indexOf(e.ccy) >= 0) {
      var cl = el('a', 'btn ghost', 'The ' + e.ccy + ' page →');
      cl.href = '#fx/' + e.ccy;
      links.appendChild(cl);
    }
    var add = el('button', 'btn ghost', 'Add to my calendar');
    add.type = 'button';
    add.setAttribute('data-ics', e.id);
    links.appendChild(add);
    c.appendChild(links);
    var srcN = (e.sources || []).length;
    if (srcN) {
      var sd = drawer('Sources', srcN + (srcN === 1 ? ' source' : ' sources'));
      sd.appendChild(sourceChips(e.sources));
      c.appendChild(sd);
    }
    box.appendChild(c);
  }

  /* "Up next": the next high-impact event, with a live countdown. */
  function renderUpNext(now) {
    var box = $('#cal-next');
    if (!box || !cal.data) return;
    var todayKey = dayKeyOf(now);
    var evs = (cal.data.events || []).filter(function (e) {
      return e.impact === 'high' && evWhen(e) && evUpcoming(e, now, todayKey);
    }).sort(function (a, b) { return evSort(a) - evSort(b); });
    var e = evs[0];
    if (!e) { box.hidden = true; return; }
    var w = evWhen(e);
    box.textContent = '';
    var left = el('div', 'cn-main');
    left.appendChild(el('span', 'kicker', 'Up next · high impact'));
    var h = el('p', 'cn-title');
    h.appendChild(el('span', 'ev-ccy mono', e.ccy));
    h.appendChild(document.createTextNode(' ' + e.title));
    left.appendChild(h);
    var k = dayKeyOf(w);
    left.appendChild(el('p', 'meta', keyLabel(k, todayKey) + ' · ' + fmtClock(w) + ' ' + tzAbbr() +
      (plainFig(e.forecast) ? ' · expected ' + plainFig(e.forecast) : '') +
      (plainFig(e.previous) ? ' · last time ' + plainFig(e.previous) : '')));
    box.appendChild(left);
    var cd = el('div', 'cn-count mono', countdown(w - now));
    cd.setAttribute('data-ts', w.getTime());
    box.appendChild(cd);
    box.hidden = false;
  }

  /* Live countdowns; full re-render when an event crosses "now". */
  function tickCalendar() {
    var now = Date.now(), crossed = false;
    Array.prototype.forEach.call(document.querySelectorAll('[data-ts]'), function (n) {
      var ms = +n.getAttribute('data-ts') - now;
      if (ms <= 0) crossed = true;
      n.textContent = countdown(ms);
    });
    var nowD = new Date();
    Array.prototype.forEach.call(document.querySelectorAll('.now-clock'), function (n) {
      var t = 'Now · ' + fmtClock(nowD);
      if (n.textContent !== t) n.textContent = t;
    });
    if (cal.dayKey && cal.dayKey !== dayKeyOf(nowD)) crossed = true;
    if (crossed) renderCalendar();
  }

  /* ---- .ics export (one event, or everything currently visible) ---- */
  function icsEsc(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n'); }
  function icsStamp(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
  function icsEvent(e) {
    var w = evWhen(e), L = ['BEGIN:VEVENT', 'UID:' + e.id + '@bluestreet', 'DTSTAMP:' + icsStamp(new Date())];
    if (w && !e.time_tbd) {
      L.push('DTSTART:' + icsStamp(w), 'DURATION:PT30M');
    } else {
      var k = evKey(e);
      L.push('DTSTART;VALUE=DATE:' + k.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + keyAdd(k, 1).replace(/-/g, ''));
    }
    L.push('SUMMARY:' + icsEsc(e.ccy + ' · ' + e.title));
    var desc = [e.why, e.forecast ? 'Forecast ' + e.forecast : '', e.previous ? 'Previous ' + e.previous : '']
      .filter(Boolean).join('\n');
    if (desc) L.push('DESCRIPTION:' + icsEsc(desc));
    if (w && !e.time_tbd) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(e.title), 'TRIGGER:-PT15M', 'END:VALARM');
    L.push('END:VEVENT');
    return L.join('\r\n');
  }
  function downloadIcs(which) {
    var evs = (cal.data && cal.data.events) || [];
    var pick = evs.filter(function (e) { return e.id === which; });
    if (!pick.length) return;
    var body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Blue Street//Calendar//EN', 'CALSCALE:GREGORIAN']
      .concat(pick.map(icsEvent)).concat(['END:VCALENDAR']).join('\r\n');
    var blob = new Blob([body], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = which + '.ics';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------------- currencies ----------------
     data/score.json (via boardFrom) → strength board, currency
     detail (#fx/AUD: breakdown, trend, story, bank, events, best crosses) and
     a pair picker that ranks counterparts by divergence. Carry comes from
     banks.json, event risk from calendar.json. */
  var PILLARS = [
    ['policy', 'Interest rates'], ['growth', 'Growth'], ['inflation', 'Inflation'], ['risk', 'Market mood'],
    ['tot', 'Terms of trade'], ['positioning', 'Positioning'], ['fiscal', 'Fiscal & sovereign']
  ];
  /* Market quoting convention: the higher-priority currency is the base. */
  var PRIORITY = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
  // Rami, 2026-10-27: the picker starts blank every visit (no remembered pick).
  var fx = { data: null, focus: '', dir: '', ccy: '', pickOpen: {} };
  /* data/surprises.json — per-currency data surprises (script, from the calendar). */
  var momentum = { data: null };
  var rates = { data: null };   // data/rates.json (script), optional

  function initFx() {
    try { localStorage.removeItem('bluestreet-fx'); } catch (e) {}
    var dir = $('#fx-dir');
    if (dir) dir.addEventListener('click', function (e) {
      var b = e.target.closest('[data-dir]');
      if (b) {   // tap the picked side again to clear it (Rami, 2026-10-28)
        var d = b.getAttribute('data-dir');
        fx.dir = fx.dir === d ? '' : d; fx.pickOpen = {}; renderPicker(); pickerToTop();
      }
    });
    var cc = $('#fx-ccy');
    if (cc) {
      CCYS.forEach(function (c) {
        var b = el('button', 'fchip ccy');   // flag + code (Rami, 2026-10-28)
        b.appendChild(flagEl(c));
        b.appendChild(document.createTextNode(c));
        b.type = 'button';
        b.setAttribute('data-ccy', c);
        cc.appendChild(b);
      });
      cc.addEventListener('click', function (e) {
        var b = e.target.closest('[data-ccy]');
        if (b) {   // tap the picked currency again to clear it
          var c = b.getAttribute('data-ccy');
          fx.ccy = fx.ccy === c ? '' : c; fx.pickOpen = {}; renderPicker(); pickerToTop();
        }
      });
    }
    /* Phones (Rami, 2026-10-27): each pair shows one line; tap it for the
       why, interest and upcoming events. Desktop shows everything. */
    var picks = $('#fx-picks');
    if (picks) picks.addEventListener('click', function (e) {
      // Rami, 2026-10-28: every screen — tap a pair's box (or its +) to
      // shrink it and show the why beside it; tap again to close.
      if (e.target.closest('a')) return;
      var bx = e.target.closest('.pick-box');
      if (!bx) return;
      var li = bx.closest('.pick[data-pair]');
      var k = li.getAttribute('data-pair');
      fx.pickOpen[k] = !fx.pickOpen[k];
      li.classList.toggle('open', fx.pickOpen[k]);
      bx.setAttribute('aria-expanded', fx.pickOpen[k] ? 'true' : 'false');
    });
    // "Express it" shortcuts from a currency page preset the picker.
    document.addEventListener('click', function (e) {
      var a = e.target.closest('[data-express]');
      if (!a) return;
      var v = a.getAttribute('data-express').split(':');
      fx.dir = v[0]; fx.ccy = v[1]; fx.pickOpen = {};
      setTimeout(pickerToTop, 250);   // after the hash change lands on #fx
    });
  }

  /* data/score.json → the board shape the pages use. Each counted driver
     carries its `points`, its share of a score from −10 to +10, so the parts
     add up to the total. Interest rates sit in the Policy slot; market mood
     is shown but not counted. */
  var BOARD_ID = { rates: 'policy', growth: 'growth', inflation: 'inflation', risk: 'risk', tot: 'tot', positioning: 'positioning', fiscal: 'fiscal' };
  function boardFrom(s) {
    var names = s.names || {}, bankIds = s.banks || {};
    var list = CCYS.filter(function (c) { return s.currencies && s.currencies[c]; }).map(function (c) {
      var x = s.currencies[c], drivers = {};
      Object.keys(x.drivers || {}).forEach(function (k) {
        var d = x.drivers[k], id = BOARD_ID[k];
        if (!id) return;
        drivers[id] = { score: +d.points || 0, note: d.why || '', counted: d.counted !== false, measured: !!d.measured };
      });
      return { ccy: c, name: names[c] || c, bank: bankIds[c] || null, chapter: null, summary: '', drivers: drivers };
    });
    var hist = (s.history || []).filter(function (h) { return h.points; })
      .map(function (h) { return { date: h.date, scores: h.points }; });
    return { as_of: s.as_of, currencies: list, history: hist, weights: s.weights || {} };
  }
  function applyPolicy(banks, pol) {
    var r = pol && pol.rates;
    if (!r) return;
    (banks.banks || []).forEach(function (b) {
      var p = r[b.ccy];
      if (!p || p.pending || !p.display) return;
      b.rate = p.display;
      if (p.last_move) b.last_move = p.last_move;
    });
  }

  function fxList() { return (fx.data && fx.data.currencies) || []; }
  function fxGet(c) {
    var l = fxList();
    for (var i = 0; i < l.length; i++) if (l[i].ccy === c) return l[i];
    return null;
  }
  function fxScore(c) {
    var d = (c && c.drivers) || {}, t = 0;
    Object.keys(d).forEach(function (k) { t += +d[k].score || 0; });
    return Math.round(t * 10) / 10;
  }
  function fxRanked() {
    return fxList().slice().sort(function (a, b) {
      return fxScore(b) - fxScore(a) || PRIORITY.indexOf(a.ccy) - PRIORITY.indexOf(b.ccy);
    });
  }
  /* Score history for one currency, oldest first; today's live score appended
     if the feed's history doesn't include this edition yet. */
  function fxHistory(c) {
    var h = ((fx.data && fx.data.history) || []).filter(function (x) { return x.scores && x.scores[c.ccy] != null; })
      .map(function (x) { return { date: x.date, v: +x.scores[c.ccy] }; });
    var asOf = fx.data.as_of;
    if (!h.length || h[h.length - 1].date !== asOf) h.push({ date: asOf || 'today', v: fxScore(c) });
    return h;
  }
  function fxDelta(c) {
    var h = fxHistory(c);
    // Round to one decimal: raw subtraction leaves float noise (0.7999999999999998).
    return h.length > 1 ? Math.round((h[h.length - 1].v - h[h.length - 2].v) * 10) / 10 : null;
  }
  function signed(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n); }

  /* Headline rate as a number. A target range uses its upper bound, the way
     Bloomberg and the other majors quote it (Fed 3.75-4.00% → 4.00). */
  function rateNum(bankId) {
    var b = cal.banks[bankId];
    if (!b || !b.rate) return null;
    var s = String(b.rate).replace(/−/g, '-');
    // A range like "3.75-4.00%": its hyphen is a dash, not a minus sign.
    var r = s.match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)/);
    if (r) return Math.max(+r[1], +r[2]);
    var m = s.match(/-?\d+(?:\.\d+)?/);
    return m ? +m[0] : null;
  }

  /* data/rates.json (Hercules): 2-year yields and their recent change, per
     currency. Optional. Until it exists the picker shows only today's gap. */
  function yieldOf(ccy) {
    var y = rates.data && rates.data.yields && rates.data.yields[ccy];
    return y && typeof y.y2 === 'number' ? y : null;
  }
  /* The Rate gap pillar appears once Hercules writes drivers.rates; until
     then the board stays at seven pillars. */
  function syncPillars() {
    var has = fxList().some(function (c) { return c.drivers && c.drivers.rates; });
    var i = -1;
    PILLARS.forEach(function (k, n) { if (k[0] === 'rates') i = n; });
    if (has && i < 0) PILLARS.push(['rates', 'Rate gap']);
    if (!has && i >= 0) PILLARS.splice(i, 1);
  }

  /* Upcoming high-impact events for a set of currencies within N days. */
  function eventsFor(ccys, days) {
    var now = new Date(), lim = now.getTime() + days * 864e5;
    var todayKey = dayKeyOf(now);
    return ((cal.data && cal.data.events) || []).filter(function (e) {
      if (e.impact !== 'high' || ccys.indexOf(e.ccy) < 0 || !evUpcoming(e, now, todayKey)) return false;
      var w = evWhen(e);
      return w ? w.getTime() <= lim : true;
    }).sort(function (a, b) { return evSort(a) - evSort(b); });
  }

  /* Rank the 7 crosses for a view, e.g. bullish AUD. */
  function fxPicks(dir, X) {
    var x = fxGet(X);
    if (!x) return [];
    var sx = fxScore(x);
    return fxList().filter(function (y) { return y.ccy !== X; }).map(function (y) {
      var sy = fxScore(y);
      var gap = Math.round((dir === 'bull' ? sx - sy : sy - sx) * 10) / 10;
      var base = PRIORITY.indexOf(X) < PRIORITY.indexOf(y.ccy) ? X : y.ccy;
      var quote = base === X ? y.ccy : X;
      var longBase = dir === 'bull' ? base === X : base === y.ccy;
      var rx = rateNum(x.bank), ry = rateNum(y.bank);
      var carry = rx == null || ry == null ? null : (dir === 'bull' ? rx - ry : ry - rx);
      // Is the yield gap, from the side you'd hold, growing or shrinking?
      var yx = yieldOf(X), yy = yieldOf(y.ccy), ygap = null;
      if (yx && yy && typeof yx.chg_1m === 'number' && typeof yy.chg_1m === 'number') {
        ygap = { move: dir === 'bull' ? yx.chg_1m - yy.chg_1m : yy.chg_1m - yx.chg_1m };
      }
      return {
        y: y, sy: sy, gap: gap, pair: base + '/' + quote, action: longBase ? 'Buy' : 'Sell', carry: carry, ygap: ygap,
        rating: gap >= 4 ? ['Best', 'best'] : gap >= 1.5 ? ['Good', 'good'] : gap > -1.5 ? ['No edge', 'flat'] : ['Avoid', 'avoid'],
        events: eventsFor([X, y.ccy], 14)
      };
    }).sort(function (a, b) { return b.gap - a.gap || (b.carry || 0) - (a.carry || 0); });
  }

  /* The "why" behind a pair (Rami, 2026-11-09), in plain words. Notes are
     Claude's one-sentence driver notes (words.json). Evidence, not a call:
     it explains each pair and never names a better one. */
  function sentence(t) {
    t = String(t || '').trim();
    return t && !/[.!?]$/.test(t) ? t + '.' : t;
  }
  /* A currency's first driver note pointing a given way (+1 supports it,
     −1 weighs on it), in pillar order. Only Claude's plain one-liners are
     used: if the words are a day behind, Herc's raw shorthand would show
     through, so a note that reads like data (long, number-heavy) is skipped. */
  /* A driver's plain line for a currency: the whole note if it reads plainly,
     else its first sentence (Dec 8, 2026: the RBA's two-sentence note ran past
     the length limit and the page showed a filler line instead). */
  function driverNote(d) {
    var n = d && d.note ? String(d.note) : '';
    if (!n) return '';
    if (plainNote(n)) return n;
    var first = (n.match(/^.*?[.!?](?=\s|$)/) || [''])[0];
    return first && plainNote(first) ? first : '';
  }
  function plainNote(t) {
    t = String(t || '');
    return t.length <= 200 && (t.match(/\d/g) || []).length <= 8 && !/[;()+~→|]/.test(t);
  }
  /* "US dollar" stays "US dollar"; "Euro" becomes "euro" mid-sentence. */
  function inName(n) { return /^(Euro|Gold|Oil)\b/.test(n) ? n.charAt(0).toLowerCase() + n.slice(1) : n; }
  function noteFor(c, sign) {
    var d = (c && c.drivers) || {};
    for (var i = 0; i < PILLARS.length; i++) {
      var x = d[PILLARS[i][0]];
      if (x && Math.sign(+x.score || 0) === sign && driverNote(x)) return driverNote(x);
    }
    return '';
  }
  function carryText(p) {
    if (p.carry == null) return '';
    var v = Math.abs(p.carry).toFixed(2);
    if (Math.abs(p.carry) < 0.13) return 'Holding it neither pays nor costs much in interest';
    return p.carry > 0 ? 'Holding it pays about ' + v + '% a year in interest' : 'Holding it costs about ' + v + '% a year in interest';
  }
  /* Tile face: the other side's story, the interest, the next big event. */
  function pickFace(p) {
    var X = fx.ccy, want = fx.dir === 'bull' ? -1 : 1;   // a bullish view wants a weak other side
    var lines = [];
    var other = p.gap < 0 ? noteFor(p.y, -want) : noteFor(p.y, want);
    if (!other && plainNote(p.y.summary)) other = firstSentences(p.y.summary, 1, 30);
    if (!other) other = p.y.name + ' scores ' + signed(p.sy) + ' on the board';
    if (other) lines.push(['other', p.y.ccy, sentence(other)]);
    var ct = carryText(p);
    if (ct) lines.push(['carry', '', ct + '.']);
    var ev = p.events.filter(function (e) { var w = evWhen(e); return !w || w - Date.now() < 7 * 864e5; })[0];
    if (ev) {
      var w = evWhen(ev);
      lines.push(['event', '', 'Next: ' + ev.title +
        (w ? ', ' + w.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '') + '.']);
    }
    var box = el('span', 'pb-face');
    lines.forEach(function (l) {
      var ln = el('span', 'pf-line pf-' + l[0]);
      if (l[1]) { ln.appendChild(flagEl(l[1])); }
      ln.appendChild(el('span', null, l[2]));
      box.appendChild(ln);
    });
    return box;
  }
  /* Opened pair: two or three plain sentences on why this pair fits (or
     doesn't fit) the reader's view. The scoreboard goes under it. */
  function pickRead(p) {
    var X = fx.ccy, cx = fxGet(X), Y = p.y.ccy, bull = fx.dir === 'bull';
    var out = [];
    if (p.gap > 0) {
      var mine = noteFor(cx, bull ? 1 : -1), theirs = noteFor(p.y, bull ? -1 : 1);
      if (mine) out.push(sentence(mine));
      if (theirs) out.push(sentence(theirs));
      if (!out.length) out.push(X + ' scores ' + signed(fxScore(cx)) + ' on the board and ' + Y + ' ' + signed(p.sy) + ', a gap of ' + p.gap + ' in your favour.');
      else out.push('Both point the same way: ' + p.pair + (p.action === 'Buy' ? ' rises' : ' falls') + ' if your view on ' + X + ' is right.');
    } else if (p.gap === 0) {
      out.push(X + ' and ' + Y + ' score the same on the board (' + signed(p.sy) + '), so this pair has no edge for your view.');
      var t0 = noteFor(p.y, bull ? 1 : -1);
      if (t0) out.push('What holds ' + Y + ' level: ' + sentence(t0.charAt(0).toLowerCase() + t0.slice(1)));
    } else {
      out.push(Y + ' is ' + (bull ? 'stronger' : 'weaker') + ' on the board than ' + X + ', so this pair works against your view.');
      var t1 = noteFor(p.y, bull ? 1 : -1);
      if (t1) out.push(sentence(t1));
    }
    var ct = carryText(p);
    if (ct && out.length < 3) out.push(ct + (p.gap > 0 && p.carry < -0.13 ? ', which works against the trade.' : '.'));
    return out.slice(0, 3).join(' ');
  }

  function diverging(score, max) {
    var bar = el('span', 'dbar');
    bar.setAttribute('aria-hidden', 'true');
    var fill = el('i', score >= 0 ? 'pos' : 'neg');
    fill.style.width = (Math.min(Math.abs(score), max) / max * 50) + '%';
    bar.appendChild(fill);
    return bar;
  }

  function renderFx() {
    if (!fx.data) return;
    setText('#fx-asof', fx.data.as_of || '—');
    var ranked = fxRanked();
    var max = Math.max(4, Math.max.apply(null, ranked.map(function (c) { return Math.abs(fxScore(c)); })));

    // Strength board as a side-scrolling row of tiles (Rami, 2026-11-09):
    // rank, flag + code, name, score with its change, the bar, the summary.
    var board = $('#fx-board');
    board.textContent = '';
    ranked.forEach(function (c, i) {
      var li = el('li');
      var a = el('a', 'board-tile card' + (fx.focus === c.ccy ? ' on' : ''));
      a.href = '#fx/' + c.ccy;
      var top = el('span', 'bt-top');
      top.appendChild(el('span', 'b-rank mono', '#' + (i + 1)));
      var idb = el('b', 'bt-id mono');
      idb.appendChild(flagEl(c.ccy));
      idb.appendChild(document.createTextNode(c.ccy));
      top.appendChild(idb);
      var sc = el('span', 'bt-score');
      sc.appendChild(el('span', 'b-score mono', signed(fxScore(c))));
      var dl = fxDelta(c);
      if (dl != null) sc.appendChild(el('span', 'b-delta mono' + (dl > 0 ? ' up' : dl < 0 ? ' dn' : ''),
        dl === 0 ? '=' : (dl > 0 ? '▲' : '▼') + Math.abs(dl)));
      top.appendChild(sc);
      a.appendChild(top);
      a.appendChild(el('small', 'bt-name', c.name));
      a.appendChild(diverging(fxScore(c), max));
      a.appendChild(el('span', 'b-sum', c.summary || ''));
      li.appendChild(a);
      board.appendChild(li);
    });
    updateStripNav();

    renderFxDetail(ranked, max);
    renderPicker();
    renderGauges(ranked);
    renderEngine();
  }

  /* How many pillars support / weigh on / sit neutral for a currency. */
  function fxTally(c) {
    var t = { pos: 0, neg: 0, zero: 0 };
    PILLARS.forEach(function (k) {
      var d = (c.drivers || {})[k[0]], s = d ? +d.score || 0 : 0;
      t[s > 0 ? 'pos' : s < 0 ? 'neg' : 'zero']++;
    });
    return t;
  }
  function tallyText(t) {
    return t.pos + ' for · ' + t.neg + ' against · ' + t.zero + ' neutral';
  }

  /* ---------- surprise momentum ---------- */
  function momFor(ccy) {
    var cs = momentum.data && momentum.data.currencies;
    var m = cs && cs[ccy];
    var recent = (m && m.recent) || [];
    var n = { beat: 0, miss: 0, inline: 0 };
    recent.forEach(function (r) { if (n[r.result] != null) n[r.result]++; });
    return { m: m || null, recent: recent, n: n };
  }
  function ymd(s) {
    var p = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || '');
    return p ? new Date(+p[1], +p[2] - 1, +p[3]) : null;
  }
  function shortDate(s) {
    var d = ymd(s);
    return d ? MONTHS[d.getMonth()] + ' ' + d.getDate() : (s || '');
  }
  var MOM_LBL = { beat: 'Beat', miss: 'Missed', inline: 'In line' };

  /* Dots oldest → newest: green beat, red miss, grey in line. */
  function momDots(recent) {
    var row = el('span', 'mom-dots');
    recent.slice().reverse().forEach(function (r) {
      var i = el('i', 'mom-' + (MOM_LBL[r.result] ? r.result : 'inline'));
      i.title = shortDate(r.date) + ' · ' + (r.title || '') + ': ' + (MOM_LBL[r.result] || 'In line') +
        (r.actual != null ? ' (' + r.actual + (r.forecast != null ? ' vs ' + r.forecast : '') + ')' : '');
      row.appendChild(i);
    });
    return row;
  }



  /* Today: one speedometer per currency (Rami, 2026-11-09), strongest to
     weakest. Same score as the strength board (the measured score, −10 to
     +10 since 2026-11-17), on a fixed dial so a needle means the same thing
     every edition. Tap = that currency on the Currencies page. */
  var GAUGE_MAX = 10;
  function gaugeSvg(score) {
    var NS = 'http://www.w3.org/2000/svg';
    function n(tag, attrs) {
      var x = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { x.setAttribute(k, attrs[k]); });
      return x;
    }
    var f = Math.max(-1, Math.min(1, score / GAUGE_MAX));
    var svg = n('svg', { viewBox: '0 0 100 58', 'class': 'gauge', 'aria-hidden': 'true' });
    // Track: weak (left) → strong (right), a top half-circle, r 40 around (50, 52).
    svg.appendChild(n('path', { d: 'M10 52 A40 40 0 0 1 90 52', 'class': 'g-track' }));
    if (f) {   // filled from the middle out to the score
      var a = (90 - f * 90) * Math.PI / 180;
      var x = 50 + 40 * Math.cos(a), y = 52 - 40 * Math.sin(a);
      svg.appendChild(n('path', { d: 'M50 12 A40 40 0 0 ' + (f > 0 ? 1 : 0) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2),
        'class': 'g-fill ' + (f > 0 ? 'pos' : 'neg') }));
    }
    svg.appendChild(n('line', { x1: 50, y1: 6, x2: 50, y2: 15, 'class': 'g-tick' }));
    var needle = n('g', { 'class': 'g-needle' });
    needle.style.setProperty('--rot', (f * 90).toFixed(1) + 'deg');
    needle.appendChild(n('line', { x1: 50, y1: 52, x2: 50, y2: 20 }));
    needle.appendChild(n('circle', { cx: 50, cy: 52, r: 4.5 }));
    svg.appendChild(needle);
    return svg;
  }
  function renderGauges(ranked) {
    var box = $('#today-gauges');
    if (!box) return;
    box.textContent = '';
    ranked.forEach(function (c) {
      var sc = fxScore(c);
      var li = el('li');
      var a = el('a', 'gauge-tile card ' + (sc > 0 ? 'pos' : sc < 0 ? 'neg' : 'zero'));
      a.href = '#fx/' + c.ccy;
      a.setAttribute('aria-label', c.name + ': strength score ' + signed(sc) + ' (range −10 to +10)');
      var hd = el('span', 'gt-id');
      hd.appendChild(flagEl(c.ccy));
      hd.appendChild(el('b', 'mono', c.ccy));
      a.appendChild(hd);
      a.appendChild(gaugeSvg(sc));
      a.appendChild(el('span', 'gt-score mono', sc === 0 ? '0' : signed(sc)));
      li.appendChild(a);
      var gp = gaugePairs(c.ccy);
      if (gp) { li.classList.add('has-pairs'); li.appendChild(gp); }
      box.appendChild(li);
    });
    updateStripNav();
  }

  /* Today: the top headlines (Rami, 2026-11-09), by impact then newest —
     the same order as News' default. Each tile carries the markets it moves;
     a tap opens that story expanded on News. */
  var TODAY_NEWS_MAX = 10;   // top headlines on Today
  function renderTodayNews() {
    var box = $('#today-news');
    if (!box) return;
    box.textContent = '';
    var items = ((news.data && news.data.items) || []).filter(function (it) {
      return it && it.headline && (it.ts || it.date);
    });
    // A dashboard wants what's fresh: the last day and a half, unless that
    // leaves too few (quiet weekends), then everything in the feed.
    var fresh = items.filter(function (it) { return Date.now() - newsTime(it) < 36 * 3600e3; });
    if (fresh.length >= 4) items = fresh;
    items.sort(function (a, b) { return (newsImpact(b) - newsImpact(a)) || (newsTime(b) - newsTime(a)); });
    items = items.slice(0, TODAY_NEWS_MAX);
    if (!items.length) { box.appendChild(el('li', 'meta', 'No headlines yet.')); return; }
    items.forEach(function (it) { box.appendChild(newsTile(it)); });
    updateStripNav();
  }

  /* One headline tile (Today's Top headlines, a currency hub's news): the
     story's picture on top (Rami, 2026-11-09), same as on News, with the
     market tile as the fallback; tags; headline; source · time. A tap opens
     the story's own page. */
  function newsTile(it) {
    var li = el('li');
    var a = el('a', 'news-tile card');
    a.href = newsHref(it);
    a.appendChild(newsFigure(it));
    var body = el('span', 'nt-body');
    var tags = el('span', 'nt-tags');
    (it.impact || []).filter(function (x) { return x && x.ccy; }).slice(0, 3)
      .forEach(function (x) { tags.appendChild(biasTag(x)); });
    body.appendChild(tags);
    body.appendChild(el('span', 'nt-hl', it.headline));
    var m = el('span', 'nt-src meta');
    m.appendChild(document.createTextNode((it.source || '') + ' · '));
    m.appendChild(newsWhenEl(it));
    body.appendChild(m);
    a.appendChild(body);
    li.appendChild(a);
    return li;
  }

  /* Side-scrolling rows: on screens with a mouse, ‹ › buttons beside the row
     title scroll it by about a screenful; touch screens just swipe. */
  var stripsInit = false;
  function initStrips() {
    Array.prototype.forEach.call(document.querySelectorAll('.t-row-nav[data-strip]:not([data-bound])'), function (nav) {
      var strip = document.getElementById(nav.getAttribute('data-strip'));
      if (!strip) return;
      nav.setAttribute('data-bound', '');
      [['prev', '‹', 'Scroll back', -1], ['next', '›', 'Scroll on', 1]].forEach(function (b) {
        var btn = el('button', 'strip-btn ' + b[0], b[1]);
        btn.type = 'button';
        btn.setAttribute('aria-label', b[2]);
        btn.setAttribute('aria-controls', strip.id);
        btn.addEventListener('click', function () {
          strip.scrollBy({ left: b[3] * Math.max(160, strip.clientWidth * 0.85), behavior: sx.reduced ? 'auto' : 'smooth' });
        });
        nav.appendChild(btn);
      });
      strip.addEventListener('scroll', updateStripNav, { passive: true });
    });
    if (!stripsInit) { stripsInit = true; window.addEventListener('resize', updateStripNav); }
  }
  function updateStripNav() {
    Array.prototype.forEach.call(document.querySelectorAll('.t-row-nav[data-strip]'), function (nav) {
      var strip = document.getElementById(nav.getAttribute('data-strip'));
      if (!strip) return;
      var max = strip.scrollWidth - strip.clientWidth;
      var p = nav.querySelector('.prev'), x = nav.querySelector('.next');
      if (p) p.disabled = strip.scrollLeft <= 2;
      if (x) x.disabled = strip.scrollLeft >= max - 2;
      nav.hidden = max <= 2;
    });
  }

  /* Once both blanks are filled, glide the picker up so it sits just under
     the masthead with the pairs below (Rami, 2026-11-09). */
  function pickerToTop() {
    if (!fx.dir || !fx.ccy) return;
    var pk = $('#picker-dock');
    if (!pk || !pk.offsetParent) return;
    // Its natural place, not where it's docked: measure from the pairs under
    // it. The masthead compacts as the page scrolls, so aim, then settle.
    function target() {
      var m = $('.masthead'), list = $('#fx-picks');
      var top = list ? list.getBoundingClientRect().top - (parseFloat(getComputedStyle(list).marginTop) || 0) - pk.offsetHeight
        : pk.getBoundingClientRect().top;
      return Math.max(0, top + window.pageYOffset - (m ? m.offsetHeight : 0) - 4);
    }
    var smooth = sx.reduced ? 'auto' : 'smooth';
    requestAnimationFrame(function () {
      var y = target();
      if (Math.abs(window.pageYOffset - y) < 4) return;
      window.scrollTo({ top: y, behavior: smooth });
      setTimeout(function () {
        var y2 = target();
        if (Math.abs(window.pageYOffset - y2) > 3) window.scrollTo({ top: y2, behavior: smooth });
      }, sx.reduced ? 30 : 650);
    });
  }

  function renderPicker() {
    if (!fx.data) return;
    Array.prototype.forEach.call(document.querySelectorAll('#fx-dir [data-dir]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-dir') === fx.dir ? 'true' : 'false');
    });
    // The sentence's blanks fill in as you choose (Rami, 2026-11-09).
    var cb = $('#fx-ccy-blank');
    var dp = $('#fx-dir');
    if (dp) dp.classList.toggle('chosen', !!fx.dir);
    if (cb) {
      cb.textContent = '';
      cb.classList.toggle('filled', !!fx.ccy);
      if (fx.ccy) { cb.appendChild(flagEl(fx.ccy)); cb.appendChild(document.createTextNode(fx.ccy)); }
    }
    Array.prototype.forEach.call(document.querySelectorAll('#fx-ccy [data-ccy]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-ccy') === fx.ccy ? 'true' : 'false');
    });
    var dirBox = $('#fx-dir');
    if (dirBox) dirBox.classList.toggle('has-dir', !!fx.dir);
    var box = $('#fx-picks');
    box.textContent = '';
    // Rami, 2026-10-27: a clean slate until both a side and a currency are picked.
    var ready = !!(fx.dir && fx.ccy && fxGet(fx.ccy));
    box.hidden = !ready;
    $('#fx-picker').classList.toggle('picked', ready);
    queueScroll();   // re-check whether the picker is docked
    if (!ready) return;
    // Rami, 2026-10-28: one list, best edge first, no group headings.
    fxPicks(fx.dir, fx.ccy).forEach(function (p) { box.appendChild(pickRow(p)); });
  }



  /* Score breakdown (Rami, 2026-10-28): each pillar's score for both sides
     of the pair, and what it adds to the pair's score for your view. The
     pillar lines add up to the score on the tile. */
  function scoreBreakdown(p) {
    var X = fx.ccy, Y = p.y.ccy;
    var cx = fxGet(X), cy = p.y;
    var side = p.pair.split('/');
    var dOf = function (c, k) { var d = (c && c.drivers || {})[k]; return d ? (+d.score || 0) : 0; };
    var t = el('table', 'pick-bd');
    var cap = el('caption', 'sr-only', 'Score breakdown for ' + p.pair);
    t.appendChild(cap);
    var hd = el('tr');
    hd.appendChild(el('th', null, ''));
    side.forEach(function (c) { var th = el('th', 'bd-ccy'); th.appendChild(flagEl(c)); th.appendChild(document.createTextNode(c)); hd.appendChild(th); });
    hd.appendChild(el('th', 'bd-net', 'For you'));
    var thead = el('thead'); thead.appendChild(hd); t.appendChild(thead);
    var tb = el('tbody');
    PILLARS.forEach(function (k) {
      var vx = dOf(cx, k[0]), vy = dOf(cy, k[0]);
      var net = fx.dir === 'bull' ? vx - vy : vy - vx;
      var tr = el('tr', net > 0 ? 'pos' : net < 0 ? 'neg' : 'zero');
      tr.appendChild(el('th', 'bd-pillar', k[1]));
      side.forEach(function (c) { var v = c === X ? vx : vy; tr.appendChild(el('td', 'mono' + (v ? '' : ' nil'), signed(v))); });
      tr.appendChild(el('td', 'bd-net mono', signed(net)));
      tb.appendChild(tr);
    });
    var tot = el('tr', 'bd-total');
    tot.appendChild(el('th', 'bd-pillar', 'Score'));
    side.forEach(function (c) { tot.appendChild(el('td', 'mono', signed(fxScore(c === X ? cx : cy)))); });
    tot.appendChild(el('td', 'bd-net mono', signed(p.gap)));
    tb.appendChild(tot);
    t.appendChild(tb);
    return t;
  }

  /* One pair (Rami, 2026-10-28; reworked 2026-11-09). The tile shows the
     score, flags, pair, which way it moves if you're right (black and
     white), and its why: the other side's story, the interest, the next big
     event. Tap for a plain-words read, then the scoreboard. */
  function pickRow(p) {
    var open = !!fx.pickOpen[p.pair];
    var up = p.action === 'Buy';
    // Pairs with an edge stand out, no-edge pairs go quiet, pairs against
    // your view fade (Rami, 2026-10-28).
    var tier = p.gap > 0 ? 'edge' : p.gap === 0 ? 'flat' : 'against';
    var li = el('li', 'pick card ' + tier + (open ? ' open' : ''));
    li.setAttribute('data-pair', p.pair);
    var bx = el('button', 'pick-box');
    bx.type = 'button';
    bx.setAttribute('aria-expanded', open ? 'true' : 'false');
    var top = el('span', 'pb-top');
    var sc = el('span', 'pb-score mono', signed(p.gap));
    sc.title = 'Score: how far apart the two currencies are on the board, for your view';
    top.appendChild(sc);
    var fl = el('span', 'pb-flags');
    p.pair.split('/').forEach(function (c) { fl.appendChild(flagEl(c)); });
    top.appendChild(fl);
    top.appendChild(el('span', 'pb-pair', p.pair));
    var dirp = el('span', 'pb-dir');
    dirp.appendChild(trendIcon(up ? 'bull' : 'bear'));
    dirp.appendChild(el('span', null, up ? 'Rises' : 'Falls'));
    dirp.title = p.pair + (up ? ' rises' : ' falls') + ' if your view is right';
    top.appendChild(dirp);
    top.appendChild(el('span', 'pb-more'));
    bx.appendChild(top);
    bx.appendChild(pickFace(p));
    li.appendChild(bx);
    var body = el('div', 'pick-body');
    body.appendChild(el('p', 'pick-read', pickRead(p)));
    body.appendChild(scoreBreakdown(p));
    li.appendChild(body);
    return li;
  }

  /* ---------------- currency hub (Rami, 2026-11-09, round 3) ----------------
     Tapping a currency opens its own dashboard, not a column of raw data:
     header (gauge, score, one plain line) → quick metrics → what's moving
     it → its news → the full read → pairs to watch. Plain words only:
     anything that reads like raw shorthand (words.json behind) is left out.
     Gold and oil get the header, news and the full read. */
  function hubRow(id, title, more) {
    var sec = el('section', 't-row hub-row');
    var hd = el('div', 't-row-head');
    hd.appendChild(el('h2', 'section-label', title));
    var nav = el('span', 't-row-nav');
    nav.setAttribute('data-strip', id);
    hd.appendChild(nav);
    if (more) { var a = el('a', 'more', more[0]); a.href = more[1]; hd.appendChild(a); }
    sec.appendChild(hd);
    var ol = el('ol', 't-strip');
    ol.id = id;
    sec.appendChild(ol);
    return sec;
  }
  /* The score's path over the editions on file: a stepped line around a zero
     line, with the first and last dates and a plain sentence on the change. */
  function scoreChart(h, name) {
    h = (h || []).filter(function (p) { return isFinite(p.v) && /^\d{4}-\d\d-\d\d$/.test(p.date); });
    if (h.length < 5) return null;
    var NS = 'http://www.w3.org/2000/svg', W = 640, H = 170, L = 34, R = 12, T = 14, B = 30;
    var top = Math.ceil(Math.max(3, Math.max.apply(null, h.map(function (p) { return Math.abs(p.v); })))) + 1;
    var t0 = Date.parse(h[0].date), t1 = Date.parse(h[h.length - 1].date);
    if (!(t1 > t0)) return null;
    var X = function (d) { return L + (Date.parse(d) - t0) / (t1 - t0) * (W - L - R); };
    var Y = function (v) { return T + (top - v) / (2 * top) * (H - T - B); };
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'score-chart');
    svg.setAttribute('role', 'img');
    function add(tag, attrs, text) {
      var n = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      if (text != null) n.textContent = text;
      svg.appendChild(n);
      return n;
    }
    [top - 1, 0, -(top - 1)].forEach(function (v) {
      add('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), 'class': v ? 'sc-grid' : 'sc-zero' });
      add('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end', 'class': 'sc-lbl' }, signed(v));
    });
    var d = 'M' + X(h[0].date).toFixed(1) + ' ' + Y(h[0].v).toFixed(1);
    for (var i = 1; i < h.length; i++) d += ' H' + X(h[i].date).toFixed(1) + ' V' + Y(h[i].v).toFixed(1);
    add('path', { d: d, 'class': 'sc-line' });
    var last = h[h.length - 1];
    add('circle', { cx: X(last.date), cy: Y(last.v), r: 4.5, 'class': 'sc-dot' });
    var fmt = function (iso) { return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
    add('text', { x: L, y: H - 8, 'class': 'sc-lbl' }, fmt(h[0].date));
    add('text', { x: W - R, y: H - 8, 'text-anchor': 'end', 'class': 'sc-lbl' }, fmt(last.date));
    var hi = h.reduce(function (a, p) { return p.v > a.v ? p : a; }), lo = h.reduce(function (a, p) { return p.v < a.v ? p : a; });
    var diff = last.v - h[0].v, nm = inName(name);
    var line = diff === 0 ? 'The ' + nm + '’s score is where it was on ' + fmt(h[0].date) + '.'
      : 'The ' + nm + '’s score has ' + (diff > 0 ? 'risen' : 'fallen') + ' from ' + signed(h[0].v) + ' to ' + signed(last.v) + ' since ' + fmt(h[0].date) + '.';
    if (hi.v !== lo.v) line += ' Its high was ' + signed(hi.v) + ' on ' + fmt(hi.date) + ' and its low ' + signed(lo.v) + ' on ' + fmt(lo.date) + '.';
    svg.setAttribute('aria-label', line);
    var sec = hubSection('Score over time', 'hub-history');
    var card = el('div', 'card sc-card');
    card.appendChild(el('p', 'sc-read', line));
    card.appendChild(svg);
    sec.appendChild(card);
    return sec;
  }
  function hubSection(title, cls) {
    var sec = el('section', 'hub-sec ' + (cls || ''));
    sec.appendChild(el('h2', 'section-label', title));
    return sec;
  }
  /* A metric tile: small label, a big value, a plain line under it. */
  function metricTile(label, value, sub, href, extra) {
    var li = el('li');
    var a = el(href ? 'a' : 'div', 'metric card');
    if (href) a.href = href;
    a.appendChild(el('span', 'mt-lbl', label));
    var v = el('span', 'mt-val', value);
    a.appendChild(v);
    if (extra) a.appendChild(extra);
    if (sub) a.appendChild(el('span', 'mt-sub', sub));
    li.appendChild(a);
    return li;
  }
  function hubNews(code) {
    var items = ((news.data && news.data.items) || []).filter(function (it) {
      return it && it.headline && (it.ts || it.date) && newsTouches(it, code);
    });
    items.sort(function (a, b) { return (newsTime(b) - newsTime(a)) || (newsImpact(b) - newsImpact(a)); });
    return items.slice(0, 10);
  }
  function hubHeader(code, name, opts) {
    var head = el('header', 'hub-head card');
    var id = el('div', 'hh-id');
    var top = el('div', 'hh-name');
    top.appendChild(flagEl(code));
    top.appendChild(el('h1', 'display', name));
    if (opts.lean) top.appendChild(opts.lean);
    id.appendChild(top);
    if (opts.kicker) id.appendChild(el('p', 'kicker hh-kicker', opts.kicker));
    if (opts.read) id.appendChild(el('p', 'hh-read', opts.read));
    head.appendChild(id);
    if (opts.score != null) {
      // Just the score (Rami, 2026-11-09); a tap under it shows how it adds up.
      var g = el('div', 'hh-gauge ' + (opts.score > 0 ? 'pos' : opts.score < 0 ? 'neg' : 'zero'));
      var gs = gaugeSvg(opts.score);
      gs.setAttribute('aria-hidden', 'true');
      g.appendChild(gs);
      g.appendChild(el('span', 'hh-score mono', opts.score === 0 ? '0' : signed(opts.score)));
      if (opts.breakdown) {
        var btn = el('button', 'hh-how', 'How it’s scored');
        btn.type = 'button';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-controls', 'hh-bd');
        btn.addEventListener('click', function () {
          var open = opts.breakdown.hidden;
          opts.breakdown.hidden = !open;
          btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        });
        g.appendChild(btn);
      }
      head.appendChild(g);
      if (opts.breakdown) head.appendChild(opts.breakdown);
    }
    return head;
  }
  /* The score, added up (Rami, 2026-11-09): each pillar gives +1 if it
     supports the currency, −1 if it weighs, 0 if it isn't moving it. */
  function scoreParts(c) {
    var box = el('div', 'hh-bd');
    box.id = 'hh-bd';
    box.hidden = true;
    box.appendChild(el('p', 'hh-bd-lead', 'Each factor adds points when it supports the ' + inName(c.name) +
      ' and takes them away when it weighs on it. Interest rates count most. They add up to the score, from −10 to +10.'));
    var ul = el('ul', 'hh-bd-list');
    var tot = 0;
    PILLARS.forEach(function (k) {
      var d = (c.drivers || {})[k[0]], v = d ? +d.score || 0 : 0;
      tot += v;
      var off = d && d.counted === false;
      var li = el('li', v > 0 ? 'pos' : v < 0 ? 'neg' : 'zero');
      li.appendChild(el('span', 'bd-name', k[1]));
      li.appendChild(el('span', 'bd-word', off ? 'Shown, not counted' : v > 0 ? 'Supports' : v < 0 ? 'Weighs' : 'Not moving it'));
      li.appendChild(el('b', 'bd-v mono', v === 0 ? '0' : signed(v)));
      ul.appendChild(li);
    });
    var t = el('li', 'bd-total');
    t.appendChild(el('span', 'bd-name', 'Score'));
    t.appendChild(el('span', 'bd-word', ''));
    tot = Math.round(tot * 10) / 10;
    t.appendChild(el('b', 'bd-v mono', tot === 0 ? '0' : signed(tot)));
    ul.appendChild(t);
    box.appendChild(ul);
    return box;
  }
  function backLink(box) {
    var back = el('a', 'more hub-back', '← All currencies');
    back.href = '#fx';
    box.appendChild(back);
  }
  function hubNewsRow(box, code, name) {
    var items = hubNews(code);
    if (!items.length) return;
    var row = hubRow('hub-news', name + ' in the news', ['All news →', '#news/' + code]);
    var ol = row.querySelector('ol');
    ol.classList.add('t-news');
    items.forEach(function (it) { ol.appendChild(newsTile(it)); });
    box.appendChild(row);
  }
  function hubRead(box, ch) {
    if (!ch) return;
    var sec = el('section', 'hub-sec hub-read card gl-scope');
    sec.appendChild(chapterRead(ch));
    // Phones (2026-11-17): the full read opens short, with the rest behind a
    // tap, so the page is not six screens long. CSS only clips it on phones.
    sec.classList.add('clip');
    var more = el('button', 'hub-read-more', 'Read the full story');
    more.type = 'button';
    more.addEventListener('click', function () { sec.classList.remove('clip'); more.remove(); });
    sec.appendChild(more);
    box.appendChild(sec);
  }

  function renderMarketDetail(box) {
    var code = fx.focus, ch = code && chapterFor(code);
    if (!ch) { box.hidden = true; box.textContent = ''; return false; }
    box.hidden = false;
    box.textContent = '';
    backLink(box);
    box.appendChild(hubHeader(code, ch.title, { lean: leanMark(code), read: firstSentences(ch.teaser || '', 2, 50) }));
    hubNewsRow(box, code, ch.title);
    hubRead(box, ch);
    return true;
  }

  function renderFxDetail(ranked, max) {
    var box = $('#fx-detail'), view = $('#view-fx');
    var pr = pairFromFocus(fx.focus);
    if (pr) {   // a pair's own page, e.g. #fx/EURUSD (demo, Rami 2026-12-12)
      if (view) view.classList.add('hub-on');
      box.hidden = false;
      box.textContent = '';
      renderPairDetail(box, pr);
      initStrips();
      updateStripNav();
      return;
    }
    var c = fxGet(fx.focus);
    var on = c ? true : renderMarketDetail(box);
    if (view) view.classList.toggle('hub-on', !!on);
    if (!c) { initStrips(); updateStripNav(); return; }
    box.hidden = false;
    box.textContent = '';
    backLink(box);
    var sc = fxScore(c), ch = chapterFor(c.ccy);

    // 1. Header: name, one plain line, the gauge (no board rank: Rami, 2026-11-09).
    var line = plainNote(c.summary) ? firstSentences(c.summary, 2, 45) : (ch ? firstSentences(ch.teaser || '', 2, 45) : '');
    box.appendChild(hubHeader(c.ccy, c.name, { read: line, score: sc, breakdown: scoreParts(c) }));

    // 2. Quick metrics.
    var mrow = hubRow('hub-metrics', 'At a glance');
    var mol = mrow.querySelector('ol');
    mol.classList.add('metrics');
    var bk = cal.banks[c.bank];
    if (bk) {
      var bx = null;
      if (bk.bias && BIAS[bk.bias]) {
        var B = BIAS[bk.bias];
        bx = el('span', 'mt-bias ' + B[1]);
        bx.appendChild(trendIcon(B[1]));
        bx.appendChild(document.createTextNode(B[0]));
      }
      var nm = bk.next_meeting && bk.next_meeting.start ? bk.next_meeting : null, dn = nm ? daysUntil(nm) : null;
      mol.appendChild(metricTile(bk.short || 'Central bank', bk.rate || '—',
        nm && dn != null ? 'Next decision ' + fmtMeeting(nm) + ', ' + inDays(dn) : 'Interest rate', null, bx));
    }
    var ev = eventsFor([c.ccy], 30)[0];
    if (ev) {
      var w = evWhen(ev);
      var cd = el('span', 'mt-val mono', w ? countdown(w - Date.now()) : 'Date to come');
      if (w) cd.setAttribute('data-ts', w.getTime());
      var t = metricTile('Next big event', '', ev.title + (w ? ' · ' + w.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''), '#calendar');
      var tv = t.querySelector('.mt-val');
      tv.parentNode.replaceChild(cd, tv);
      mol.appendChild(t);
    }
    var cm = cotMarket(c.ccy);
    if (cm && cm.hf) {
      var st = cotStance(cm.hf);
      mol.appendChild(metricTile('Hedge funds', st.text + ' ' + c.ccy, 'Their bets on the ' + c.ccy + ', from the weekly positioning report', '#positioning/' + c.ccy));
    }
    var ms = momFor(c.ccy);
    if (ms.recent.length) {
      mol.appendChild(metricTile('Data vs forecasts', ms.n.beat + ' beat · ' + ms.n.miss + ' missed',
        'The last ' + ms.recent.length + ' releases', null, momDots(ms.recent)));
    }
    var hist = fxHistory(c);
    if (hist.length > 1) {
      mol.appendChild(metricTile('Score trend', signed(hist[0].v) + ' → ' + signed(hist[hist.length - 1].v),
        'Over the last ' + hist.length + ' editions', null, sparkline(hist)));
    }
    box.appendChild(mrow);

    // 2b. Its basket of pairs, under At a glance (demo, Rami 2026-12-12): each opens the pair's page.
    var basket = basketRow(c);
    if (basket) box.appendChild(basket);

    // 3. News for this currency, right under At a glance (Rami, 2026-11-09).
    hubNewsRow(box, c.ccy, c.name);

    // 4. Its central bank (moved here from Drivers, 2026-11-09).
    var bs = bankSection(c);
    if (bs) box.appendChild(bs);

    // 5. What's moving it: every pillar (Rami, 2026-11-09: all seven, like the
    // Macro engine's By currency) — the ones moving it first, in engine order,
    // then the neutral ones after, each with its plain line.
    var mv = hubSection('What’s moving it', 'hub-pillars');
    var grid = el('ul', 'pillar-tiles');
    var moving = PILLARS.filter(function (k) { var d = (c.drivers || {})[k[0]]; return d && +d.score; });
    var still = PILLARS.filter(function (k) { return moving.indexOf(k) < 0; });
    moving.concat(still).forEach(function (k) {
      var d = (c.drivers || {})[k[0]], s2 = d ? +d.score || 0 : 0;
      var cls = s2 > 0 ? 'bull' : s2 < 0 ? 'bear' : 'mixed';
      var li = el('li', 'pt card ' + (s2 > 0 ? 'pos' : s2 < 0 ? 'neg' : 'zero'));
      var hd = el('div', 'pt-head');
      hd.appendChild(el('span', 'pt-name', k[1]));
      var tag = el('span', 'pt-tag ' + cls);
      tag.appendChild(trendIcon(cls));
      tag.appendChild(document.createTextNode(d && d.counted === false ? 'Not counted' : s2 > 0 ? 'Supports' : s2 < 0 ? 'Weighs' : 'Neutral'));
      hd.appendChild(tag);
      li.appendChild(hd);
      var dn2 = driverNote(d);
      var note = dn2 ? sentence(dn2.charAt(0).toUpperCase() + dn2.slice(1))
        : s2 > 0 ? 'Working in the ' + inName(c.name) + '’s favour this edition.'
        : s2 < 0 ? 'Working against the ' + inName(c.name) + ' this edition.'
        : 'Not pushing the ' + inName(c.name) + ' either way right now.';
      li.appendChild(el('p', 'pt-note', note));
      grid.appendChild(li);
    });
    mv.appendChild(grid);
    box.appendChild(mv);

    // 5b. The score over time (2026-11-17): how the evidence has shifted.
    var hs = scoreChart(fxHistory(c), c.name);
    if (hs) box.appendChild(hs);

    // 6. The full read.
    hubRead(box, ch);

    // 7. Pairs to watch: the strongest setups for each view, into the picker.
    var pw = hubSection('Pairs to watch', 'hub-pairs');
    var cols = el('div', 'pw-cols');
    [['bull', 'If you’re bullish on ' + c.ccy], ['bear', 'If you’re bearish on ' + c.ccy]].forEach(function (d) {
      var col = el('div', 'pw-col');
      col.appendChild(el('h3', 'pw-h', d[1]));
      var picks = fxPicks(d[0], c.ccy).filter(function (p) { return p.gap > 0; }).slice(0, 3);
      var ul = el('ul', 'pw-list');
      if (!picks.length) ul.appendChild(el('li', 'meta', 'No pair has an edge for this view today.'));
      picks.forEach(function (p) {
        var li = el('li');
        var a = el('a', 'pw-pair card');
        a.href = '#fx';
        a.setAttribute('data-express', d[0] + ':' + c.ccy);
        a.appendChild(el('span', 'pb-score mono', signed(p.gap)));
        var fl = el('span', 'pb-flags');
        p.pair.split('/').forEach(function (x) { fl.appendChild(flagEl(x)); });
        a.appendChild(fl);
        a.appendChild(el('span', 'pb-pair', p.pair));
        var up = p.action === 'Buy';
        var dp = el('span', 'pb-dir');
        dp.appendChild(trendIcon(up ? 'bull' : 'bear'));
        dp.appendChild(el('span', null, up ? 'Rises' : 'Falls'));
        a.appendChild(dp);
        li.appendChild(a);
        ul.appendChild(li);
      });
      col.appendChild(ul);
      cols.appendChild(col);
    });
    pw.appendChild(cols);
    pw.appendChild(el('p', 'meta', 'Evidence, not a call. Tap a pair to see it in the pair picker.'));
    box.appendChild(pw);

    initStrips();
    updateStripNav();
  }

  /* ---------------- currency pairs (demo, Rami 2026-12-12) ----------------
     Each currency page shows its basket: the seven pairs it trades in, as
     cards saying which side the evidence favours and by how much. A card
     opens the pair's own page (#fx/EURUSD): where the price is and one plain
     line on why, the two scores facing each other, the two or three drivers
     doing most of the work (each into its Learn page), and headlines from
     both sides. Light and scannable; evidence, not a call. */
  var mkt = { data: null, loading: false };
  function loadMarkets() {
    if (mkt.data || mkt.loading) return;
    mkt.loading = true;
    fetchJSON('data/markets.json').then(function (d) {
      mkt.data = d || { levels: [] };
      if (location.hash.indexOf('#fx/') === 0) renderFx();
    }).catch(function () { mkt.data = { levels: [] }; });
  }
  function pairLevel(base, quote) {
    var l = (mkt.data && mkt.data.levels) || [];
    for (var i = 0; i < l.length; i++) if (l[i] && l[i].id === base + quote) return l[i];
    return null;
  }
  function pairOf(a, b) {   // market quoting: the higher-priority currency is the base
    return PRIORITY.indexOf(a) < PRIORITY.indexOf(b) ? [a, b] : [b, a];
  }
  function pairFromFocus(f) {
    if (!/^[A-Z]{6}$/.test(f || '')) return null;
    var a = f.slice(0, 3), b = f.slice(3);
    if (a === b || !fxGet(a) || !fxGet(b)) return null;
    var p = pairOf(a, b);
    return { base: p[0], quote: p[1], code: p[0] + p[1], name: p[0] + '/' + p[1] };
  }
  function pairGap(base, quote) {
    return Math.round((fxScore(fxGet(base)) - fxScore(fxGet(quote))) * 10) / 10;
  }
  function pairPrice(lv) {
    if (!lv || lv.value == null || !isFinite(+lv.value)) return '';
    var v = +lv.value;
    return v >= 20 ? v.toFixed(2) : v.toFixed(4);
  }
  function pairChg(lv) {
    if (!lv || lv.chg_pct == null || !isFinite(+lv.chg_pct)) return null;
    return Math.round(+lv.chg_pct * 100) / 100;
  }
  function pairFlags(base, quote) {
    var f = el('span', 'pc-flags');
    f.appendChild(flagEl(base));
    f.appendChild(flagEl(quote));
    return f;
  }
  // Each driver's pull on the pair: the base's points minus the quote's.
  function pairDrivers(B, Q) {
    return PILLARS.map(function (k) {
      var db = (B.drivers || {})[k[0]], dq = (Q.drivers || {})[k[0]];
      if ((db && db.counted === false) || (dq && dq.counted === false)) return null;
      var vb = db ? +db.score || 0 : 0, vq = dq ? +dq.score || 0 : 0;
      return { id: k[0], name: k[1], db: db, dq: dq, vb: vb, vq: vq, diff: Math.round((vb - vq) * 10) / 10 };
    }).filter(function (x) { return x && x.diff; })
      .sort(function (a, b) { return Math.abs(b.diff) - Math.abs(a.diff); });
  }
  /* A currency's pairs against the other seven, biggest gap first. */
  function basketList(ccy) {
    var list = PRIORITY.filter(function (x) { return x !== ccy && fxGet(x); }).map(function (x) {
      var p = pairOf(ccy, x);
      return { base: p[0], quote: p[1], gap: pairGap(p[0], p[1]) };
    });
    list.sort(function (a, b) { return Math.abs(b.gap) - Math.abs(a.gap); });
    return list;
  }
  function gapClass(gap) { return Math.abs(gap) < 0.5 ? 'mixed' : gap > 0 ? 'bull' : 'bear'; }
  /* Today: under each strength gauge, that currency's three biggest pairs (demo, Rami 2026-12-12). */
  function gaugePairs(ccy) {
    var list = basketList(ccy);
    if (!list.length) return null;
    var ul = el('ul', 'gt-pairs');
    list.slice(0, 3).forEach(function (p) {
      var li = el('li');
      var a = el('a', 'gp-row');
      a.href = '#fx/' + p.base + p.quote;
      var cls = gapClass(p.gap);
      a.setAttribute('aria-label', p.base + '/' + p.quote + ': ' + (cls === 'mixed' ? 'about even'
        : (p.gap > 0 ? p.base : p.quote) + ' stronger by ' + Math.abs(p.gap).toFixed(1) + ' points'));
      a.appendChild(el('span', 'gp-name', p.base + '/' + p.quote));
      var g = el('span', 'gp-gap mono ' + cls);
      g.appendChild(trendIcon(cls));
      g.appendChild(document.createTextNode(Math.abs(p.gap).toFixed(1)));
      a.appendChild(g);
      li.appendChild(a);
      ul.appendChild(li);
    });
    var li = el('li');
    var more = el('a', 'gp-more', 'All ' + list.length + ' pairs →');
    more.href = '#fx/' + ccy;
    li.appendChild(more);
    ul.appendChild(li);
    return ul;
  }
  function basketRow(c) {
    loadMarkets();
    var list = basketList(c.ccy);
    if (!list.length) return null;
    var row = hubRow('hub-basket', c.ccy + ' pairs');
    var ol = row.querySelector('ol');
    list.forEach(function (p) {
      var li = el('li');
      var a = el('a', 'pair-card card');
      a.href = '#fx/' + p.base + p.quote;
      var top = el('span', 'pc-top');
      top.appendChild(pairFlags(p.base, p.quote));
      top.appendChild(el('b', null, p.base + '/' + p.quote));
      a.appendChild(top);
      var cls = Math.abs(p.gap) < 0.5 ? 'mixed' : p.gap > 0 ? 'bull' : 'bear';
      var g = el('span', 'pc-gap ' + cls);
      g.appendChild(trendIcon(cls));
      g.appendChild(document.createTextNode(Math.abs(p.gap).toFixed(1)));
      a.appendChild(g);
      a.appendChild(el('span', 'pc-lean', cls === 'mixed' ? 'About even' : (p.gap > 0 ? p.base : p.quote) + ' stronger'));
      var lv = pairLevel(p.base, p.quote), px = pairPrice(lv), ch = pairChg(lv);
      if (px) a.appendChild(el('span', 'pc-px', px + (ch != null ? '  ' + (ch > 0 ? '+' : ch < 0 ? '−' : '') + Math.abs(ch).toFixed(2) + '%' : '')));
      a.setAttribute('aria-label', p.base + '/' + p.quote + ': ' + (cls === 'mixed' ? 'the evidence is about even'
        : (p.gap > 0 ? p.base : p.quote) + ' stronger by ' + Math.abs(p.gap).toFixed(1) + ' points'));
      li.appendChild(a);
      ol.appendChild(li);
    });
    return row;
  }
  function renderPairDetail(box, p) {
    loadMarkets();
    var B = fxGet(p.base), Q = fxGet(p.quote);
    var sb = fxScore(B), sq = fxScore(Q), gap = pairGap(p.base, p.quote);
    var even = Math.abs(gap) < 0.5, strong = gap > 0 ? B : Q, weak = gap > 0 ? Q : B;
    var drv = pairDrivers(B, Q);
    var back = el('a', 'more hub-back', '← ' + B.name);
    back.href = '#fx/' + p.base;
    box.appendChild(back);

    // 1. Header: the pair, its price, and one plain line on why it's there.
    var head = el('header', 'hub-head card pair-head');
    var id = el('div', 'hh-id');
    var top = el('div', 'hh-name');
    top.appendChild(pairFlags(p.base, p.quote));
    top.appendChild(el('h1', 'display', p.name));
    id.appendChild(top);
    var lv = pairLevel(p.base, p.quote), px = pairPrice(lv), ch = pairChg(lv);
    if (px) {
      var pr = el('p', 'ph-price');
      pr.appendChild(el('span', 'ph-px mono', px));
      if (ch != null) pr.appendChild(el('span', 'ph-chg mono ' + (ch > 0 ? 'up' : ch < 0 ? 'dn' : ''),
        (ch > 0 ? '+' : ch < 0 ? '−' : '') + Math.abs(ch).toFixed(2) + '% on the day'));
      id.appendChild(pr);
    }
    var lead = drv.filter(function (d) { return even ? true : (gap > 0 ? d.diff > 0 : d.diff < 0); })[0];
    var why = even
      ? 'The evidence is about even between the ' + inName(B.name) + ' and the ' + inName(Q.name) + ', so it gives ' + p.name + ' no clear lean.'
      : 'The evidence favours the ' + inName(strong.name) + ' over the ' + inName(weak.name) + ' by ' + Math.abs(gap).toFixed(1) +
        ' points' + (lead ? ', mostly on ' + lead.name.toLowerCase() : '') + ', which leans ' + p.name + (gap > 0 ? ' higher.' : ' lower.');
    id.appendChild(el('p', 'hh-read', why));
    head.appendChild(id);
    box.appendChild(head);

    // 2. The two scores facing each other, so the gap is plain to see.
    var face = hubSection('The two sides', 'pair-face-sec');
    var card = el('div', 'card pair-face');
    var max = Math.max(4, Math.abs(sb), Math.abs(sq));
    [[B, sb], [Q, sq]].forEach(function (x) {
      var row = el('a', 'pf-row');
      row.href = '#fx/' + x[0].ccy;
      var nm = el('span', 'pf-name');
      nm.appendChild(flagEl(x[0].ccy));
      nm.appendChild(el('span', null, x[0].name));
      row.appendChild(nm);
      row.appendChild(diverging(x[1], max));
      row.appendChild(el('b', 'pf-score mono ' + (x[1] > 0 ? 'up' : x[1] < 0 ? 'dn' : ''), x[1] === 0 ? '0' : signed(x[1])));
      card.appendChild(row);
    });
    card.appendChild(el('p', 'pf-gap', even ? 'Gap: under half a point, about even.'
      : 'Gap: ' + Math.abs(gap).toFixed(1) + ' points in the ' + inName(strong.name) + '’s favour.'));
    face.appendChild(card);
    box.appendChild(face);

    // 3. What's driving it: the two or three drivers doing most of the work.
    var top3 = drv.slice(0, 3);
    if (top3.length) {
      var ds = hubSection('What’s driving it', 'pair-drv-sec');
      var ul = el('ul', 'pair-drv');
      top3.forEach(function (d) {
        var fav = d.diff > 0 ? B : Q, oth = d.diff > 0 ? Q : B;
        var dFav = d.diff > 0 ? d.db : d.dq, dOth = d.diff > 0 ? d.dq : d.db;
        var vFav = d.diff > 0 ? d.vb : d.vq;
        var note = vFav > 0 && driverNote(dFav) ? driverNote(dFav) : driverNote(dOth) || driverNote(dFav);
        var li = el('li');
        var a = el('a');
        a.href = driverHref(d.id);
        var hd = el('span', 'pd-head');
        hd.appendChild(el('span', 'pd-name', d.name));
        var tag = el('span', 'pt-tag mixed');
        tag.appendChild(flagEl(fav.ccy));
        tag.appendChild(document.createTextNode('Favours ' + fav.ccy));
        hd.appendChild(tag);
        a.appendChild(hd);
        if (note) a.appendChild(el('span', 'pd-note', sentence(note.charAt(0).toUpperCase() + note.slice(1))));
        a.appendChild(el('span', 'pd-more', 'More on ' + d.name.toLowerCase() + ' →'));
        li.appendChild(a);
        ul.appendChild(li);
      });
      ds.appendChild(ul);
      box.appendChild(ds);
    }

    // 4. Headlines from both sides: stories touching both first.
    var items = ((news.data && news.data.items) || []).filter(function (it) {
      return it && it.headline && (it.ts || it.date) && (newsTouches(it, p.base) || newsTouches(it, p.quote));
    });
    items.sort(function (a, b) {
      var ab = (newsTouches(a, p.base) && newsTouches(a, p.quote)) ? 1 : 0, bb = (newsTouches(b, p.base) && newsTouches(b, p.quote)) ? 1 : 0;
      return (bb - ab) || (newsTime(b) - newsTime(a));
    });
    if (items.length) {
      var nr = hubRow('pair-news', p.name + ' in the news', ['All news →', '#news']);
      var nol = nr.querySelector('ol');
      nol.classList.add('t-news');
      items.slice(0, 8).forEach(function (it) { nol.appendChild(newsTile(it)); });
      box.appendChild(nr);
    }
    box.appendChild(el('p', 'meta pair-foot', 'Evidence, not a call. Scores are from the latest edition' + (px ? '; the price is from its close.' : '.')));
  }

  /* Score trend over editions; needs at least two points to draw. */
  function sparkline(h) {
    var wrap = el('div', 'spark');
    if (h.length < 2) {
      wrap.appendChild(el('p', 'meta', 'Trend builds from the next edition — one point so far (' + signed(h[0].v) + ').'));
      return wrap;
    }
    var W = 260, H = 64, pad = 6, lo = -4, hi = 4;
    h.forEach(function (p) { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v); });
    var xs = function (i) { return pad + i * (W - 2 * pad) / (h.length - 1); };
    var ys = function (v) { return pad + (hi - v) * (H - 2 * pad) / (hi - lo); };
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'spark-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Score trend: ' + h.map(function (p) { return p.date + ' ' + signed(p.v); }).join(', '));
    var zero = document.createElementNS(NS, 'line');
    zero.setAttribute('x1', pad); zero.setAttribute('x2', W - pad);
    zero.setAttribute('y1', ys(0)); zero.setAttribute('y2', ys(0));
    zero.setAttribute('class', 'spark-zero');
    svg.appendChild(zero);
    var line = document.createElementNS(NS, 'polyline');
    line.setAttribute('points', h.map(function (p, i) { return xs(i) + ',' + ys(p.v); }).join(' '));
    line.setAttribute('class', 'spark-line');
    svg.appendChild(line);
    h.forEach(function (p, i) {
      var g = document.createElementNS(NS, 'circle');
      g.setAttribute('cx', xs(i)); g.setAttribute('cy', ys(p.v));
      g.setAttribute('r', i === h.length - 1 ? 4 : 8);
      g.setAttribute('class', i === h.length - 1 ? 'spark-end' : 'spark-hit');
      var tt = document.createElementNS(NS, 'title');
      tt.textContent = p.date + ': ' + signed(p.v);
      g.appendChild(tt);
      svg.appendChild(g);
    });
    wrap.appendChild(svg);
    var first = h[0], last = h[h.length - 1];
    wrap.appendChild(el('p', 'meta', h.length + ' editions · ' + signed(first.v) + ' → ' + signed(last.v)));
    return wrap;
  }

  /* ---------------- Flash (data/latest.json) ----------------
     Bullets prefixed "Numbers:", "Meaning:", "FX:" are split into labelled
     parts. The FX line shows by default; the rest sits behind "Full detail". */
  function splitBullet(b) {
    var m = /^\s*(Numbers|Meaning|FX)\s*:\s*/i.exec(b);
    return m ? { key: m[1].toLowerCase(), text: b.slice(m[0].length) } : { key: null, text: b };
  }

  var COOL_AFTER = 24 * 3600 * 1000;

  /* <time> showing "2h ago"; the exact time is in the tooltip. Kept current
     by tickRelTimes() so an open tab doesn't go stale. */
  /* The publisher behind a source label: "Reuters (via Yahoo Finance)",
     "Al-Monitor (Reuters)" and "FXStreet / Reuters" are all Reuters. */
  function srcKey(src) {
    var t = String(src || '').trim();
    var wire = /\b(Reuters|AFP|Bloomberg)\b/.exec(t) || /(^|[\s(\/])(AP)(?=$|[\s)\/])/.exec(t);
    if (wire) return wire[2] || wire[1];
    t = t.replace(/\s*\((via|citing)\b[^)]*\)/i, '').trim();
    return /^investinglive$/i.test(t) ? 'investingLive' : t;
  }
  function relTimeEl(iso) {
    var t = el('time', 'mono rel', relTime(iso));
    t.dateTime = iso;
    t.title = fmtDateTime(iso, true);
    return t;
  }
  function tickRelTimes() {
    Array.prototype.forEach.call(document.querySelectorAll('time.rel'), function (t) {
      t.textContent = relTime(t.dateTime);
    });
  }

  /* Group wire items into threads (same `thread` id = one developing
     story); items without a thread stand alone. Newest thread first. */
  var wireThreads = [];
  function buildThreads(items) {
    var map = {}, out = [];
    items.forEach(function (it, i) {
      var key = it.thread || ('solo-' + i);
      if (!map[key]) { map[key] = { id: key, items: [] }; out.push(map[key]); }
      map[key].items.push(it);
    });
    out.forEach(function (t) {
      t.items.sort(function (a, b) { return new Date(b.ts) - new Date(a.ts); });
      t.latest = t.items[0];
      t.first = t.items[t.items.length - 1];
      var cc = [];
      t.items.forEach(function (it) {
        (it.ccy || []).forEach(function (c) { if (cc.indexOf(c) < 0) cc.push(c); });
      });
      t.ccy = cc;
      t.pillar = t.latest.pillar || null;
      t.next = t.latest.next || null;
    });
    return out.sort(function (a, b) { return new Date(b.latest.ts) - new Date(a.latest.ts); });
  }

  function pillarName(id) {
    for (var i = 0; i < PILLARS.length; i++) if (PILLARS[i][0] === id) return PILLARS[i][1];
    return id;
  }

  function fxPart(it) {
    var parts = (it.bullets || []).map(splitBullet);
    var f = parts.filter(function (p) { return p.key === 'fx'; })[0];
    return { fx: f, rest: parts.filter(function (p) { return p !== f; }) };
  }

  function detailBlock(rest, label) {
    var det = el('details', 'more-detail');
    det.appendChild(el('summary', null, label || 'Full detail'));
    rest.forEach(function (p) {
      var para = el('p');
      if (p.key) para.appendChild(el('span', 'lbl', p.key === 'numbers' ? 'Numbers' : p.key === 'fx' ? 'FX' : 'Meaning'));
      para.appendChild(document.createTextNode(p.text));
      det.appendChild(para);
    });
    return det;
  }

  /* Which News filter chips a developing thread answers to: its currency
     tags, plus Oil / Gold when the story is about them. */
  var DEV_OIL = /\b(oil|crude|brent|wti|opec|hormuz|tanker|refiner|lng)\b/i, DEV_GOLD = /\bgold\b/i;
  function devMarkets(t) {
    var m = t.ccy.slice(), txt = t.items.map(function (it) { return it.headline || ''; }).join(' ');
    if (t.pillar === 'tot' || DEV_OIL.test(txt)) m.push('OIL');
    if (DEV_GOLD.test(txt)) m.push('XAU');
    return m;
  }
  /* Apply the News market filter to the Developing strip. */
  function filterDev() {
    var box = $('#latest-items');
    if (!box) return;
    var c = news.ccy, shown = 0, shownEarlier = 0;
    Array.prototype.forEach.call(box.querySelectorAll('.thread'), function (w) {
      var ok = !c || (' ' + w.getAttribute('data-mkts') + ' ').indexOf(' ' + c + ' ') >= 0;
      w.hidden = !ok;
      // The first visible live thread spans the row.
      w.classList.toggle('dev-lead', ok && !shown && !w.closest('.dev-earlier'));
      if (ok) { if (w.closest('.dev-earlier')) shownEarlier++; else shown++; }
    });
    var ear = box.querySelector('.dev-earlier');
    if (ear) {
      ear.hidden = !shownEarlier;
      var sm = ear.querySelector('summary');
      if (sm) sm.textContent = 'Earlier stories \u00b7 ' + shownEarlier + ' cooling';
    }
    var empty = $('#dev-empty');
    if (empty) {
      empty.hidden = shown > 0;
      empty.textContent = c ? 'Nothing developing on ' + mktName(c) + ' in the last 24 hours.' : 'Nothing developing in the last 24 hours.';
    }
  }

  function renderWire(d) {
    var box = $('#latest-items');
    var items = (d.items || []).slice();
    focus.wire = items;
    if (focus.data) renderFocus();
    // Rami, 2026-10-18: the Developing strip is gone from the site; latest.json
    // still feeds Focus Mode's live blog, so only the data hand-off above runs.
    if (!box) { wireThreads = buildThreads(items); return; }
    box.textContent = '';
    if (!items.length) {
      box.appendChild(el('p', 'meta', 'Nothing developing right now.'));
      return;
    }
    var threads = buildThreads(items);
    wireThreads = threads;
    // Live threads (an update in the last 24h) lead; cooling ones fold away.
    var liveN = threads.filter(function (t) { return Date.now() - new Date(t.latest.ts).getTime() <= COOL_AFTER; }).length;
    var badge = $('#wire-count');
    if (badge) { badge.textContent = liveN; badge.hidden = !liveN; }
    var earlier = el('details', 'dev-earlier');
    var earlierN = 0;

    threads.forEach(function (t, i) {
      var it = t.latest, n = t.items.length;
      // No update in 24h: the thread is cooling — dimmed, no live pill. It
      // phases out when Hercules prunes it (72h after its last update).
      var cooling = Date.now() - new Date(it.ts).getTime() > COOL_AFTER;
      var w = el('article', 'card wire-item thread gl-scope' + (i === 0 && !cooling ? ' latest' : '') +
        (cooling ? ' cooling' : ''));
      w.id = 'thread-' + t.id;
      w.setAttribute('data-mkts', devMarkets(t).join(' '));

      // Meta: live status, update count, time span
      var meta = el('div', 'wire-meta');
      if (!cooling) {
        if (i === 0) meta.appendChild(el('span', 'live-pill', n > 1 ? 'Developing' : 'Latest'));
        else if (n > 1) meta.appendChild(el('span', 'thread-pill', 'Developing'));
      }
      meta.appendChild(relTimeEl(it.ts));
      if (n > 1) meta.appendChild(el('span', null, '· ' + n + ' updates since ' + fmtDateTime(t.first.ts)));
      w.appendChild(meta);

      var h = el('h3', 'wire-headline');
      var hu = safeUrl(it.url);
      if (hu) h.appendChild(extLink(it.headline, hu)); else h.textContent = it.headline;
      w.appendChild(h);

      // Tags: affected currencies (→ currency page) and pillar (→ engine)
      if (t.ccy.length || t.pillar) {
        var tags = el('div', 'wire-tags');
        t.ccy.forEach(function (c) {
          var a = el('a', 'tag ccy mono');
          a.appendChild(flagEl(c));
          a.appendChild(document.createTextNode(c));
          a.href = '#fx/' + c;
          a.title = c + ' on the strength board';
          tags.appendChild(a);
        });
        if (t.pillar) {
          var pa = el('a', 'tag pillar', pillarName(t.pillar));
          pa.href = '#learn';
          tags.appendChild(pa);
        }
        w.appendChild(tags);
      }

      var parts = fxPart(it);
      if (parts.fx) {
        var fx = el('div', 'fx-callout small');
        fx.appendChild(el('span', 'callout-lbl', 'FX'));
        fx.appendChild(el('p', null, parts.fx.text));
        w.appendChild(fx);
      }
      if (t.next) {
        var nx = el('div', 'wire-next');
        nx.appendChild(el('span', 'callout-lbl', 'What’s next'));
        var nt = t.next.replace(/^Next:\s*/i, '');
        nx.appendChild(el('p', null, nt.charAt(0).toUpperCase() + nt.slice(1)));
        w.appendChild(nx);
      }
      if (parts.rest.length) w.appendChild(detailBlock(parts.rest));
      w.appendChild(sourceChips(it.sources || []));

      // The arc: earlier updates in this thread, newest first
      if (n > 1) {
        var arc = el('details', 'thread-arc');
        arc.appendChild(el('summary', null, 'How it developed \u00b7 ' + n + ' updates'));
        var ol = el('ol', 'arc');
        t.items.forEach(function (u, k) {
          var li = el('li', k === 0 ? 'now' : null);
          li.appendChild(relTimeEl(u.ts));
          var body = el('div', 'arc-body');
          body.appendChild(el('p', 'arc-hl', u.headline));
          if (k > 0) {
            var pp = fxPart(u);
            if (pp.fx) body.appendChild(el('p', 'arc-fx', 'FX: ' + pp.fx.text));
            var rest = pp.rest;
            if (rest.length || (u.sources || []).length) {
              var det = detailBlock(rest, 'Detail');
              if ((u.sources || []).length) det.appendChild(sourceChips(u.sources));
              body.appendChild(det);
            }
          } else {
            body.appendChild(el('p', 'arc-fx meta', 'Latest — above'));
          }
          li.appendChild(body);
          ol.appendChild(li);
        });
        arc.appendChild(ol);
        w.appendChild(arc);
      }
      if (cooling) { earlier.appendChild(w); earlierN++; } else box.appendChild(w);
    });
    if (earlierN) {
      earlier.insertBefore(el('summary', null, 'Earlier stories'), earlier.firstChild);
      box.appendChild(earlier);
    }
    filterDev();

    renderFx();
  }

  /* ---------------- News (data/news.json, Claude's job) ----------------
     Every headline that matters for FX, read for you: picture, source, time,
     what it does to each currency it touches (headline pressure — evidence,
     not a call), a one-line summary, and on tap the four beats plus a link
     out to the publisher. Repeat headlines on one storyline (same `story`)
     fold into one card with "Earlier on this story". Picking a market
     filters the grid and shows that market's news read (`narratives`). */
  var NEWS_MKTS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'XAU', 'OIL'];
  var NEWS_NAMES = { XAU: 'Gold', OIL: 'Oil' };
  var NEWS_LEAN = {
    bullish: { cls: 'bull', arrow: '▲', word: 'Bullish' },
    bearish: { cls: 'bear', arrow: '▼', word: 'Bearish' },
    mixed:   { cls: 'mixed', arrow: '◆', word: 'Mixed' }
  };
  var NEWS_STRENGTH = { 1: 'mild', 2: 'clear', 3: 'strong' };
  var NEWS_BEATS = [['was', 'What this was'], ['happened', 'What happened'],
    ['means', 'What it means'], ['fx', 'For the currency']];
  /* Rami, 2026-10-26: News always opens on By impact; Latest is a per-visit
     choice, not remembered. */
  var news = { data: null, ccy: '', src: '', sort: 'impact', more: {}, article: '', listHash: '', listY: 0 };
  /* Impact ranking (Rami, 2026-10-18): strongest push on any market first,
     then how many markets it clearly moves, then newest. */
  function newsImpact(it) {
    var imp = (it.impact || []).filter(function (x) { return x && x.ccy; });
    var top = 0, clear = 0;
    imp.forEach(function (x) { var st = +x.strength || 1; if (st > top) top = st; if (st >= 2) clear++; });
    return top * 10 + Math.min(clear, 9);
  }

  function mktName(c) { return NEWS_NAMES[c] || c; }
  /* Country flag (or a gold / oil icon) beside a market code. Local SVGs in
     assets/flags — emoji flags don't render on Windows. */
  var FLAG_FILE = { USD: 'us', EUR: 'eu', GBP: 'gb', JPY: 'jp', CHF: 'ch', CAD: 'ca', AUD: 'au', NZD: 'nz', XAU: 'xau', OIL: 'oil' };
  function flagEl(c) {
    var f = FLAG_FILE[c];
    if (!f) return document.createTextNode('');
    var i = document.createElement('img');
    i.className = 'flag';
    i.src = 'assets/flags/' + f + '.svg';
    i.alt = '';
    i.width = 16; i.height = 12;
    i.decoding = 'async';
    return i;
  }
  /* Items carry `ts` (exact) or, when the publisher shows no time, `date`
     (YYYY-MM-DD, sorted as midday UTC and shown as the date). */
  function newsTime(it) { return new Date(it.ts || (it.date + 'T12:00:00Z')).getTime() || 0; }
  function newsWhenEl(it) {
    if (it.ts) return relTimeEl(it.ts);
    var d = new Date(it.date + 'T12:00:00Z');
    return el('span', 'mono', isFinite(d) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : it.date);
  }

  function initNews() {
    // Leaving the News list for a story: remember where it was, so "← News"
    // and the back button land in the same place.
    document.addEventListener('click', function (e) {
      var a = e.target.closest('a[href^="#article/"]');
      if (!a || $('#view-news').hidden) return;
      news.listHash = location.hash || '#news';
      news.listY = window.pageYOffset;
    }, true);
    var row = $('#news-mkts');
    if (row) {
      [''].concat(NEWS_MKTS).forEach(function (c) {
        var b = el('button', 'fchip ccy');
        b.type = 'button';
        b.setAttribute('data-mkt', c);
        if (c) b.appendChild(flagEl(c));
        b.appendChild(el('span', null, c ? mktName(c) : 'All'));
        row.appendChild(b);
      });
      row.addEventListener('click', function (e) {
        var b = e.target.closest('[data-mkt]');
        if (!b) return;
        var c = b.getAttribute('data-mkt');
        if (c === news.ccy) c = '';               // tap again = back to all
        history.replaceState(null, '', c ? '#news/' + c : '#news');
        news.ccy = c;
        renderNews();
      });
    }
    var srcSel = $('#news-src');
    if (srcSel) srcSel.addEventListener('change', function () {
      news.src = srcSel.value;
      renderNews();
    });
    var sortBox = $('#news-sort');
    if (sortBox) sortBox.addEventListener('click', function (e) {
      var b = e.target.closest('[data-sort]');
      if (!b) return;
      news.sort = b.getAttribute('data-sort');
      renderNews();
    });
    var grid = $('#news-grid');
    if (grid) grid.addEventListener('click', function (e) {
      var mb = e.target.closest('[data-news-more]');
      if (mb) { var gk = mb.getAttribute('data-news-more'); news.more[gk] = !news.more[gk]; renderNews(); return; }
      // A story opens on its own page (Rami, 2026-11-09), from anywhere on its card.
      if (e.target.closest('a, button, select')) return;
      var card = e.target.closest('.news-card');
      var go = card && card.querySelector('a.news-hl-link');
      if (go) { news.listHash = location.hash || '#news'; news.listY = window.pageYOffset; location.hash = go.getAttribute('href'); }
    });
  }

  /* Grouping (Rami, 2026-10-28): breaks between headlines so the feed
     doesn't run together. By impact: hero, then Trending (the 2-3 busiest
     storylines), then macro categories, busiest first. Latest: hero, then
     Today / Yesterday / date. Each headline shows once; groups over 6 rows
     fold behind "Show N more". */
  var NEWS_CATS = [
    ['banks', 'Central banks', ['policy']],
    ['energy', 'Energy & commodities', ['commodities', 'tot']],
    ['risk', 'Risk & geopolitics', ['risk']],
    ['growth', 'Growth & data', ['growth']],
    ['inflation', 'Inflation', ['inflation']],
    ['fiscal', 'Fiscal & government', ['fiscal']],
    ['other', 'More headlines', []]
  ];
  var NEWS_GROUP_MAX = 6;
  function newsCat(it) {
    for (var i = 0; i < NEWS_CATS.length - 1; i++) if (NEWS_CATS[i][2].indexOf(it.pillar) >= 0) return NEWS_CATS[i];
    return NEWS_CATS[NEWS_CATS.length - 1];
  }
  function newsDayKey(it) {
    var d = new Date(newsTime(it));
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function newsDayLabel(it) {
    var d = new Date(newsTime(it)), now = new Date();
    var y = new Date(now); y.setDate(now.getDate() - 1);
    var k = newsDayKey(it);
    if (k === newsDayKey({ ts: now.toISOString() })) return 'Today';
    if (k === newsDayKey({ ts: y.toISOString() })) return 'Yesterday';
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  }
  function newsGroupHead(key, kind, title, count) {
    var h = el('div', 'news-group-head ' + kind);
    if (kind === 'trend') {
      var tg = el('span', 'ng-tag');
      tg.appendChild(el('i', 'ng-dot'));
      tg.appendChild(document.createTextNode('Trending'));
      h.appendChild(tg);
    }
    var t = el('h3', 'ng-title', title);
    h.appendChild(t);
    h.appendChild(el('span', 'ng-count meta', count + (count === 1 ? ' headline' : ' headlines')));
    h.setAttribute('data-group', key);
    return h;
  }
  function newsLayout(stories) {
    var out = [{ s: stories[0], hero: true }], rest = stories.slice(1), groups = [];
    if (news.sort === 'latest') {
      var byDay = {};
      rest.forEach(function (s) {
        var k = newsDayKey(s.lead);
        if (!byDay[k]) { byDay[k] = { key: 'day-' + k, kind: 'day', title: newsDayLabel(s.lead), items: [] }; groups.push(byDay[k]); }
        byDay[k].items.push(s);
      });
    } else {
      // Trending: storylines with 3+ headlines in the current view, busiest first (max 3).
      var count = {}, peak = {};
      stories.forEach(function (s) {
        var t = s.lead.story_title; if (!t) return;
        count[t] = (count[t] || 0) + 1;
        peak[t] = Math.max(peak[t] || 0, newsImpact(s.lead));
      });
      var hot = Object.keys(count).filter(function (t) { return count[t] >= 3; })
        .sort(function (a, b) { return (count[b] - count[a]) || (peak[b] - peak[a]); }).slice(0, 3);
      var used = {};
      hot.forEach(function (t) {
        var g = { key: 'trend-' + slugId(t), kind: 'trend', title: t, items: [] };
        rest.forEach(function (s) { if (s.lead.story_title === t) { g.items.push(s); used[s.id] = true; } });
        if (g.items.length) groups.push(g);
      });
      var cats = {}, catList = [];
      rest.forEach(function (s) {
        if (used[s.id]) return;
        var c = newsCat(s.lead);
        if (!cats[c[0]]) { cats[c[0]] = { key: 'cat-' + c[0], kind: 'cat', title: c[1], items: [], peak: 0, other: c[0] === 'other' }; catList.push(cats[c[0]]); }
        cats[c[0]].items.push(s);
        cats[c[0]].peak = Math.max(cats[c[0]].peak, newsImpact(s.lead));
      });
      catList.sort(function (a, b) { return (a.other - b.other) || (b.peak - a.peak) || (b.items.length - a.items.length); });
      groups = groups.concat(catList);
    }
    groups.forEach(function (g) {
      out.push({ node: newsGroupHead(g.key, g.kind, g.title, g.items.length) });
      var showAll = !!news.more[g.key];
      g.items.forEach(function (s, i) {
        // An opened headline stays visible even inside a folded group.
        if (showAll || i < NEWS_GROUP_MAX) out.push({ s: s });
      });
      var hidden = g.items.length - NEWS_GROUP_MAX;
      if (hidden > 0) {
        var b = el('button', 'news-more-btn', showAll ? 'Show fewer' : 'Show ' + hidden + ' more');
        b.type = 'button';
        b.setAttribute('data-news-more', g.key);
        b.setAttribute('aria-expanded', showAll ? 'true' : 'false');
        out.push({ node: b });
      }
    });
    return out;
  }

  function newsPhone() { return window.matchMedia && window.matchMedia('(max-width: 640px)').matches; }

  /* Group by storyline; newest item leads; storylines sort by their newest. */
  function newsStories(items) {
    var map = {}, out = [];
    items.forEach(function (it, i) {
      // Rami, 2026-10-18: every article gets its own card (no folding).
      var key = it.id || it.url || ('n' + i);
      if (!map[key]) { map[key] = { id: slugId(key), title: it.story_title || null, items: [] }; out.push(map[key]); }
      map[key].items.push(it);
      if (!map[key].title && it.story_title) map[key].title = it.story_title;
    });
    out.forEach(function (s) {
      s.items.sort(function (a, b) { return newsTime(b) - newsTime(a); });
      s.lead = s.items[0];
    });
    return out.sort(function (a, b) { return newsTime(b.lead) - newsTime(a.lead); });
  }

  function newsTouches(it, c) {
    return (it.impact || []).some(function (x) { return x && x.ccy === c; });
  }

  /* A tiny trend line: rising (bullish, green), falling (bearish, red),
     choppy (mixed, gold). Rami, 2026-10-18: colour + line, no words. */
  var TREND_PATHS = { bull: 'M1 9 L5 5.5 L8 7 L15 1.5', bear: 'M1 1.5 L5 5 L8 3.5 L15 9', mixed: 'M1 6 L4.5 3 L8 7 L11.5 4 L15 6' };
  function trendIcon(cls) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 10');
    svg.setAttribute('class', 'trend-ico');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', TREND_PATHS[cls] || TREND_PATHS.mixed);
    svg.appendChild(path);
    return svg;
  }
  function biasTag(x) {
    var L = NEWS_LEAN[x.dir] || NEWS_LEAN.mixed;
    var t = el('span', 'bias-tag ' + L.cls);
    t.appendChild(trendIcon(L.cls));
    t.appendChild(flagEl(x.ccy));
    t.appendChild(el('span', 'mono', mktName(x.ccy)));
    t.appendChild(el('span', 'sr-only', ' ' + L.word.toLowerCase()));
    t.title = L.word + ' for ' + mktName(x.ccy) + ' — headline pressure, not a call';
    return t;
  }

  /* Publisher preview image when we have one; otherwise (or if it fails to
     load) a generated tile: the market it moves most, and the pillar. */
  function newsFigure(it) {
    var fig = el('div', 'news-fig');
    var main = (it.impact || [])[0];
    function fallback() {
      fig.textContent = '';
      // No photo: a line drawing chosen from what the story is about (Rami,
      // 2026-11-17: not the currency's name in big letters).
      var kind = newsArtKind(it);
      fig.className = 'news-fig fallback art' + (main ? ' ' + ((NEWS_LEAN[main.dir] || NEWS_LEAN.mixed).cls) : '');
      fig.appendChild(newsArt(kind));
      fig.appendChild(el('span', 'nf-topic', NEWS_ART[kind].label));
    }
    var src = safeUrl(it.image);
    if (!src) { fallback(); return fig; }
    var img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', fallback);
    img.src = src;
    fig.appendChild(img);
    return fig;
  }

  /* Line drawings for stories with no photo. Each is a few strokes on a
     120×80 canvas, drawn in the brand colour, so they sit together as a set. */
  var NEWS_ART = {
    bank: { label: 'Central banks', d: ['M24 30 L60 12 L96 30 Z', 'M34 36 V58', 'M47 36 V58', 'M60 36 V58', 'M73 36 V58', 'M86 36 V58', 'M24 62 H96', 'M18 68 H102'], c: [[60, 23, 3]] },
    growth: { label: 'Growth', d: ['M22 12 V66 H102', 'M32 66 V48 H42 V66', 'M48 66 V40 H58 V66', 'M64 66 V32 H74 V66', 'M80 66 V24 H90 V66', 'M30 38 L50 28 L64 22 L92 10', 'M83 10 H92 V19'] },
    inflation: { label: 'Prices', d: ['M28 18 H60 L94 44 L66 70 L28 44 Z', 'M74 40 L60 58'], c: [[40, 30, 4], [61, 43, 3.5], [73, 55, 3.5]] },
    oil: { label: 'Oil', d: ['M60 10 C60 10 38 38 38 52 A22 22 0 0 0 82 52 C82 38 60 10 60 10 Z', 'M49 53 A11 11 0 0 0 60 64'] },
    gold: { label: 'Gold', d: ['M14 68 L22 50 H52 L60 68 Z', 'M60 68 L68 50 H98 L106 68 Z', 'M37 48 L45 30 H75 L83 48 Z', 'M50 20 L53 14', 'M60 18 V11', 'M70 20 L67 14'] },
    world: { label: 'World', d: ['M32 40 H88', 'M36 26 Q60 34 84 26', 'M36 54 Q60 46 84 54', 'M60 12 C44 24 44 56 60 68', 'M60 12 C76 24 76 56 60 68'], c: [[60, 40, 28]] },
    trade: { label: 'Trade', d: ['M18 52 H102 L92 66 H28 Z', 'M34 38 H48 V50 H34 Z', 'M50 38 H64 V50 H50 Z', 'M66 38 H80 V50 H66 Z', 'M42 24 H56 V36 H42 Z', 'M58 24 H72 V36 H58 Z', 'M12 74 q6 -4 12 0 t12 0 t12 0 t12 0 t12 0 t12 0 t12 0 t12 0'] },
    government: { label: 'Government', d: ['M26 62 H94', 'M34 62 V44 H86 V62', 'M40 44 A20 20 0 0 1 80 44', 'M57 24 V15 H63 V24', 'M46 48 V62', 'M54 48 V62', 'M66 48 V62', 'M74 48 V62', 'M20 68 H100'] },
    markets: { label: 'Markets', d: ['M30 20 V62', 'M25 30 H35 V48 H25 Z', 'M50 14 V54', 'M45 24 H55 V42 H45 Z', 'M70 28 V68', 'M65 38 H75 V58 H65 Z', 'M90 10 V46', 'M85 18 H95 V38 H85 Z'] }
  };
  function newsArtKind(it) {
    var t = ((it.headline || '') + ' ' + (it.story_title || '')).toLowerCase();
    if (/\b(oil|crude|opec|brent|tanker|barrel)/.test(t)) return 'oil';
    if (/\b(gold|silver|bullion)\b/.test(t)) return 'gold';
    if (/\b(inflation|cpi|ppi|prices?)\b/.test(t)) return 'inflation';
    if (/\b(stocks?|shares|equit|nasdaq|dow|s&p|wall street|futures)/.test(t)) return 'markets';
    if (/\b(fed|ecb|boe|boj|rba|rbnz|snb|boc|central bank|rate|hike|governor)/.test(t) || /\bbank of\b/.test(t)) return 'bank';
    if (/\b(tariff|trade|exports?|imports?|shipping|china)/.test(t)) return 'trade';
    if (/\b(war|strike|attack|missile|military|sanction|iran|israel|ukraine|russia|minister|talks|troops|forces)/.test(t)) return 'world';
    if (/\b(budget|deficit|debt|congress|parliament|election|treasury|tax)/.test(t)) return 'government';
    if (/\b(jobs?|payrolls?|unemployment|wages?|hiring|gdp|output|manufacturing|production|sales|pmi|survey)/.test(t)) return 'growth';
    return { policy: 'bank', rates: 'bank', growth: 'growth', inflation: 'inflation', commodities: 'oil', fiscal: 'government', risk: 'world' }[it.pillar] || 'world';
  }
  function newsArt(kind) {
    var NS = 'http://www.w3.org/2000/svg', a = NEWS_ART[kind] || NEWS_ART.world;
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 120 80');
    svg.setAttribute('class', 'nf-art');
    svg.setAttribute('aria-hidden', 'true');
    (a.d || []).forEach(function (d) { var p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.appendChild(p); });
    (a.c || []).forEach(function (c) { var o = document.createElementNS(NS, 'circle'); o.setAttribute('cx', c[0]); o.setAttribute('cy', c[1]); o.setAttribute('r', c[2]); svg.appendChild(o); });
    return svg;
  }

  function renderNews() {
    var grid = $('#news-grid');
    if (!grid || !news.data) return;
    var all = (news.data.items || []).filter(function (it) { return it && it.headline && (it.ts || it.date); });

    // Market chips: pressed state; markets with no stories are dimmed.
    var stAll = newsStories(all);
    Array.prototype.forEach.call(document.querySelectorAll('#news-mkts [data-mkt]'), function (b) {
      var c = b.getAttribute('data-mkt');
      b.setAttribute('aria-pressed', c === news.ccy ? 'true' : 'false');
      var n = c ? stAll.filter(function (s) { return s.items.some(function (it) { return newsTouches(it, c); }); }).length : stAll.length;
      b.classList.toggle('empty', !n);
    });

    // Source chips (only worth showing with 2+ publishers).
    // One entry per publisher (2026-11-16): a wire story carried by another
    // site files under the wire, and spelling differences fold together. The
    // card itself still names exactly where the story was read.
    var srcs = [], seenSrc = {};
    all.forEach(function (it) {
      var k = srcKey(it.source);
      if (k && !seenSrc[k.toLowerCase()]) { seenSrc[k.toLowerCase()] = 1; srcs.push(k); }
    });
    srcs.sort(function (a, b) { return a.toLowerCase() < b.toLowerCase() ? -1 : 1; });
    if (news.src && srcs.indexOf(news.src) < 0) news.src = '';
    var srcSel = $('#news-src');
    if (srcSel) {
      srcSel.textContent = '';
      [''].concat(srcs).forEach(function (s) {
        var o = el('option', null, s || 'All sources');
        o.value = s;
        srcSel.appendChild(o);
      });
      srcSel.value = news.src;
      srcSel.parentNode.hidden = srcs.length < 2;
      srcSel.parentNode.classList.toggle('on', !!news.src);   // lit when a source is picked
      srcSel.parentNode.title = news.src ? 'Source: ' + news.src : 'Filter by source';
    }

    // The news read for the picked market.
    var nb = $('#news-read');
    nb.textContent = '';
    var nr = news.ccy && news.data.narratives && news.data.narratives[news.ccy];
    nb.hidden = !nr || !nr.text;
    if (!nb.hidden) {
      var head = el('div', 'nr-head');
      var kk = el('span', 'kicker nr-kicker');
      kk.appendChild(flagEl(news.ccy));
      kk.appendChild(document.createTextNode(mktName(news.ccy) + ' · the news read'));
      head.appendChild(kk);
      var L = NEWS_LEAN[nr.lean];
      if (L) {
        var pill = el('span', 'bias-pill ' + L.cls);
        pill.appendChild(trendIcon(L.cls));
        pill.appendChild(el('span', 'sr-only', L.word + ' lean'));
        pill.title = 'Headlines lean ' + L.word.toLowerCase() + ' — evidence, not a call';
        head.appendChild(pill);
      }
      nb.appendChild(head);
      nb.appendChild(el('p', 'nr-text', nr.text));
      var foot = el('p', 'meta');
      foot.appendChild(document.createTextNode('What today’s headlines add up to — evidence, not a call'));
      if (nr.ts) { foot.appendChild(document.createTextNode(' · ')); foot.appendChild(relTimeEl(nr.ts)); }
      if (NEWS_MKTS.slice(0, 8).indexOf(news.ccy) >= 0) {
        foot.appendChild(document.createTextNode(' · '));
        var a = el('a', null, 'All pillars on ' + news.ccy + ' →');
        a.href = '#fx/' + news.ccy;
        foot.appendChild(a);
      }
      nb.appendChild(foot);
    }

    filterDev();

    // Filter, then group.
    var items = all.filter(function (it) {
      if (news.src && srcKey(it.source).toLowerCase() !== news.src.toLowerCase()) return false;
      return !news.ccy || newsTouches(it, news.ccy);
    });
    var stories = newsStories(items);
    if (news.sort === 'impact') stories.sort(function (a, b) {
      return (newsImpact(b.lead) - newsImpact(a.lead)) || (newsTime(b.lead) - newsTime(a.lead));
    });
    Array.prototype.forEach.call(document.querySelectorAll('#news-sort [data-sort]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-sort') === news.sort ? 'true' : 'false');
    });
    grid.textContent = '';
    if (!stories.length) {
      grid.appendChild(el('p', 'meta news-empty', news.ccy
        ? 'Nothing on ' + mktName(news.ccy) + ' in the current feed.'
        : 'No headlines yet.'));
      return;
    }

    newsLayout(stories).forEach(function (en) {
      if (en.node) { grid.appendChild(en.node); return; }
      var s = en.s, si = en.hero ? 0 : 1;
      var it = s.lead;
      /* Phone layout (Rami, 2026-10-26): the first story is the hero card,
         the rest are compact rows (arrow · headline · thumbnail). The
         same on desktop since 2026-10-28, with rows in two columns. */
      var card = el('article', 'card news-card' + (si ? ' news-row' : ' news-hero'));
      card.id = 'news-' + s.id;
      var top = null;   // the market this headline moves most
      (it.impact || []).forEach(function (x) { if (x && x.ccy && (!top || (+x.strength || 1) > (+top.strength || 1))) top = x; });
      if (si) {
        var lead = el('span', 'news-lead' + (top ? ' ' + (NEWS_LEAN[top.dir] || NEWS_LEAN.mixed).cls : ''));
        lead.setAttribute('aria-hidden', 'true');
        if (top) { lead.appendChild(trendIcon((NEWS_LEAN[top.dir] || NEWS_LEAN.mixed).cls)); lead.appendChild(flagEl(top.ccy)); }
        card.appendChild(lead);
      }
      card.appendChild(newsFigure(it));

      var body = el('div', 'news-body');
      var meta = el('div', 'news-meta');
      if (it.pillar) {
        var pp = el('a', 'news-pillar p-' + it.pillar, pillarName(it.pillar));
        pp.href = '#learn';
        pp.title = 'Macro pillar: ' + pillarName(it.pillar);
        meta.appendChild(pp);
      }
      meta.appendChild(el('span', 'news-src', it.source || 'Source'));
      meta.appendChild(newsWhenEl(it));
      body.appendChild(meta);

      var h = el('h3', 'news-hl');
      var hb = el('a', 'news-hl-link', it.headline);
      hb.href = newsHref(it);
      h.appendChild(hb);
      body.appendChild(h);

      var imp = (it.impact || []).filter(function (x) { return x && x.ccy; });
      if (imp.length) {
        var tags = el('div', 'news-tags news-impact');
        imp.forEach(function (x) { tags.appendChild(biasTag(x)); });
        body.appendChild(tags);
      }

      if (it.summary) body.appendChild(el('p', 'news-sum', it.summary));

      var tg = el('a', 'news-toggle', 'Read the story →');
      tg.href = newsHref(it);
      tg.setAttribute('aria-hidden', 'true');
      tg.tabIndex = -1;
      body.appendChild(tg);
      card.appendChild(body);
      grid.appendChild(card);
    });
  }

  /* ---------------- a story's own page (Rami, 2026-11-09) ----------------
     #article/<id>: tapping a story anywhere (News, Today, a currency hub)
     opens it here instead of expanding in place. Picture, headline, source
     and time, the markets it moves, the summary, then the full read: the
     four beats, what it means for each currency, what would change it, the
     publisher's article, and earlier updates on the same storyline. */
  function newsId(it) { return slugId(it.id || it.url || it.headline); }
  function newsHref(it) { return '#article/' + newsId(it); }
  function renderArticle() {
    var box = $('#article-body');
    if (!box) return;
    box.textContent = '';
    var back = el('a', 'more art-back', '← News');
    back.href = news.listHash || '#news';
    box.appendChild(back);
    if (!news.data) { box.appendChild(el('p', 'meta', 'Loading the story…')); return; }
    var all = (news.data.items || []).filter(function (x) { return x && x.headline; });
    var it = null;
    for (var i = 0; i < all.length; i++) if (newsId(all[i]) === news.article) { it = all[i]; break; }
    if (!it) {
      var gone = el('div', 'card art-gone');
      gone.appendChild(el('h1', 'display', 'This story has left the feed'));
      gone.appendChild(el('p', 'lede', 'Headlines roll off after a few days. The latest are on News.'));
      var nl = el('a', 'btn', 'Go to News →');
      nl.href = '#news';
      gone.appendChild(nl);
      box.appendChild(gone);
      return;
    }
    document.title = it.headline + ' — Blue Street';
    var art = el('article', 'art card');
    var fig = newsFigure(it);
    fig.classList.add('art-fig');
    art.appendChild(fig);
    var body = el('div', 'art-body gl-scope');
    var kick = [];
    if (it.story_title) kick.push(it.story_title);
    if (it.pillar) kick.push(pillarName(it.pillar));
    if (kick.length) body.appendChild(el('p', 'kicker', kick.join(' · ')));
    body.appendChild(el('h1', 'display art-hl', it.headline));
    var meta = el('p', 'art-meta meta');
    meta.appendChild(document.createTextNode((it.source || 'Source') + ' · '));
    meta.appendChild(newsWhenEl(it));
    body.appendChild(meta);
    var imp = (it.impact || []).filter(function (x) { return x && x.ccy; });
    if (imp.length) {
      var tags = el('div', 'news-tags art-tags');
      imp.forEach(function (x) { tags.appendChild(biasTag(x)); });
      body.appendChild(tags);
    }
    if (it.summary) body.appendChild(el('p', 'lede art-sum', it.summary));

    var beats = it.beats || {};
    NEWS_BEATS.forEach(function (b) {
      if (!beats[b[0]]) return;
      var sec = el('section', 'narr');
      sec.appendChild(el('h2', 'narr-lbl', b[1]));
      sec.appendChild(el('p', 'narr-p', beats[b[0]]));
      body.appendChild(sec);
    });
    if (imp.some(function (y) { return y.why; })) {
      var bc = el('section', 'art-sec');
      bc.appendChild(el('h2', 'narr-lbl', 'What it means for each currency'));
      var ul = el('ul', 'news-why');
      imp.forEach(function (y) {
        var li = el('li');
        var tg = biasTag(y);
        if (NEWS_MKTS.slice(0, 8).indexOf(y.ccy) >= 0 || chapterFor(y.ccy)) {
          var link = el('a', 'art-ccy');
          link.href = '#fx/' + y.ccy;
          link.appendChild(tg);
          tg = link;
        }
        li.appendChild(tg);
        if (y.why) li.appendChild(el('p', null, y.why));
        ul.appendChild(li);
      });
      bc.appendChild(ul);
      body.appendChild(bc);
    }
    if (it.watch) {
      var w = el('section', 'narr narr-watch');
      w.appendChild(el('h2', 'narr-lbl', 'What would change it'));
      w.appendChild(el('p', 'narr-p', it.watch));
      body.appendChild(w);
    }
    var go = safeUrl(it.url);
    if (go) {
      var a2 = extLink('Read the full article on ' + (it.source || new URL(go).hostname) + ' ↗', go);
      a2.className = 'btn news-go';
      body.appendChild(a2);
    }
    art.appendChild(body);
    box.appendChild(art);

    // Earlier on this storyline: the other headlines that share its story.
    var same = it.story ? all.filter(function (x) { return x !== it && x.story === it.story; }) : [];
    same.sort(function (a, b) { return newsTime(b) - newsTime(a); });
    if (same.length) {
      var row = hubRow('art-more', 'More on this story');
      var ol = row.querySelector('ol');
      ol.classList.add('t-news');
      same.slice(0, 10).forEach(function (x) { ol.appendChild(newsTile(x)); });
      box.appendChild(row);
      initStrips();
      updateStripNav();
    }
  }

  /* ---------------- inline glossary ----------------
     data/glossary.json (Hercules) → known terms in rendered prose get a dotted
     underline; hover (desktop) or tap (touch) shows the definition. Each
     .gl-scope (a chapter, card, wire thread, calendar detail) wraps only the
     FIRST occurrence of each term. Skips links, buttons, headings, figures
     and labels. A MutationObserver picks up every re-render, so render code
     only has to mark its container with .gl-scope. All-caps-style
     abbreviations (2+ capitals: CPI, BoE, OAT) match case-sensitively so
     ordinary words ("oat", "cot") stay plain; everything else matches any case. */
  var gloss = { re: null, map: {}, list: [], byId: {}, loaded: false, pop: null, pinned: null, queued: false };
  var GL_SKIP = 'a, button, summary, h1, h2, time, script, style, .gl, .mono, .fig, .chip, .kicker, ' +
    '.section-label, .callout-lbl, .lbl, .narr-lbl, .drawer-lbl, .tag, .badge, .ev-ccy, .sr-only, ' +
    '.bias-pill, .mt-lbl, .mt-val, .hb-name, .seg';

  function initGlossary() {
    fetchJSON('data/glossary.json').then(function (d) {
      // ?learn-demo previews full explainers before the feed carries any.
      return /[?&]learn-demo\b/.test(location.search) ? mergeLearnDemo(d) : d;
    }).then(function (d) {
      var vars = [];
      (d.terms || []).forEach(function (t, i) {
        if (!t || !t.term || !t.definition) return;
        t.id = slugId(t.id || t.term);
        gloss.byId[t.id] = i;
        gloss.list[i] = t;
        [t.term].concat(t.aliases || []).forEach(function (v) {
          if (!v) return;
          gloss.map[v.toLowerCase()] = { i: i, v: v, exact: (v.match(/[A-Z]/g) || []).length >= 2 };
          vars.push(v);
        });
      });
      gloss.loaded = true;
      renderLearn();
      if (!vars.length) return;
      vars.sort(function (a, b) { return b.length - a.length; });
      var alt = vars.map(function (v) { return v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'); }).join('|');
      // (prefix)(term) — a capture instead of lookbehind, for older Safari.
      gloss.re = new RegExp('(^|[^A-Za-z\\-])(' + alt + ')(?![A-Za-z])', 'gi');
      glossifyAll();
      if (window.MutationObserver) {
        new MutationObserver(function () {
          if (gloss.queued) return;
          gloss.queued = true;
          requestAnimationFrame(function () { gloss.queued = false; glossifyAll(); });
        }).observe(document.body, { childList: true, subtree: true });
      }
    }).catch(function () { /* glossary is optional */ });
    initGlossPop();
  }

  function glossifyAll() {
    if (!gloss.re) return;
    Array.prototype.forEach.call(document.querySelectorAll('.gl-scope:not([data-gl])'), glossify);
  }

  function glossify(scope) {
    scope.setAttribute('data-gl', '1');
    var used = {}, nodes = [];
    var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var p = n.parentElement;
        return p && !p.closest(GL_SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var text = node.nodeValue, re = gloss.re, m, last = 0, frag = null;
      re.lastIndex = 0;
      while ((m = re.exec(text))) {
        var hit = gloss.map[m[2].toLowerCase().replace(/\s+/g, ' ')];
        if (!hit || used[hit.i] || (hit.exact && m[2].replace(/\s+/g, ' ') !== hit.v)) continue;
        used[hit.i] = true;
        frag = frag || document.createDocumentFragment();
        var start = m.index + m[1].length;
        frag.appendChild(document.createTextNode(text.slice(last, start)));
        var g = el('span', 'gl', m[2]);
        g.setAttribute('tabindex', '0');
        g.setAttribute('role', 'button');
        g.setAttribute('data-gl-i', hit.i);
        g.setAttribute('aria-label', m[2] + ': ' + gloss.list[hit.i].definition);
        frag.appendChild(g);
        last = start + m[2].length;
      }
      if (!frag) return;
      frag.appendChild(document.createTextNode(text.slice(last)));
      node.parentNode.replaceChild(frag, node);
    });
  }

  /* One shared popover: a tooltip by the term on hover devices, a bottom
     sheet on touch. Fixed-position on <body>, so pinned scenes and cards
     with overflow:hidden never clip it. */
  function initGlossPop() {
    var hover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    var pop = el('div', 'gl-pop');
    pop.setAttribute('role', 'tooltip');
    pop.id = 'gl-pop';
    pop.hidden = true;
    pop.appendChild(el('b', 'gl-term'));
    pop.appendChild(el('p', 'gl-def'));
    var more = el('a', 'gl-more', 'Learn more \u2192');   // only for terms that carry a full explainer
    more.hidden = true;
    pop.appendChild(more);
    var x = el('button', 'gl-close', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close definition');
    pop.appendChild(x);
    document.body.appendChild(pop);
    gloss.pop = pop;

    function show(g, sheet) {
      var t = gloss.list[+g.getAttribute('data-gl-i')];
      if (!t) return;
      pop.querySelector('.gl-term').textContent = t.term;
      pop.querySelector('.gl-def').textContent = t.definition;
      var full = hasDetail(t);
      more.hidden = !full;
      if (full) more.href = '#learn/' + encodeURIComponent(t.id);
      pop.className = 'gl-pop' + (sheet ? ' sheet' : '') + (full ? ' has-more' : '');
      pop.hidden = false;
      g.setAttribute('aria-describedby', 'gl-pop');
      if (sheet) { pop.style.left = pop.style.top = ''; return; }
      var r = g.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
      var left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
      var top = r.top - h - 10;
      pop.classList.toggle('below', top < 70);
      if (top < 70) top = r.bottom + 10;
      pop.style.left = left + 'px';
      pop.style.top = top + 'px';
    }
    function hide() {
      pop.hidden = true;
      if (gloss.pinned) gloss.pinned.removeAttribute('aria-describedby');
      gloss.pinned = null;
    }
    if (hover) {
      // A tooltip with a "Learn more" link has to be reachable: it stays for a
      // beat after the pointer leaves the term, and while the pointer is on it.
      var hideT = null;
      document.addEventListener('mouseover', function (e) {
        var g = e.target.closest && e.target.closest('.gl');
        if (g && !gloss.pinned) { clearTimeout(hideT); show(g, false); }
      });
      document.addEventListener('mouseout', function (e) {
        var g = e.target.closest && e.target.closest('.gl');
        if (!g || gloss.pinned) return;
        if (pop.classList.contains('has-more')) {
          clearTimeout(hideT);
          hideT = setTimeout(function () { if (!gloss.pinned) pop.hidden = true; }, 220);
        } else {
          pop.hidden = true;
        }
      });
      pop.addEventListener('mouseenter', function () { clearTimeout(hideT); });
      pop.addEventListener('mouseleave', function () { if (!gloss.pinned) pop.hidden = true; });
    }
    document.addEventListener('click', function (e) {
      var g = e.target.closest && e.target.closest('.gl');
      if (g) {
        e.preventDefault();
        if (gloss.pinned === g) { hide(); return; }
        gloss.pinned = g;
        show(g, !hover);
        return;
      }
      if (e.target === x || !pop.contains(e.target)) hide();
    });
    document.addEventListener('keydown', function (e) {
      var g = e.target.closest && e.target.closest('.gl');
      if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); gloss.pinned = g; show(g, !hover); }
      if (e.key === 'Escape') hide();
    });
    document.addEventListener('focusin', function (e) {
      if (e.target.classList && e.target.classList.contains('gl') && hover) show(e.target, false);
    });
    window.addEventListener('scroll', function () { if (!pop.hidden && !pop.classList.contains('sheet')) hide(); }, { passive: true });
    window.addEventListener('hashchange', hide);
  }

  /* ---------------- explain layer: toggle, full explainers, Learn library ----------------
     Layer 1 is the dotted-underline popover above (1–2 lines). Layer 2 is a
     full explainer page, #learn/<term-id>, for terms whose glossary entry
     carries an optional `detail` object (see DESIGN.md). Layer 3 is the
     library, #learn. The read itself never grows: all of it sits behind a tap. */
  function slugId(v) {
    return String(v).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function hasDetail(t) {
    var d = t && t.detail;
    return !!(d && typeof d === 'object' && (d.measures || d.why_moves_fx || d.surprise_looks_like));
  }

  function mergeLearnDemo(d) {
    return fetchJSON('assets/glossary-demo.json').then(function (demo) {
      var by = {};
      (demo.terms || []).forEach(function (x) { if (x && x.term) by[x.term.toLowerCase()] = x; });
      (d.terms || []).forEach(function (t) {
        var x = t && t.term && by[t.term.toLowerCase()];
        if (!x) return;
        if (x.detail) t.detail = x.detail;
        if (x.kind) t.kind = x.kind;
      });
      return d;
    }).catch(function () { return d; });
  }

  /* Next / last release for a term's explainer, straight from calendar.json so
     the numbers are never hard-coded in prose. `detail.calendar` is
     {id_prefix: "us-cpi"} or {match: "CPI", ccy: "USD"}. */
  function learnLive(spec) {
    if (!spec || !cal.data || !cal.data.events) return null;
    var evs = cal.data.events.filter(function (e) {
      if (!e) return false;
      if (spec.id_prefix) return (e.id || '').indexOf(spec.id_prefix) === 0;
      if (spec.match) {
        return (e.title || '').toLowerCase().indexOf(String(spec.match).toLowerCase()) >= 0 &&
               (!spec.ccy || e.ccy === spec.ccy) &&
               (!spec.majors || ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'].indexOf(e.ccy) >= 0);
      }
      return false;
    });
    function key(e) { return new Date(e.ts || (e.date + 'T00:00:00Z')).getTime(); }
    evs = evs.filter(function (e) { return isFinite(key(e)); }).sort(function (a, b) { return key(a) - key(b); });
    var now = Date.now(), next = null, last = null;
    evs.forEach(function (e) {
      if (e.actual != null && e.actual !== '' && key(e) <= now) last = e;
      else if (!next && key(e) > now - 3600000) next = e;
    });
    return (next || last) ? { next: next, last: last } : null;
  }

  function renderLearn() {
    var root = $('#learn-body');
    var h = (location.hash || '').slice(1).split('/');
    if (!root || h[0] !== 'learn') return;
    var id = '';
    try { id = decodeURIComponent(h[1] || ''); } catch (e) { id = h[1] || ''; }
    root.textContent = '';
    var hub = $('#learn-hub');
    var page = !!(id && (learn.byId[id] || gloss.byId[id] != null));
    if (hub) hub.hidden = page;
    var terms = gloss.list.filter(Boolean);
    if (!terms.length) {
      root.appendChild(el('p', 'meta', gloss.loaded ? 'No terms published yet.' : 'Loading…'));
      return;
    }
    if (id && learn.byId[id]) renderLesson(root, learn.byId[id]);
    else if (id && gloss.byId[id] != null) renderLearnTerm(root, gloss.list[gloss.byId[id]]);
    else renderLearnHub();
  }

  /* ---- Learn hub (Rami, 2026-11-16): the centre for fundamentals education.
     Lessons live in data/learn.json (Claude's words), grouped into paths. Each
     lesson can end with a live example pulled from the site's own data, so it
     never goes stale. Which lessons a reader has opened is remembered in this
     browser only (localStorage `bluestreet-learned`). ---- */
  var learn = { data: null, byId: {}, engine: null };
  try { localStorage.removeItem('bluestreet-learned'); } catch (e) { /* no progress is kept (Rami, 2026-12-08) */ }
  function learnPath(id) {
    return ((learn.data || {}).paths || []).filter(function (p) { return p.id === id; })[0] || null;
  }
  /* ---- Learn as a short course (Rami, 2026-12-21). Eight units in
     learn.json `units`, each a list of lessons ({id}, or {id, title,
     coming: true} for one not written yet). The hub is the title, one way
     in, the units as one path and a search. Strictly learning: nothing here
     reads today's market, and nothing remembers the reader (open units live
     in memory only). Motion is CSS transitions and the Web Animations API;
     under reduced motion nothing moves and every scene shows its end. ---- */
  var RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function calm() { return !!(RM && RM.matches); }
  var course = { open: {}, built: null, slide: false, ret: null, restoreY: null, focusUnit: null };
  function courseUnits() { return ((learn.data || {}).units || []).filter(function (u) { return u && u.lessons; }); }
  function courseOrder() {   // every written lesson, in course order
    var out = [];
    courseUnits().forEach(function (u) {
      u.lessons.forEach(function (x) { if (!x.coming && learn.byId[x.id] && out.indexOf(x.id) < 0) out.push(x.id); });
    });
    return out;
  }
  function courseUnitOf(id) {
    var us = courseUnits();
    for (var i = 0; i < us.length; i++) {
      if (us[i].lessons.some(function (x) { return x.id === id; })) return us[i];
    }
    return null;
  }
  function courseNext(id) {
    var o = courseOrder(), i = o.indexOf(id);
    return i >= 0 && i < o.length - 1 ? learn.byId[o[i + 1]] : null;
  }
  /* The hub's path (Rami, 2026-12-21): the units are stops on one winding
     line, each with a small picture that moves while it is on screen. The
     line draws itself as the reader scrolls and lights each stop it reaches.
     Opening a stop shows its lessons as numbered stones. */
  function unitIcon(n, still) {
    var svg = svgEl('svg', { viewBox: '0 0 56 56', 'class': 'lc-icon', 'aria-hidden': 'true', focusable: 'false' });
    var loops = [];
    function add(tag, at, parent) { var x = svgEl(tag, at); (parent || svg).appendChild(x); return x; }
    function loop(node, frames, opts, origin) {
      node.style.transformBox = 'view-box';
      if (origin) node.style.transformOrigin = origin;
      if (still || calm() || !node.animate) return;
      opts.iterations = Infinity;
      opts.easing = opts.easing || 'ease-in-out';
      var an = node.animate(frames, opts);
      an.pause();
      loops.push(an);
    }
    var g, i;
    switch (n) {
      case 1:   // a seesaw: one side's news tips the balance
        add('path', { d: 'M22 48 L28 36 L34 48 Z', 'class': 'ui-f2' });
        g = add('g', {});
        add('line', { x1: 8, y1: 34, x2: 48, y2: 34, 'class': 'ui-s' }, g);
        add('circle', { cx: 12, cy: 26, r: 6, 'class': 'ui-f' }, g);
        add('circle', { cx: 44, cy: 26, r: 6, 'class': 'ui-o' }, g);
        loop(g, [{ transform: 'rotate(-10deg)' }, { transform: 'rotate(10deg)' }, { transform: 'rotate(-10deg)' }], { duration: 3200 }, '28px 34px');
        break;
      case 2:   // a dial and its needle
        add('path', { d: 'M8 40 A20 20 0 0 1 48 40', 'class': 'ui-s' });
        [[8, 40, 13, 40], [14, 26, 18, 29], [28, 20, 28, 25], [42, 26, 38, 29], [48, 40, 43, 40]].forEach(function (t) {
          add('line', { x1: t[0], y1: t[1], x2: t[2], y2: t[3], 'class': 'ui-t' });
        });
        g = add('line', { x1: 28, y1: 40, x2: 28, y2: 24, 'class': 'ui-s ui-needle' });
        add('circle', { cx: 28, cy: 40, r: 4, 'class': 'ui-f' });
        loop(g, [{ transform: 'rotate(-55deg)' }, { transform: 'rotate(40deg)' }, { transform: 'rotate(-55deg)' }], { duration: 3600 }, '28px 40px');
        break;
      case 3:   // bars that rise and fall
        add('line', { x1: 8, y1: 46, x2: 48, y2: 46, 'class': 'ui-t' });
        [[11, 18], [23, 26], [35, 34]].forEach(function (b, j) {
          var r = add('rect', { x: b[0], y: 46 - b[1], width: 10, height: b[1], rx: 2.5, 'class': j === 2 ? 'ui-f' : 'ui-f2' });
          loop(r, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0.55)' }, { transform: 'scaleY(1)' }], { duration: 2400, delay: -j * 600 }, '50% 46px');
        });
        break;
      case 4:   // an umbrella in the rain
        add('path', { d: 'M8 32 A20 20 0 0 1 48 32 Q42 28 38 32 Q33 28 28 32 Q23 28 18 32 Q14 28 8 32 Z', 'class': 'ui-f' });
        add('path', { d: 'M28 32 V44 a3.5 3.5 0 0 1 -7 0', 'class': 'ui-s' });
        [[14, 2], [28, 0], [42, 3]].forEach(function (d, j) {
          var dr = add('line', { x1: d[0], y1: 4 + d[1], x2: d[0], y2: 9 + d[1], 'class': 'ui-s ui-drop' });
          loop(dr, [{ transform: 'translateY(-2px)', opacity: 0 }, { transform: 'translateY(2px)', opacity: 1, offset: 0.3 }, { transform: 'translateY(8px)', opacity: 0 }], { duration: 1300, delay: -j * 430, easing: 'ease-in' });
        });
        break;
      case 5:   // a barrel riding the waves
        g = add('g', {});
        add('rect', { x: 18, y: 12, width: 20, height: 26, rx: 4, 'class': 'ui-f' }, g);
        add('line', { x1: 18, y1: 20, x2: 38, y2: 20, 'class': 'ui-w' }, g);
        add('line', { x1: 18, y1: 30, x2: 38, y2: 30, 'class': 'ui-w' }, g);
        loop(g, [{ transform: 'translateY(0) rotate(-4deg)' }, { transform: 'translateY(-3px) rotate(4deg)' }, { transform: 'translateY(0) rotate(-4deg)' }], { duration: 2600 }, '28px 38px');
        var wv = add('path', { d: 'M-12 44 q5 -4 10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0 t10 0', 'class': 'ui-s' });
        loop(wv, [{ transform: 'translateX(0)' }, { transform: 'translateX(10px)' }], { duration: 1400, easing: 'linear' });
        break;
      case 6:   // a curve, and a dot riding along it
        add('path', { d: 'M8 8 V48 H50', 'class': 'ui-t' });
        add('path', { d: 'M10 42 C22 40 30 22 48 14', 'class': 'ui-s' });
        var pts = [];
        for (i = 0; i <= 8; i++) {
          var t = i / 8, u = 1 - t;
          pts.push([u*u*u*10 + 3*u*u*t*22 + 3*u*t*t*30 + t*t*t*48, u*u*u*42 + 3*u*u*t*40 + 3*u*t*t*22 + t*t*t*14]);
        }
        g = add('circle', { cx: 0, cy: 0, r: 5, 'class': 'ui-f ui-ring' });
        g.setAttribute('transform', 'translate(48 14)');
        if (!still && !calm()) g.removeAttribute('transform');
        loop(g, pts.concat(pts.slice(0, -1).reverse()).map(function (q) { return { transform: 'translate(' + q[0] + 'px,' + q[1] + 'px)' }; }), { duration: 4200, easing: 'linear' });
        break;
      case 7:   // a stack, the top block teetering
        add('rect', { x: 10, y: 38, width: 36, height: 10, rx: 2.5, 'class': 'ui-f2' });
        add('rect', { x: 14, y: 27, width: 28, height: 10, rx: 2.5, 'class': 'ui-f2' });
        add('rect', { x: 18, y: 16, width: 20, height: 10, rx: 2.5, 'class': 'ui-f2' });
        g = add('rect', { x: 21, y: 5, width: 14, height: 10, rx: 2.5, 'class': 'ui-f' });
        loop(g, [{ transform: 'rotate(-7deg)' }, { transform: 'rotate(7deg)' }, { transform: 'rotate(-7deg)' }], { duration: 2000 }, '28px 15px');
        break;
      default:   // the pieces come together
        [[10, 10], [46, 10], [10, 46], [46, 46]].forEach(function (c, j) {
          add('line', { x1: c[0], y1: c[1], x2: 28, y2: 28, 'class': 'ui-t' });
          var d = add('circle', { cx: c[0], cy: c[1], r: 5, 'class': 'ui-f2' });
          var dx = (28 - c[0]) * 0.22, dy = (28 - c[1]) * 0.22;
          loop(d, [{ transform: 'translate(0,0)' }, { transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'translate(0,0)' }], { duration: 2800, delay: -j * 350 });
        });
        g = add('circle', { cx: 28, cy: 28, r: 8, 'class': 'ui-f' });
        loop(g, [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 2800 }, '28px 28px');
    }
    return { svg: svg, loops: loops };
  }
  function lessonStone(i, coming) {
    var st = el('span', 'lc-stone' + (coming ? ' coming' : ''), String(i));
    st.setAttribute('aria-hidden', 'true');
    return st;
  }
  function fillLessons(ls, u) {
    if (ls._filled) return;
    ls._filled = true;
    u.lessons.forEach(function (x, i) {
      var l = learn.byId[x.id], li2 = el('li');
      if (x.coming || !l) {
        var sp = el('span', 'lc-lesson coming');
        sp.setAttribute('aria-disabled', 'true');
        sp.appendChild(lessonStone(i + 1, true));
        sp.appendChild(el('span', 'lc-lt', x.title || (l && l.title) || x.id));
        sp.appendChild(el('span', 'sr-only', ' (coming soon)'));
        li2.appendChild(sp);
      } else {
        var a = el('a', 'lc-lesson');
        a.href = '#learn/' + encodeURIComponent(x.id);
        a.appendChild(lessonStone(i + 1));
        a.appendChild(el('span', 'lc-lt', l.title));
        li2.appendChild(a);
      }
      ls.appendChild(li2);
    });
  }
  var hubPath = { svg: null, base: null, on: null, len: 0, samples: [], discs: [], raf: 0 };
  function drawHubPath() {
    var map = $('#learn-map'), ol = $('#learn-units');
    if (!map || !ol || !hubPath.svg || !map.offsetParent) return;
    var mr = map.getBoundingClientRect();
    var pts = hubPath.discs.map(function (d) {
      var r = d.getBoundingClientRect();
      return [r.left - mr.left + r.width / 2, r.top - mr.top + r.height / 2];
    });
    if (pts.length < 2) return;
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 1; i < pts.length; i++) {
      var p = pts[i - 1], q = pts[i], m = (q[1] - p[1]) * 0.5;
      d += ' C' + p[0] + ' ' + (p[1] + m) + ' ' + q[0] + ' ' + (q[1] - m) + ' ' + q[0] + ' ' + q[1];
    }
    hubPath.svg.setAttribute('viewBox', '0 0 ' + mr.width + ' ' + mr.height);
    hubPath.svg.setAttribute('width', mr.width);
    hubPath.svg.setAttribute('height', mr.height);
    hubPath.base.setAttribute('d', d);
    hubPath.on.setAttribute('d', d);
    hubPath.pts = pts;
    var len = hubPath.on.getTotalLength ? hubPath.on.getTotalLength() : 0;
    hubPath.len = len;
    hubPath.samples = [];
    for (var j = 0; j <= 60 && len; j++) hubPath.samples.push([len * j / 60, hubPath.on.getPointAtLength(len * j / 60).y]);
    hubPath.on.style.strokeDasharray = len + ' ' + len;
    scrollHubPath();
    buildCourseRun();
  }
  function scrollHubPath() {
    hubPath.raf = 0;
    var map = $('#learn-map');
    if (!map || !hubPath.len || !map.offsetParent) return;
    var h = window.innerHeight, top = map.getBoundingClientRect().top, y = calm() ? 1e9 : h * 0.72 - top, L = 0;
    // Full by the time the footer comes into view (Rami, 2026-12-21): the
    // reading line runs a little further ahead the closer the reader gets.
    var foot = document.querySelector('.site-foot');
    if (foot && hubPath.pts && !calm()) {
      var sy = window.pageYOffset, end = sy + foot.getBoundingClientRect().top - h;
      var need = hubPath.pts[hubPath.pts.length - 1][1] - (h * 0.72 - (top + sy - end));
      if (need > 0) y += need * (end > 0 ? Math.min(1, Math.max(0, sy / end)) : 1);
    }
    hubPath.samples.forEach(function (s) { if (s[1] <= y) L = Math.max(L, s[0]); });
    if (y >= (hubPath.samples[hubPath.samples.length - 1] || [0, 0])[1]) L = hubPath.len;
    hubPath.on.style.strokeDashoffset = String(hubPath.len - L);
    hubPath.discs.forEach(function (dsc, i) {
      var on = !!hubPath.pts && hubPath.pts[i][1] <= y + 1;
      dsc.classList.toggle('lit', on);
    });
  }
  /* Wide screens (Rami, 2026-12-21): the empty side of the Learn page is one
     drawing, a ball that runs through all eight units in order: it tips the
     seesaw, bounces off the dial, down the bars, slides off the umbrella,
     rides the barrel, rolls along the curve, knocks the stack and drops into
     the middle of the last picture. Pointing at a unit picks out its part.
     It plays only while on screen; under reduced motion it is a still. */
  var courseRun = { box: null, anims: [], seen: false };
  function buildCourseRun() {
    var box = $('#learn-stage .lc-stage-in');
    if (!box || courseRun.box || !box.offsetParent) return;
    courseRun.box = box;
    var svg = svgEl('svg', { viewBox: '0 0 360 740', 'class': 'lc-run', focusable: 'false' });
    var part = {};
    function add(tag, at, p) { var n = svgEl(tag, at); (p || svg).appendChild(n); return n; }
    function P(n) { return (part[n] = add('g', { 'class': 'run-part', 'data-u': n })); }
    var g, i;
    g = P(1);
    add('path', { d: 'M88 132 L110 98 L132 132 Z', 'class': 'ui-f2' }, g);
    var plank = add('rect', { x: 28, y: 91, width: 164, height: 9, rx: 4.5, 'class': 'ui-f' }, g);
    g = P(2);
    add('path', { d: 'M212 226 A58 58 0 0 1 328 226 Z', 'class': 'run-wash' }, g);
    add('path', { d: 'M212 226 A58 58 0 0 1 328 226', 'class': 'ui-s' }, g);
    [180, 150, 120, 90, 60, 30, 0].forEach(function (d) {
      var c = Math.cos(d * Math.PI / 180), s = Math.sin(d * Math.PI / 180);
      add('line', { x1: 270 + 50 * c, y1: 226 - 50 * s, x2: 270 + 42 * c, y2: 226 - 42 * s, 'class': 'ui-t' }, g);
    });
    var needle = add('line', { x1: 270, y1: 226, x2: 270, y2: 190, 'class': 'ui-s' }, g);
    add('circle', { cx: 270, cy: 226, r: 6, 'class': 'ui-f' }, g);
    g = P(3);
    var BAR = [[168, 258], [128, 282], [88, 306], [48, 330]], bars = [];
    BAR.forEach(function (b, j) { bars.push(add('rect', { x: b[0] - 17, y: b[1], width: 34, height: 362 - b[1], rx: 5, 'class': j ? 'ui-f2' : 'ui-f' }, g)); });
    add('line', { x1: 24, y1: 364, x2: 192, y2: 364, 'class': 'ui-t' }, g);
    g = P(4);
    var um = add('g', {}, g);
    add('path', { d: 'M96 446 A54 54 0 0 1 204 446 Q190 436 177 446 Q163 436 150 446 Q137 436 123 446 Q110 436 96 446 Z', 'class': 'ui-f' }, um);
    add('path', { d: 'M150 446 V478 a8 8 0 0 1 -16 0', 'class': 'ui-s' }, um);
    var drops = [[232, 372], [262, 392], [292, 366], [320, 396]].map(function (d) { return add('line', { x1: d[0], y1: d[1], x2: d[0], y2: d[1] + 11, 'class': 'ui-s run-drop' }, g); });
    g = P(5);
    var barrel = add('g', {}, g);
    add('rect', { x: 226, y: 498, width: 48, height: 40, rx: 8, 'class': 'ui-f' }, barrel);
    add('path', { d: 'M238 498 V538 M262 498 V538', 'class': 'ui-w' }, barrel);
    add('path', { d: 'M96 534 q14 -9 28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 V554 H96 Z', 'class': 'run-sea' }, g);
    add('path', { d: 'M96 534 q14 -9 28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0', 'class': 'ui-s' }, g);
    g = P(6);
    add('path', { d: 'M40 572 C110 576 120 628 190 632 C230 634 250 636 268 640', 'class': 'ui-s' }, g);
    [[40, 572], [102, 594], [160, 627], [214, 634], [268, 640]].forEach(function (p) { add('circle', { cx: p[0], cy: p[1], r: 4.5, 'class': 'ui-o' }, g); });
    g = P(7);
    add('rect', { x: 284, y: 716, width: 64, height: 16, rx: 4, 'class': 'ui-f2' }, g);
    add('rect', { x: 289, y: 698, width: 54, height: 16, rx: 4, 'class': 'ui-f2' }, g);
    var top = add('rect', { x: 295, y: 680, width: 42, height: 16, rx: 4, 'class': 'ui-f' }, g);
    g = P(8);
    var bits = [[118, 672], [198, 672], [118, 724], [198, 724]].map(function (c) {
      add('line', { x1: c[0], y1: c[1], x2: 158, y2: 698, 'class': 'ui-t' }, g);
      return { n: add('circle', { cx: c[0], cy: c[1], r: 8, 'class': 'ui-f2' }, g), dx: (158 - c[0]) * 0.42, dy: (698 - c[1]) * 0.42 };
    });
    var hub = add('circle', { cx: 158, cy: 698, r: 15, 'class': 'ui-o' }, g);
    var ball = add('circle', { cx: 0, cy: 0, r: 10, 'class': 'run-ball' });
    ball.setAttribute('transform', 'translate(74 81)');
    box.appendChild(svg);
    Array.prototype.forEach.call(document.querySelectorAll('#learn-units .lc-unit'), function (li, j) {
      function pick(on) { svg.classList.toggle('pick', on); if (part[j + 1]) part[j + 1].classList.toggle('on', on); }
      li.addEventListener('mouseenter', function () { pick(true); });
      li.addEventListener('mouseleave', function () { pick(false); });
      li.addEventListener('focusin', function () { pick(true); });
      li.addEventListener('focusout', function () { pick(false); });
    });
    if (calm() || !svg.animate) return;
    ball.removeAttribute('transform');
    // the ball's journey, as timed points
    var t = 0, at = [74, -14], pts = [[0, at]], mark = {};
    function arc(x, y, up, d) {   // thrown or dropped: rises `up` above its start, then falls
      var a = at, peak = Math.min(a[1], y) - up, r1 = Math.sqrt(a[1] - peak), r2 = Math.sqrt(y - peak), k = r1 + r2;
      for (var s = 1; s <= 12; s++) { var q = s / 12, v = q * k - r1; pts.push([t + d * q, [a[0] + (x - a[0]) * q, peak + v * v]]); }
      t += d; at = [x, y];
    }
    function roll(list, d) { list.forEach(function (p) { t += d / list.length; pts.push([t, p]); at = p; }); }
    arc(74, 81, 0, 620); mark.land = t;
    roll([[92, 82], [110, 81], [130, 86], [152, 95], [174, 106], [192, 114]], 900); mark.off = t;
    arc(246, 161, 10, 480); mark.dial = t;
    mark.bar = [];
    [[168, 248, 26, 620], [128, 272, 22, 480], [88, 296, 22, 480], [48, 320, 22, 480]].forEach(function (b) { arc(b[0], b[1], b[2], b[3]); mark.bar.push(t); });
    arc(140, 383, 34, 700); mark.um = t;
    roll([[158, 384], [176, 390], [192, 402], [206, 420], [212, 436]], 560);
    arc(250, 488, 4, 460); mark.barrel = t;
    roll([[250, 493], [234, 487], [214, 490], [194, 486], [174, 490], [154, 487], [138, 489]], 1900); mark.shore = t;
    arc(46, 562, 22, 640);
    roll([[72, 568], [98, 582], [122, 600], [146, 614], [168, 621], [192, 622], [230, 625], [268, 630]], 1300);
    arc(312, 670, 10, 420); mark.stack = t;
    arc(158, 698, 46, 760); mark.home = t;
    var T = t + 1900;
    pts.push([T - 500, at]); 
    function play(node, frames) {   // frames: [ms, style], repeated with the ball
      var a = node.animate(frames.map(function (f) { var o = { offset: Math.min(1, f[0] / T) }; for (var k in f[1]) o[k] = f[1][k]; return o; }), { duration: T, iterations: Infinity });
      a.pause();
      courseRun.anims.push(a);
    }
    function R(node, x, y) { node.style.transformBox = 'view-box'; node.style.transformOrigin = x + 'px ' + y + 'px'; }
    function tr(s) { return { transform: s }; }
    var last = pts[pts.length - 1][1];
    play(ball, pts.map(function (p) { return [p[0], { transform: 'translate(' + p[1][0].toFixed(1) + 'px,' + p[1][1].toFixed(1) + 'px)', opacity: 1 }]; })
      .concat([[T - 200, { transform: 'translate(' + last[0] + 'px,' + last[1] + 'px)', opacity: 0 }], [T, { transform: 'translate(' + last[0] + 'px,' + last[1] + 'px)', opacity: 0 }]]));
    R(plank, 110, 96);
    play(plank, [[0, tr('rotate(0deg)')], [mark.land, tr('rotate(0deg)')], [mark.land + 160, tr('rotate(-3deg)')], [mark.land + 330, tr('rotate(0deg)')], [mark.off, tr('rotate(16deg)')], [mark.off + 260, tr('rotate(-7deg)')], [mark.off + 520, tr('rotate(3deg)')], [mark.off + 760, tr('rotate(0deg)')], [T, tr('rotate(0deg)')]]);
    R(needle, 270, 226);
    play(needle, [[0, tr('rotate(-55deg)')], [mark.dial, tr('rotate(-55deg)')], [mark.dial + 320, tr('rotate(52deg)')], [mark.dial + 620, tr('rotate(34deg)')], [mark.dial + 900, tr('rotate(42deg)')], [T - 900, tr('rotate(42deg)')], [T, tr('rotate(-55deg)')]]);
    bars.forEach(function (b, j) { var m = mark.bar[j]; R(b, BAR[j][0], 362); play(b, [[0, tr('scaleY(1)')], [m - 20, tr('scaleY(1)')], [m + 90, tr('scaleY(.88)')], [m + 260, tr('scaleY(1.05)')], [m + 420, tr('scaleY(1)')], [T, tr('scaleY(1)')]]); });
    R(um, 150, 480);
    play(um, [[0, tr('rotate(0deg)')], [mark.um, tr('rotate(0deg)')], [mark.um + 560, tr('rotate(9deg)')], [mark.um + 900, tr('rotate(-4deg)')], [mark.um + 1200, tr('rotate(0deg)')], [T, tr('rotate(0deg)')]]);
    play(barrel, [[0, tr('translate(0,0)')], [mark.barrel, tr('translate(0,0)')], [mark.barrel + 270, tr('translate(0,5px)')], [mark.barrel + 1100, tr('translate(-62px,-1px)')], [mark.shore, tr('translate(-112px,1px)')], [mark.shore + 200, tr('translate(-112px,-3px)')], [T - 300, tr('translate(0,0)')], [T, tr('translate(0,0)')]]);
    R(top, 316, 696);
    play(top, [[0, tr('rotate(0deg)')], [mark.stack, tr('rotate(0deg)')], [mark.stack + 150, tr('rotate(9deg)')], [mark.stack + 380, tr('rotate(-6deg)')], [mark.stack + 600, tr('rotate(3deg)')], [mark.stack + 800, tr('rotate(0deg)')], [T, tr('rotate(0deg)')]]);
    bits.forEach(function (b) { var in2 = tr('translate(' + b.dx + 'px,' + b.dy + 'px)'), o = tr('translate(0px,0px)'); play(b.n, [[0, o], [mark.home, o], [mark.home + 340, in2], [T - 400, in2], [T, o]]); });
    R(hub, 158, 698);
    play(hub, [[0, tr('scale(1)')], [mark.home, tr('scale(1)')], [mark.home + 160, tr('scale(1.35)')], [mark.home + 420, tr('scale(1)')], [T, tr('scale(1)')]]);
    drops.forEach(function (d, j) {
      var a = d.animate([{ transform: 'translateY(-6px)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'translateY(46px)', opacity: 0 }], { duration: 1500, delay: -j * 390, iterations: Infinity, easing: 'ease-in' });
      a.pause(); courseRun.anims.push(a);
    });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) {
      es.forEach(function (e) { courseRun.anims.forEach(function (a) { if (e.isIntersecting) a.play(); else a.pause(); }); });
    }).observe(svg);
    else courseRun.anims.forEach(function (a) { a.play(); });
  }
  function hubScroll() { if (!hubPath.raf) hubPath.raf = requestAnimationFrame(scrollHubPath); }
  var unitIO = ('IntersectionObserver' in window) ? new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      var li = e.target;
      (li._loops || []).forEach(function (a) { if (e.isIntersecting) a.play(); else a.pause(); });
      if (e.isIntersecting && !li._shown) {
        li._shown = true;
        if (calm()) return;
        var disc = li.querySelector('.lc-disc'), txt = li.querySelector('.lc-txt');
        if (disc && disc.animate) disc.animate([{ transform: 'scale(0.4)', opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }],
          { duration: 520, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
        if (txt && txt.animate) txt.animate([{ transform: 'translateX(-10px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: 420, delay: 120, easing: 'ease-out', fill: 'backwards' });
      }
    });
  }, { threshold: 0.3 }) : null;
  function renderLearnHub() {
    var ol = $('#learn-units');
    if (!ol) return;
    var start = $('#learn-start'), first = courseOrder()[0];
    if (start && first) start.href = '#learn/' + encodeURIComponent(first);
    if (course.built !== learn.data) {
      course.built = learn.data;
      ol.textContent = '';
      hubPath.discs = [];
      courseUnits().forEach(function (u, i) {
        var n = u.n || i + 1;
        var li = el('li', 'lc-unit z' + [0, 1, 2, 1][i % 4]);
        var btn = el('button', 'lc-row');
        btn.type = 'button';
        btn.setAttribute('aria-expanded', course.open[n] ? 'true' : 'false');
        btn.setAttribute('aria-controls', 'lc-u' + n);
        var disc = el('span', 'lc-disc');
        var ic = unitIcon(n);
        disc.appendChild(ic.svg);
        li._loops = ic.loops;
        btn.appendChild(disc);
        hubPath.discs.push(disc);
        var tx = el('span', 'lc-txt');
        tx.appendChild(el('span', 'lc-k', 'Unit ' + n));
        tx.appendChild(el('span', 'lc-title', u.title));
        btn.appendChild(tx);
        var chev = el('span', 'lc-chev');
        chev.setAttribute('aria-hidden', 'true');
        btn.appendChild(chev);
        li.appendChild(btn);
        var ls = el('ol', 'lc-lessons');
        ls.id = 'lc-u' + n;
        ls.hidden = !course.open[n];
        ls._unit = u;
        if (course.open[n]) fillLessons(ls, u);
        li.appendChild(ls);
        btn.addEventListener('click', function () { toggleUnit(n, btn, ls); });
        ol.appendChild(li);
        if (unitIO) unitIO.observe(li);
      });
      var map = $('#learn-map');
      if (map && !hubPath.svg) {
        hubPath.svg = svgEl('svg', { 'class': 'lc-line', 'aria-hidden': 'true', focusable: 'false' });
        hubPath.base = svgEl('path', { 'class': 'lc-line-base' });
        hubPath.on = svgEl('path', { 'class': 'lc-line-on' });
        hubPath.svg.appendChild(hubPath.base);
        hubPath.svg.appendChild(hubPath.on);
        map.insertBefore(hubPath.svg, map.firstChild);
        if ('ResizeObserver' in window) new ResizeObserver(drawHubPath).observe(ol);
        window.addEventListener('scroll', hubScroll, { passive: true });
        window.addEventListener('resize', hubScroll);
      }
    }
    Array.prototype.forEach.call(ol.querySelectorAll('.lc-row'), function (b) {   // reopen what was open
      var n = +b.getAttribute('aria-controls').slice(4), ls = document.getElementById('lc-u' + n);
      b.setAttribute('aria-expanded', course.open[n] ? 'true' : 'false');
      if (ls && course.open[n]) fillLessons(ls, ls._unit);
      if (ls && !ls._anim) ls.hidden = !course.open[n];
    });
    initLearnSearch();
    requestAnimationFrame(drawHubPath);
  }
  function toggleUnit(n, btn, ls) {
    var open = !course.open[n];
    course.open[n] = open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) fillLessons(ls, ls._unit);
    if (calm() || !ls.animate) { ls.hidden = !open; return; }
    if (ls._anim) ls._anim.cancel();
    ls.hidden = false;
    var h = ls.scrollHeight;
    var kf = [{ height: '0px', opacity: 0 }, { height: h + 'px', opacity: 1 }];
    ls.style.overflow = 'hidden';
    var an = ls.animate(open ? kf : kf.slice().reverse(), { duration: open ? 260 : 200, easing: 'cubic-bezier(.2,.7,.2,1)' });
    ls._anim = an;
    an.onfinish = function () { ls.style.overflow = ''; ls.hidden = !open; ls._anim = null; };
    var num = btn.querySelector('.lc-disc');
    if (num) num.animate([{ transform: 'scale(1)' }, { transform: 'scale(' + (open ? 1.14 : 0.92) + ')' }, { transform: 'scale(1)' }], { duration: 360, easing: 'ease-out' });
    if (open) {
      Array.prototype.forEach.call(ls.children, function (c, i) {
        c.animate([{ opacity: 0, transform: 'translateX(-12px) scale(0.96)' }, { opacity: 1, transform: 'none' }],
          { duration: 300, delay: 60 + i * 60, easing: 'ease-out', fill: 'backwards' });
      });
    }
  }
  function initLearnSearch() {
    var q = $('#learn-q'), out = $('#learn-hits');
    if (!q || !out || q._bound) return;
    q._bound = true;
    function text(l) {
      return [l.title, l.lead].concat((l.sections || []).map(function (s) { return s.h + ' ' + s.p; })).join(' ').toLowerCase();
    }
    function paint() {
      var v = q.value.trim().toLowerCase();
      out.textContent = '';
      if (!v) return;
      var hits = [];
      courseOrder().forEach(function (id) {
        var l = learn.byId[id];
        if (text(l).indexOf(v) >= 0) hits.push({ t: l.title, href: '#learn/' + encodeURIComponent(id), k: 'Lesson', top: l.title.toLowerCase().indexOf(v) >= 0 });
      });
      gloss.list.filter(Boolean).forEach(function (t) {
        var hay = [t.term, t.definition].concat(t.aliases || []).join(' ').toLowerCase();
        if (hay.indexOf(v) >= 0) hits.push({ t: t.term, href: '#learn/' + encodeURIComponent(t.id), k: 'Word', top: t.term.toLowerCase().indexOf(v) >= 0 });
      });
      hits.sort(function (a, b) { return (b.top - a.top); });
      if (!hits.length) { out.appendChild(el('li', 'lc-none', 'No lessons or words match that.')); return; }
      hits.slice(0, 10).forEach(function (h, i) {
        var li = el('li');
        if (!calm() && li.animate) li.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
          { duration: 220, delay: i * 30, easing: 'ease-out', fill: 'backwards' });
        var a = el('a', 'lc-hit');
        a.href = h.href;
        a.appendChild(el('span', 'lc-hit-t', h.t));
        a.appendChild(el('span', 'lc-hit-k', h.k));
        li.appendChild(a);
        out.appendChild(li);
      });
    }
    q.addEventListener('input', paint);
  }

  /* Steps fade and rise in as they scroll into view (once). Without
     IntersectionObserver, or under reduced motion, they are simply there. */
  function revealSteps(root) {
    var steps = root.querySelectorAll('.ls-step');
    if (calm() || !('IntersectionObserver' in window)) return;
    root.classList.add('ls-reveal');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        io.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    Array.prototype.forEach.call(steps, function (s) { io.observe(s); });
  }
  function nextLessonCard(l) {
    var nx = courseNext(l.id);
    if (!nx) {   // the last written lesson: never a dead end
      var end = el('a', 'lesson-next lesson-end card ls-step');
      end.href = '#learn';
      end.appendChild(el('span', 'section-label', 'You have reached the last lesson written so far'));
      end.appendChild(el('span', 'lh-name', 'Back to the course \u2192'));
      end.addEventListener('click', function () { var u = courseUnitOf(l.id); if (u) { course.open[u.n] = true; course.focusUnit = u.n; } });
      return end;
    }
    var u1 = courseUnitOf(l.id), u2 = courseUnitOf(nx.id);
    var n = el('a', 'lesson-next card ls-step');
    n.href = '#learn/' + encodeURIComponent(nx.id);
    n.appendChild(el('span', 'section-label', u2 && u1 !== u2 ? 'Next: Unit ' + u2.n + ', ' + u2.title : 'Next lesson'));
    n.appendChild(el('span', 'lh-name', nx.title + ' \u2192'));
    n.addEventListener('click', function () { course.slide = true; });
    return n;
  }
  /* Where you are in the unit: one dot per lesson, this one filled. Each
     written lesson's dot is a link; ones not written yet are faint. Worked
     out from the page, nothing remembered. */
  function courseStrip(l) {
    var u = courseUnitOf(l.id);
    if (!u) return null;
    var nav = el('nav', 'lc-strip');
    nav.setAttribute('aria-label', 'Lessons in unit ' + u.n);
    var written = u.lessons.filter(function (x) { return !x.coming && learn.byId[x.id]; });
    var at = written.map(function (x) { return x.id; }).indexOf(l.id);
    u.lessons.forEach(function (x) {
      var o = learn.byId[x.id];
      var t = (o && o.title) || x.title || x.id;
      var d;
      if (x.coming || !o) {
        d = el('span', 'lc-dot coming');
        d.setAttribute('title', t + ' (coming soon)');
      } else {
        d = el('a', 'lc-dot' + (x.id === l.id ? ' on' : ''));
        d.href = '#learn/' + encodeURIComponent(x.id);
        d.setAttribute('aria-label', t);
        if (x.id === l.id) d.setAttribute('aria-current', 'page');
      }
      nav.appendChild(d);
    });
    nav.appendChild(el('span', 'lc-strip-t', 'Lesson ' + (at + 1) + ' of ' + written.length));
    return nav;
  }
  /* Leaving a lesson for another page (a currency, a story, the calendar,
     another lesson out of order) shows "Back to your lesson" until you go
     back or close it. Held in memory only: a reload forgets it. */
  function courseLessonId() {
    var h = (location.hash || '').split('/');
    if (h[0] !== '#learn' || !h[1]) return '';
    var id = '';
    try { id = decodeURIComponent(h[1]); } catch (e) { id = h[1]; }
    return courseUnitOf(id) && learn.byId[id] ? id : '';
  }
  function initCourseNav() {
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var cur = courseLessonId();
      if (a.matches('.learn-return')) { if (course.ret) course.restoreY = course.ret.y; course.ret = null; return; }
      if (a.matches('.lesson-next, #learn-start, .lc-lesson, .lc-dot, .lesson-arrow')) { course.ret = null; return; }
      if (a.classList.contains('learn-back')) {
        var u = cur && courseUnitOf(cur);
        if (u) { course.open[u.n] = true; course.focusUnit = u.n; }
        course.ret = null;
        return;
      }
      if (!cur || !a.closest('#view-learn, .gl-pop')) return;
      var href = a.getAttribute('href');
      if (href === '#learn/' + encodeURIComponent(cur) || href.charAt(0) !== '#') return;
      course.ret = { id: cur, y: window.scrollY };
    }, true);
  }
  var retPill = null;
  function syncReturnPill() {
    var r = course.ret, here = courseLessonId();
    if (r && here === r.id) { course.ret = null; r = null; }
    if (!r) { if (retPill) retPill.hidden = true; return; }
    var l = learn.byId[r.id];
    if (!l) return;
    if (!retPill) {
      retPill = el('div', 'learn-return-wrap');
      var a = el('a', 'learn-return');
      a.appendChild(el('span', 'lr-k', 'Back to your lesson'));
      a.appendChild(el('span', 'lr-t'));
      var x = el('button', 'learn-return-x');
      x.type = 'button';
      x.setAttribute('aria-label', 'Close');
      x.textContent = '\u00d7';
      x.addEventListener('click', function () { course.ret = null; syncReturnPill(); });
      retPill.appendChild(a);
      retPill.appendChild(x);
      document.body.appendChild(retPill);
    }
    var link = retPill.querySelector('.learn-return');
    link.href = '#learn/' + encodeURIComponent(r.id);
    retPill.querySelector('.lr-t').textContent = l.title;
    var was = retPill.hidden !== false;
    retPill.hidden = false;
    if (was && !calm() && retPill.animate) retPill.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
  function learnScrollBack() {
    if (course.restoreY != null) {
      var y = course.restoreY;
      course.restoreY = null;
      setTimeout(function () { window.scrollTo(0, y); }, 40);
      return;
    }
    if (course.focusUnit && !courseLessonId()) {
      var n = course.focusUnit;
      course.focusUnit = null;
      setTimeout(function () {
        var b = document.querySelector('.lc-row[aria-controls="lc-u' + n + '"]');
        if (b) { b.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); b.focus({ preventScroll: true }); }
      }, 40);
    }
  }
  function slideLessonIn(root) {
    syncLessonArrows();   // the lesson may have rendered after its data arrived
    if (!course.slide) return;
    course.slide = false;
    var dir = course.slideDir || 1;
    course.slideDir = 1;
    if (calm() || !root.animate) return;
    root.animate([{ transform: 'translateX(' + (56 * dir) + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 360, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
  /* Moving between lessons without scrolling to the end (Rami, 2026-12-21):
     swipe left for the next lesson and right for the one before on a touch
     screen; on a desktop, arrows beside the lesson and the arrow keys. */
  function coursePrev(id) {
    var o = courseOrder(), i = o.indexOf(id);
    return i > 0 ? learn.byId[o[i - 1]] : null;
  }
  function goLesson(l, dir) {
    if (!l) return;
    course.slide = true;
    course.slideDir = dir;
    course.ret = null;
    location.hash = '#learn/' + encodeURIComponent(l.id);
  }
  var arrows = null;
  function placeArrows() {
    if (!arrows || arrows.hidden) return;
    var body = $('#learn-body'), box = body && (body.firstElementChild || body);
    if (!box) return;
    var r = box.getBoundingClientRect(), W = document.documentElement.clientWidth;
    var room = Math.min(r.left, W - r.right);
    var gap = room >= 76 ? Math.min(room - 60, 28) : 12;
    arrows.prev.style.left = Math.max(12, r.left - gap - 52) + 'px';
    arrows.next.style.left = Math.min(W - 64, r.right + gap) + 'px';
  }
  function syncLessonArrows() {
    var id = courseLessonId();
    if (!arrows) {
      arrows = { prev: el('a', 'lesson-arrow prev'), next: el('a', 'lesson-arrow next') };
      [['prev', -1], ['next', 1]].forEach(function (d) {
        var a = arrows[d[0]];
        var ic = el('span', 'la-ic');
        ic.setAttribute('aria-hidden', 'true');
        a.appendChild(ic);
        a.appendChild(el('span', 'la-t'));
        a.addEventListener('click', function () { course.slide = true; course.slideDir = d[1]; });
        document.body.appendChild(a);
      });
      window.addEventListener('resize', placeArrows);
      document.addEventListener('keydown', function (e) {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        var t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (t.closest && t.closest('.t-strip, [role="tablist"], .gl-pop')))) return;
        var cur = courseLessonId();
        if (!cur) return;
        var l = e.key === 'ArrowRight' ? courseNext(cur) : coursePrev(cur);
        if (!l) return;
        e.preventDefault();
        goLesson(l, e.key === 'ArrowRight' ? 1 : -1);
      });
      initLessonSwipe();
    }
    var pv = id && coursePrev(id), nx = id && courseNext(id);
    [['prev', pv, 'Previous lesson: '], ['next', nx, 'Next lesson: ']].forEach(function (d) {
      var a = arrows[d[0]], l = d[1];
      a.hidden = !l;
      if (!l) return;
      a.href = '#learn/' + encodeURIComponent(l.id);
      a.setAttribute('aria-label', d[2] + l.title);
      a.querySelector('.la-t').textContent = l.title;
    });
    arrows.hidden = !id;
    if (id) requestAnimationFrame(placeArrows);
  }
  function initLessonSwipe() {
    var body = $('#learn-body');
    if (!body || !('ontouchstart' in window || navigator.maxTouchPoints > 0)) return;
    var g = null;
    function scrollsSideways(n) {
      for (; n && n !== body; n = n.parentElement) {
        if (n.scrollWidth > n.clientWidth + 2) {
          var ox = getComputedStyle(n).overflowX;
          if (ox === 'auto' || ox === 'scroll') return true;
        }
      }
      return false;
    }
    body.addEventListener('touchstart', function (e) {
      g = null;
      if (e.touches.length !== 1 || !courseLessonId()) return;
      var t = e.touches[0], W = window.innerWidth;
      if (t.clientX < 24 || t.clientX > W - 24) return;   // leave the edges to the browser's own back swipe
      if (scrollsSideways(e.target) || (e.target.closest && e.target.closest('input, textarea, select'))) return;
      g = { x: t.clientX, y: t.clientY, dx: 0, mode: null, root: body.firstElementChild };
    }, { passive: true });
    body.addEventListener('touchmove', function (e) {
      if (!g) return;
      var t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
      if (!g.mode) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        g.mode = Math.abs(dx) > Math.abs(dy) * 1.4 ? 'x' : 'y';
      }
      if (g.mode !== 'x') return;
      g.dx = dx;
      var cur = courseLessonId(), has = dx < 0 ? courseNext(cur) : coursePrev(cur);
      var shift = has ? dx * 0.55 : dx * 0.18;   // a soft pull where there is nothing to go to
      if (g.root && !calm()) {
        g.root.style.transition = 'none';
        g.root.style.transform = 'translateX(' + shift + 'px)';
        g.root.style.opacity = String(1 - Math.min(0.35, Math.abs(shift) / 600));
      }
    }, { passive: true });
    function end() {
      if (!g) return;
      var cur = courseLessonId(), d = g.dx, root = g.root, mode = g.mode;
      g = null;
      var l = mode === 'x' && Math.abs(d) > 70 ? (d < 0 ? courseNext(cur) : coursePrev(cur)) : null;
      if (!root) return;
      if (l) {
        root.style.transition = 'transform 0.16s ease-in, opacity 0.16s ease-in';
        root.style.transform = 'translateX(' + (d < 0 ? -80 : 80) + 'px)';
        root.style.opacity = '0';
        setTimeout(function () { root.style.transition = root.style.transform = root.style.opacity = ''; goLesson(l, d < 0 ? 1 : -1); }, calm() ? 0 : 150);
        return;
      }
      root.style.transition = 'transform 0.25s cubic-bezier(.2,.7,.2,1), opacity 0.25s ease';
      root.style.transform = '';
      root.style.opacity = '';
    }
    body.addEventListener('touchend', end, { passive: true });
    body.addEventListener('touchcancel', end, { passive: true });
  }

  /* ---- Scenes: small SVG pictures that teach by moving. Each plays while
     on screen and pauses off it (IntersectionObserver). ---- */
  var SCENES = {};
  var sceneIO = ('IntersectionObserver' in window) ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { var s = e.target._scene; if (s) (e.isIntersecting ? s.play : s.pause)(); });
  }, { threshold: 0.2 }) : null;
  function mountScene(fig, api) {
    fig._scene = api;
    if (sceneIO && !calm()) sceneIO.observe(fig);
  }
  /* Art direction for pictures (Rami, 2026-12-21). A picture is part of the
     lesson, not a figure in a box: no frame, set on the text's left edge.
     Labels sit on the thing they name. Motion tells the story in order,
     cause first, then the effect, one beat at a time; nothing moves for
     decoration; things have weight (coins arc and land, the rope strains
     and settles); the last frame holds so it can be read. One button works
     both ways (tap again to undo). Pilot: money-flow and tug. */
  function artTween(ms, delay, step, done, ease) {   // a small rAF tween for things CSS cannot morph (a rope's curve)
    var t0 = null, e = ease || function (t) { return 1 - Math.pow(1 - t, 3); }, id = 0, stop = false;
    if (calm() || !ms) { step(1); if (done) done(); return { cancel: function () {} }; }
    function f(ts) {
      if (stop) return;
      if (t0 === null) t0 = ts + (delay || 0);
      var t = Math.max(0, Math.min(1, (ts - t0) / ms));
      step(e(t));
      if (t < 1) id = requestAnimationFrame(f); else if (done) done();
    }
    id = requestAnimationFrame(f);
    return { cancel: function () { stop = true; cancelAnimationFrame(id); } };
  }
  function artText(svg, x, y, t, cls, anchor) {
    var n = svgEl('text', { x: x, y: y, 'class': cls, 'text-anchor': anchor || 'start' });
    n.textContent = t;
    svg.appendChild(n);
    return n;
  }
  /* Money goes where it is paid. Two basins of coins. Raising B's rate (the
     cause) lifts B's tag to 4%; then coins arc from A into B (the effect);
     then the line for the price of B's money turns up (what it means). Tap
     again and it all runs back. */
  SCENES['money-flow'] = function () {
    var fig = el('figure', 'scene art art-flow');
    var W = 320, H = 214;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, 'class': 'scene-svg', role: 'img' });
    var desc = 'Two countries, A and B, each holding money in a basin. Both pay 2%. Below, the price of B\u2019s money runs flat.';
    svg.setAttribute('aria-label', desc);
    var moving = !calm() && !!svg.animate;
    var GROUND = 152, BX = { A: 6, B: 194 }, BW = 120, TOP = 70;
    svg.appendChild(svgEl('line', { x1: 0, y1: GROUND, x2: W, y2: GROUND, 'class': 'ar-ground' }));
    var tags = {};
    ['A', 'B'].forEach(function (k) {
      var x = BX[k];
      svg.appendChild(svgEl('path', { d: 'M' + x + ' ' + TOP + ' V' + (GROUND - 12) + ' q0 12 12 12 H' + (x + BW - 12) + ' q12 0 12 -12 V' + TOP, 'class': 'ar-basin' }));
      artText(svg, x, 22, 'Country ' + k, 'ar-name');
      var g = svgEl('g', { 'class': 'ar-tag' });
      g.appendChild(svgEl('rect', { x: x, y: 32, width: 76, height: 24, rx: 12 }));
      var t = svgEl('text', { x: x + 38, y: 49, 'text-anchor': 'middle' });
      t.textContent = 'Pays 2%';
      g.appendChild(t);
      g.style.transformBox = 'fill-box';
      g.style.transformOrigin = 'center bottom';
      svg.appendChild(g);
      tags[k] = { g: g, t: t };
    });
    // coins: 6 across, from the bottom up, inside each basin
    function slot(k, i) { return [BX[k] + 15 + (i % 6) * 18, GROUND - 13 - Math.floor(i / 6) * 17]; }
    var coins = [], i;
    function coin(k, j) {
      var p = slot(k, j), g = svgEl('g', { 'class': 'ar-coin' });
      var c = svgEl('circle', { r: 7.5 });
      g.appendChild(c);
      g.appendChild(svgEl('circle', { r: 4, 'class': 'ar-coin-in' }));
      g.setAttribute('transform', 'translate(' + p[0] + ',' + p[1] + ')');
      svg.appendChild(g);
      var o = { g: g, at: p, k: k, j: j };
      coins.push(o);
      return o;
    }
    for (i = 0; i < 18; i++) coin('A', i);
    for (i = 0; i < 18; i++) coin('B', i);
    var movers = [17, 16, 15, 14, 13, 12].map(function (j) { return coins[j]; });   // A's top coins
    // the price of B's money: a line in time, flat, then turning up
    var CY = 196, CX0 = 6, CX1 = 300, KINK = 196;
    artText(svg, CX0, 176, 'Price of B\u2019s money', 'ar-cap');
    svg.appendChild(svgEl('line', { x1: CX0, y1: CY, x2: CX1, y2: CY, 'class': 'ar-base' }));
    var line = svgEl('path', { 'class': 'ar-line' });
    svg.appendChild(line);
    var dot = svgEl('circle', { r: 4.5, 'class': 'ar-dot' });
    svg.appendChild(dot);
    var res = artText(svg, CX1 + 2, CY - 30, '', 'ar-res', 'end');
    var rise = 0;
    function drawLine(r) {
      rise = r;
      var ex = CX1, ey = CY - 22 * r;
      line.setAttribute('d', 'M' + CX0 + ' ' + CY + ' H' + KINK + ' C' + (KINK + 40) + ' ' + CY + ' ' + (KINK + 60) + ' ' + ey + ' ' + ex + ' ' + ey);
      dot.setAttribute('cx', ex);
      dot.setAttribute('cy', ey);
    }
    drawLine(0);
    var running = [], lineTw = null;
    function track(a) { if (a) running.push(a); return a; }
    function settle() { running.forEach(function (a) { try { a.finish(); } catch (e) { /* done */ } }); running = []; if (lineTw) lineTw.cancel(); }
    function fly(o, to, delay) {   // a coin arcs over and lands with a little give
      var from = o.at;
      o.at = to;
      var end = 'translate(' + to[0] + ',' + to[1] + ')';
      if (!moving) { o.g.setAttribute('transform', end); return; }
      var apex = Math.min(from[1], to[1]) - 70, kf = [];
      for (var s = 0; s <= 12; s++) {
        var t = s / 12, x = from[0] + (to[0] - from[0]) * t;
        var y = (1 - t) * (1 - t) * from[1] + 2 * (1 - t) * t * apex + t * t * to[1];
        kf.push({ transform: 'translate(' + x + 'px,' + y + 'px)' });
      }
      var a = track(o.g.animate(kf, { duration: 820, delay: delay, easing: 'linear', fill: 'backwards' }));
      o.g.setAttribute('transform', end);
      o.g.style.transform = '';
      var inner = o.g.firstChild;
      inner.style.transformBox = 'fill-box';
      inner.style.transformOrigin = 'center bottom';
      track(inner.animate([{ transform: 'scale(1,1)' }, { transform: 'scale(1.18,0.78)' }, { transform: 'scale(1,1)' }],
        { duration: 260, delay: delay + 800, easing: 'ease-out' }));
      if (a) a.onfinish = function () { running = running.filter(function (x) { return x !== a; }); };
    }
    function setTag(k, v, delay) {
      tags[k].t.textContent = 'Pays ' + v + '%';
      tags[k].g.classList.toggle('on', v > 2);
      if (moving) track(tags[k].g.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-9px)' }, { transform: 'translateY(0)' }],
        { duration: 520, delay: delay || 0, easing: 'cubic-bezier(.3,1.5,.5,1)' }));
    }
    var raised = false;
    var bar = el('div', 'scene-ctl');
    var go = el('button', 'scene-btn', 'Raise rates in B');
    go.type = 'button';
    go.setAttribute('aria-pressed', 'false');
    bar.appendChild(go);
    go.addEventListener('click', function () {
      settle();
      raised = !raised;
      go.setAttribute('aria-pressed', raised ? 'true' : 'false');
      var from = rise;
      if (raised) {
        setTag('B', 4, 0);   // 1. the cause
        movers.forEach(function (o, j) { fly(o, slot('B', 18 + j), 520 + j * 180); });   // 2. the money moves
        lineTw = artTween(900, moving ? 1500 : 0, function (t) { drawLine(from + (1 - from) * t); }, function () {   // 3. what it means
          res.textContent = 'Rises';
          if (moving) res.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
        });
        svg.setAttribute('aria-label', 'B now pays 4% while A pays 2%. Money moves from A to B, and the price of B\u2019s money rises.');
      } else {
        setTag('B', 2, 0);
        res.textContent = '';
        movers.slice().reverse().forEach(function (o, j) { fly(o, slot('A', o.j), 420 + j * 120); });
        lineTw = artTween(800, moving ? 1200 : 0, function (t) { drawLine(from * (1 - t)); });
        svg.setAttribute('aria-label', desc);
      }
    });
    fig.appendChild(svg);
    fig.appendChild(bar);
    var intro = false;
    mountScene(fig, {
      play: function () {
        if (!intro && moving) {   // first time on screen: the coins settle into their basins
          intro = true;
          coins.forEach(function (o, j) {
            var p = o.at, n = j % 18;
            o.g.animate([{ transform: 'translate(' + p[0] + 'px,' + (p[1] - 40) + 'px)', opacity: 0 },
              { transform: 'translate(' + p[0] + 'px,' + p[1] + 'px)', opacity: 1 }],
              { duration: 460, delay: n * 28 + (j >= 18 ? 120 : 0), easing: 'cubic-bezier(.5,0,.75,0)', fill: 'backwards' });
          });
        }
        running.forEach(function (a) { if (a.playState === 'paused') a.play(); });
      },
      pause: function () { running.forEach(function (a) { if (a.playState === 'running') a.pause(); }); }
    });
    return fig;
  };
  /* It is always a comparison. Good news lands on each side as weight; the
     rope takes the strain and its marker slides toward the side with more. */
  SCENES['tug'] = function () {
    var fig = el('figure', 'scene art art-tug');
    var W = 320, H = 158;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, 'class': 'scene-svg', role: 'img' });
    var label = 'A rope between country A and country B. Good news on each side pulls the marker toward that side.';
    var moving = !calm() && !!svg.animate;
    var GROUND = 140, AX = 4, BXp = 236, PW = 80, PH = 34, HOOK = GROUND - 22, MID = 160;
    svg.appendChild(svgEl('line', { x1: 0, y1: GROUND, x2: W, y2: GROUND, 'class': 'ar-ground' }));
    svg.appendChild(svgEl('line', { x1: MID, y1: GROUND - 6, x2: MID, y2: GROUND + 6, 'class': 'ar-mid' }));
    var rope = svgEl('path', { 'class': 'ar-rope' });
    svg.appendChild(rope);
    var cards = { A: [], B: [] };
    [['A', AX], ['B', BXp]].forEach(function (s) {
      var k = s[0], x = s[1];
      svg.appendChild(svgEl('rect', { x: x, y: GROUND - PH, width: PW, height: PH, rx: 8, 'class': 'ar-post' }));
      artText(svg, x + PW / 2, GROUND - 12, 'Country ' + k, 'ar-name', 'middle');
      for (var i = 0; i < 3; i++) {
        var g = svgEl('g', { 'class': 'ar-card' });
        var y = GROUND - PH - 4 - (i + 1) * 26;
        g.appendChild(svgEl('rect', { x: x + 2, y: y, width: PW - 4, height: 23, rx: 7 }));
        var t = svgEl('text', { x: x + PW / 2, y: y + 16, 'text-anchor': 'middle' });
        t.textContent = 'Good news';
        g.appendChild(t);
        g.style.opacity = '0';
        svg.appendChild(g);
        cards[k].push(g);
      }
    });
    var flag = svgEl('g', { 'class': 'ar-flag' });
    flag.appendChild(svgEl('path', { d: 'M0 0 V-22 L14 -16 L0 -10' }));
    flag.appendChild(svgEl('circle', { r: 5 }));
    svg.appendChild(flag);
    var res = artText(svg, MID, 32, '', 'ar-res', 'middle');
    var cur = { x: MID, sag: 12 };
    function drawRope(x, sag) {
      cur.x = x; cur.sag = sag;
      var y = HOOK + sag * 0.6;
      rope.setAttribute('d', 'M' + (AX + PW) + ' ' + HOOK + ' Q' + ((AX + PW + x) / 2) + ' ' + (HOOK + sag) + ' ' + x + ' ' + y +
        ' Q' + ((x + BXp) / 2) + ' ' + (HOOK + sag) + ' ' + BXp + ' ' + HOOK);
      flag.setAttribute('transform', 'translate(' + x + ',' + y + ')');
      res.setAttribute('x', Math.max(50, Math.min(W - 50, x)));
      res.setAttribute('y', y - 30);
    }
    drawRope(MID, 12);
    var n = { A: 0, B: 0 }, tw = null, anims = [];
    function show(a, b, instant) {
      if (tw) tw.cancel();
      anims.forEach(function (x) { try { x.finish(); } catch (e) { /* done */ } });
      anims = [];
      var live = moving && !instant, landed = 0;
      [['A', a], ['B', b]].forEach(function (s) {   // 1. the news lands
        var k = s[0];
        cards[k].forEach(function (g, i) {
          var on = i < s[1], was = i < n[k];
          g.style.opacity = on ? '1' : '0';
          if (!live || on === was) return;
          if (on) {
            anims.push(g.animate([{ transform: 'translateY(-46px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1, offset: 0.7 }, { transform: 'translateY(-4px)', offset: 0.85 }, { transform: 'translateY(0)', opacity: 1 }],
              { duration: 520, delay: landed * 140, easing: 'ease-in' }));
            landed++;
          } else anims.push(g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220 }));
        });
        n[k] = s[1];
      });
      var x = MID + (b - a) * 38, sag = Math.max(2, 14 - (a + b) * 2);   // 2. the rope takes the strain
      var x0 = cur.x, s0 = cur.sag;
      var txt = a === b ? 'Even' : a > b ? 'A gains' : 'B gains';
      res.textContent = '';
      tw = artTween(live ? 900 : 0, live ? 260 + landed * 140 : 0, function (t) { drawRope(x0 + (x - x0) * t, s0 + (sag - s0) * t); }, function () {
        res.textContent = txt;   // 3. what it means
        res.setAttribute('class', 'ar-res' + (a === b ? ' even' : ''));
        if (live) res.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
      }, function (t) { return t === 1 ? 1 : 1 - Math.pow(2, -9 * t) * Math.cos(t * 7); });
      svg.setAttribute('aria-label', label + ' Showing: ' + (a === b ? 'even news, the marker in the middle.' : (a > b ? 'better news for A, the marker pulled toward A.' : 'better news for B, the marker pulled toward B.')));
    }
    var opts = [{ t: 'Even news', s: [2, 2] }, { t: 'Good news for A', s: [3, 2] }, { t: 'Better news for B', s: [2, 3] }];
    var bar = el('div', 'scene-ctl'), btns = [];
    opts.forEach(function (o, i) {
      var b = el('button', 'scene-btn', o.t);
      b.type = 'button';
      b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
      b.addEventListener('click', function () {
        if (b.getAttribute('aria-pressed') === 'true') return;
        btns.forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        show(o.s[0], o.s[1]);
      });
      btns.push(b);
      bar.appendChild(b);
    });
    show(2, 2, true);
    fig.appendChild(svg);
    fig.appendChild(bar);
    var intro = false;
    mountScene(fig, {
      play: function () {
        if (intro || !moving) return;
        intro = true;
        n = { A: 0, B: 0 };
        drawRope(MID, 12);
        show(2, 2);
      },
      pause: function () {}
    });
    return fig;
  };
  /* ---- Scene kit (2026-12-21, step 2). A scene is a small SVG drawn tight
     to its parts, a row of buttons, and motion: an intro the first time it
     scrolls into view, and a change you can see on every tap. Motion is CSS
     transitions and the Web Animations API; under reduced motion every
     change lands at once. o = { id, vb: [w, h], label, build(k), show(k, s),
     options: [{ t, s }], start, actions: [{ t, run(k) }], intro(k) }. ---- */
  function cssProp(p) { return p.replace(/[A-Z]/g, function (m) { return '-' + m.toLowerCase(); }); }
  function sceneKit(o) {
    var fig = el('figure', 'scene art scene-' + o.id);
    var svg = svgEl('svg', { viewBox: '0 0 ' + o.vb[0] + ' ' + o.vb[1], 'class': 'scene-svg', role: 'img' });
    var k = { svg: svg, fig: fig, live: !calm() && !!svg.animate, instant: true, idle: [], st: {} };
    k.add = function (tag, attrs, parent) { var n = svgEl(tag, attrs || {}); (parent || svg).appendChild(n); return n; };
    k.text = function (x, y, t, cls, anchor, parent) {
      var n = k.add('text', { x: x, y: y, 'class': cls || 'sc-cap', 'text-anchor': anchor || 'middle' }, parent);
      n.textContent = t;
      return n;
    };
    k.motion = function () { return k.live && !k.instant; };
    // move by CSS transition: k.set(node, {transform: ..., opacity: ...}, ms, delay)
    k.set = function (node, style, ms, delay, ease) {
      var keys = Object.keys(style);
      node.style.transition = k.motion() && ms ? keys.map(function (p) {
        return cssProp(p) + ' ' + ms + 'ms ' + (ease || 'cubic-bezier(.2,.7,.2,1)') + ' ' + (delay || 0) + 'ms';
      }).join(', ') : 'none';
      keys.forEach(function (p) { node.style[p] = style[p]; });
    };
    k.anim = function (node, frames, opts) { return k.motion() && node.animate ? node.animate(frames, opts) : null; };
    k.pop = function (node, delay, size) {
      node.style.transformBox = 'fill-box';
      node.style.transformOrigin = 'center';
      return k.anim(node, [{ transform: 'scale(1)' }, { transform: 'scale(' + (size || 1.18) + ')' }, { transform: 'scale(1)' }],
        { duration: 460, delay: delay || 0, easing: 'ease-out' });
    };
    k.swap = function (node, t, delay) {   // new words fade in
      if (node.textContent === t) return;
      node.textContent = t;
      k.anim(node, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: delay || 0, fill: 'backwards' });
    };
    k.draw = function (path, ms, delay) {   // a line draws itself
      if (!k.motion() || !path.getTotalLength) return;
      var len = path.getTotalLength();
      path.style.strokeDasharray = len + ' ' + len;
      var a = path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: ms || 700, delay: delay || 0, easing: 'ease-out', fill: 'backwards' });
      a.onfinish = function () { path.style.strokeDasharray = ''; };
    };
    k.loop = function (node, frames, opts) {   // idle motion, only while on screen
      if (!k.live) return null;
      opts.iterations = Infinity;
      var a = node.animate(frames, opts);
      a.pause();
      k.idle.push(a);
      return a;
    };
    k.bar = function (x, base, w, h, cls) {   // a bar that grows up from its base
      var r = k.add('rect', { x: x, y: base - h, width: w, height: h, rx: 4, 'class': 'sc-bar ' + (cls || '') });
      r.style.transform = 'scaleY(0)';
      return r;
    };
    k.grow = function (r, f, ms, delay) { k.set(r, { transform: 'scaleY(' + Math.max(0, f) + ')' }, ms || 600, delay); };
    o.build(k);
    var label = o.label;
    svg.setAttribute('aria-label', label);
    fig.appendChild(svg);
    var bar = el('div', 'scene-ctl');
    var btns = [];
    function choose(i, first) {
      k.instant = !!first;
      btns.forEach(function (b, j) { if (b._opt) b.setAttribute('aria-pressed', j === i ? 'true' : 'false'); });
      var opt = (o.options || [])[i];
      if (opt) svg.setAttribute('aria-label', label + ' Showing: ' + opt.t + '.');
      o.show(k, opt ? opt.s : null);
      k.instant = false;
    }
    (o.options || []).forEach(function (op, i) {
      var b = el('button', 'scene-btn', op.t);
      b.type = 'button';
      b._opt = true;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { if (b.getAttribute('aria-pressed') !== 'true') choose(i); else k.pop(svg, 0, 1.015); });
      btns.push(b);
      bar.appendChild(b);
    });
    (o.actions || []).forEach(function (ac) {
      var b = el('button', 'scene-btn primary', ac.t);
      b.type = 'button';
      b.addEventListener('click', function () { k.instant = false; ac.run(k); });
      bar.appendChild(b);
    });
    if (bar.children.length) fig.appendChild(bar);
    choose(o.start == null ? -1 : o.start, true);
    var introDone = false;
    mountScene(fig, {
      play: function () {
        if (!introDone) { introDone = true; if (o.intro) { k.instant = false; o.intro(k); } }
        k.idle.forEach(function (a) { a.play(); });
      },
      pause: function () { k.idle.forEach(function (a) { a.pause(); }); }
    });
    if (!k.live && o.end) o.end(k);   // reduced motion: the finished picture
    return fig;
  }

  /* Unit 1. Expectations move first. Two coins are expected, so the price has
     already risen by the day the box opens. Only the coins nobody expected,
     or the ones missing, move it again. */
  SCENES['priced-in'] = function () {
    var OUT = { 2: ['M206 72 C226 71 262 73 288 72', 72, 'Little change', 'sc-res'], 3: ['M206 72 C214 56 222 50 242 48 C258 46 272 47 288 47', 47, 'Jumps', 'sc-res on'], 1: ['M206 72 C214 90 222 102 242 105 C258 107 272 106 288 106', 106, 'Drops', 'sc-res dn'] };
    var SLOT = [[56, 70], [56, 48], [56, 26]];
    return sceneKit({
      id: 'priced', vb: [300, 150], start: 0,
      label: 'A closed box and two outlines for the two coins people expect. The price rises before the box opens. When it opens, the price only moves if there are more or fewer coins than expected.',
      options: [{ t: 'As expected', s: 2 }, { t: 'Bigger than expected', s: 3 }, { t: 'Smaller than expected', s: 1 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: 136, x2: 104, y2: 136, 'class': 'ar-ground' });
        [0, 1].forEach(function (i) { k.add('circle', { cx: SLOT[i][0], cy: SLOT[i][1], r: 11, 'class': 'a3-slot' }); });
        k.text(73, 63, 'Expected', 'sc-cap', 'start');
        k.coins = SLOT.map(function () { var c = kCoin(k, 0, 0, 9.5); kPlace(k, c, [56, 114]); return c; });
        k.add('rect', { x: 28, y: 96, width: 56, height: 40, rx: 4, 'class': 'ar-weight' });
        k.add('rect', { x: 51, y: 96, width: 10, height: 40, 'class': 'a3-ribbon' });
        k.lid = k.add('g', {});
        k.add('rect', { x: 23, y: 86, width: 66, height: 12, rx: 4, 'class': 'ar-weight' }, k.lid);
        k.add('rect', { x: 51, y: 86, width: 10, height: 12, 'class': 'a3-ribbon' }, k.lid);
        k.lid.style.transformOrigin = '23px 98px';
        k.add('line', { x1: 206, y1: 22, x2: 206, y2: 122, 'class': 'ar-agreed' });
        k.text(206, 140, 'The box opens', 'sc-cap');
        k.early = k.add('path', { d: 'M128 118 C158 116 176 80 206 72', 'class': 'ar-line' });
        k.text(128, 14, 'Price of the currency', 'sc-cap', 'start');
        k.after = k.add('path', { d: OUT[2][0], 'class': 'ar-line' });
        k.dot = k.add('circle', { cx: 288, cy: 0, r: 5, 'class': 'ar-dot' });
        k.res = k.text(294, 0, '', 'sc-res', 'end');
      },
      intro: function (k) { k.draw(k.early, 900); k.st.open(1000); },
      show: function (k, n) {
        k.st.open = function (wait) {
          var o = OUT[n];
          k.coins.forEach(function (c, i) {
            if (k.motion()) kPlace(k, c, [56, 114]);
            c.style.opacity = i < n ? '1' : '0';
            kFly(k, c, i < n ? SLOT[i] : [56, 114], 16, 620, wait + 200 + i * 160);
          });
          k.set(k.lid, { transform: 'rotate(-98deg)' }, 0);
          k.anim(k.lid, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-98deg)' }], { duration: 420, delay: wait, easing: 'cubic-bezier(.3,1.6,.5,1)', fill: 'backwards' });
          k.after.setAttribute('d', o[0]);
          k.draw(k.after, 700, wait + 1000);
          k.dot.setAttribute('cy', o[1]);
          k.anim(k.dot, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: wait + 1600, fill: 'backwards' });
          k.res.setAttribute('y', o[1] - 12);
          k.res.setAttribute('class', o[3]);
          k.res.textContent = o[2];
          k.anim(k.res, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: wait + 1700, fill: 'backwards' });
        };
        k.st.open(0);
      }
    });
  };




  /* Unit 2. The goal. Inflation is a pot on the stove: spending is the flame,
     and the bank's rate is the knob that turns it down. */
  SCENES['thermostat'] = function () {
    return sceneKit({
      id: 'thermo', vb: [300, 152], start: 0,
      label: 'A pot on a flame, with a line for the 2% goal. When people spend more the pot boils over. Turning the interest rate up makes the flame smaller and the pot settles.',
      options: [{ t: 'On target', s: [0.5, 0.7, -45] }, { t: 'Prices run hot', s: [1, 1.2, -45] }, { t: 'Rates go up', s: [0.58, 0.4, 45] }],
      build: function (k) {
        k.res = k.text(114, 14, '', 'sc-res');
        k.lid = k.add('g', {});
        k.add('path', { d: 'M60 50 Q114 26 168 50 Z', 'class': 'a2-weight' }, k.lid);
        k.add('circle', { cx: 114, cy: 34, r: 5, 'class': 'a2-weight' }, k.lid);
        k.add('path', { d: 'M62 54 V98 q0 12 12 12 H154 q12 0 12 -12 V54 Z', 'class': 'a3-pot' });
        k.soup = k.add('path', { d: 'M65 56 H163 V98 q0 9 -9 9 H74 q-9 0 -9 -9 Z', 'class': 'a3-soup' });
        k.soup.style.transformBox = 'fill-box';
        k.soup.style.transformOrigin = 'center bottom';
        [[86, 0], [112, 500], [140, 950]].forEach(function (b) {
          var c = k.add('circle', { cx: b[0], cy: 102, r: 3.5, 'class': 'a3-bubble' });
          k.loop(c, [{ transform: 'translateY(0)', opacity: 0 }, { opacity: 0.8, offset: 0.3 }, { transform: 'translateY(-18px)', opacity: 0 }], { duration: 1500, delay: -b[1], easing: 'ease-out' });
        });
        k.drips = ['M61 56 V76', 'M167 56 V88'].map(function (d) { return k.add('path', { d: d, 'class': 'a3-drip' }); });
        k.add('line', { x1: 54, y1: 81, x2: 166, y2: 81, 'class': 'ar-agreed' });
        k.text(0, 86, 'Goal 2%', 'sc-cap', 'start');
        k.flames = [84, 114, 144].map(function (x) {
          var g = k.add('g', {});
          g.style.transformOrigin = x + 'px 142px';
          var f = k.add('path', { d: 'M' + x + ' 114 C' + (x + 13) + ' 126 ' + (x + 11) + ' 142 ' + x + ' 142 C' + (x - 11) + ' 142 ' + (x - 13) + ' 126 ' + x + ' 114 Z', 'class': 'a3-flame' }, g);
          f.style.transformOrigin = x + 'px 142px';
          k.loop(f, [{ transform: 'scale(1,1)' }, { transform: 'scale(.9,1.08)' }, { transform: 'scale(1,1)' }], { duration: 620 + x });
          return g;
        });
        k.add('line', { x1: 56, y1: 145, x2: 172, y2: 145, 'class': 'a2-post' });
        k.text(180, 149, 'Spending', 'sc-cap', 'start');
        k.text(240, 14, 'Interest rate', 'sc-name');
        k.add('circle', { cx: 240, cy: 64, r: 30, 'class': 'a3-knob' });
        k.knob = k.add('line', { x1: 240, y1: 60, x2: 240, y2: 41, 'class': 'a2-bar' });
        k.knob.style.transformOrigin = '240px 64px';
        k.text(204, 114, 'Low', 'sc-cap');
        k.text(278, 114, 'High', 'sc-cap');
      },
      show: function (k, s) {
        var hot = s[0] > 0.9, up = s[2] > 0;
        k.set(k.knob, { transform: 'rotate(' + s[2] + 'deg)' }, 700, 0, 'cubic-bezier(.3,1.4,.5,1)');   // 1. the knob
        k.flames.forEach(function (f, i) { k.set(f, { transform: 'scale(' + s[1] + ')' }, 600, (up ? 500 : 0) + i * 60); });   // 2. the flame
        k.set(k.soup, { transform: 'scaleY(' + s[0] + ')' }, 900, up ? 950 : 450);   // 3. the pot
        k.soup.setAttribute('class', 'a3-soup' + (hot ? ' hot' : ''));
        k.set(k.lid, { transform: hot ? 'translateY(-7px) rotate(-5deg)' : 'none' }, 500, hot ? 1100 : 900, 'cubic-bezier(.3,1.8,.5,1)');
        k.lid.style.transformOrigin = '114px 50px';
        k.drips.forEach(function (d, i) { k.set(d, { opacity: hot ? '1' : '0' }, 400, hot ? 1250 + i * 150 : 0); });
        k.res.setAttribute('class', 'sc-res' + (hot ? ' dn' : ' on'));
        k.swap(k.res, hot ? 'Inflation too hot' : up ? 'Inflation cooling' : 'Inflation on goal', 900);
      }
    });
  };




  /* Unit 2. The eight goals. A bank with one number has a bullseye; a bank
     with a range has a hammock slung between its two ends. */
  SCENES['targets'] = function () {
    var X0 = 122, PX = 55, RH = 23, ROWS = [['United States', 2, 2, 1], ['Euro area', 2, 2, 1], ['United Kingdom', 2, 2, 1], ['Japan', 2, 2, 1],
      ['Switzerland', 0, 2, 0], ['Canada', 1, 3, 1], ['Australia', 2, 3, 0], ['New Zealand', 1, 3, 1]];
    function x(v) { return X0 + v * PX; }
    return sceneKit({
      id: 'targets', vb: [300, 212], start: null,
      label: 'The inflation goals of the eight central banks on a line from 0% to 3%. Most have a bullseye at 2%. Some have a hammock stretched over a range.',
      options: [{ t: 'Aim at 2%', s: 'pt' }, { t: 'Allow a range', s: 'band' }],
      build: function (k) {
        k.add('line', { x1: x(2), y1: 0, x2: x(2), y2: 188, 'class': 'ar-base' });
        k.add('line', { x1: X0 - 6, y1: 190, x2: x(3) + 6, y2: 190, 'class': 'ar-ground' });
        [0, 1, 2, 3].forEach(function (v) { k.text(x(v), 208, v + '%', 'sc-cap'); });
        k.rows = ROWS.map(function (r, i) {
          var y = 12 + i * RH, g = k.add('g', {}), net = null, dot = null, a = x(r[1]), b = x(r[2]);
          k.text(X0 - 14, y + 5, r[0], 'sc-lbl', 'end', g);
          if (a < b) {
            net = k.add('path', { d: 'M' + a + ' ' + (y - 6) + ' Q' + (a + b) / 2 + ' ' + (y + 22) + ' ' + b + ' ' + (y - 6), 'class': 'a3-net' }, g);
            net.style.transformOrigin = (a + b) / 2 + 'px ' + (y - 6) + 'px';
            [a, b].forEach(function (p) { k.add('line', { x1: p, y1: y - 8, x2: p, y2: y + 8, 'class': 'a2-post' }, g); });
          }
          if (r[3]) {
            dot = k.add('g', {}, g);
            k.add('circle', { cx: x(2), cy: y, r: 8.5, 'class': 'a3-bull' }, dot);
            k.add('circle', { cx: x(2), cy: y, r: 3.5, 'class': 'a2-ball' }, dot);
            dot.style.transformBox = 'fill-box';
            dot.style.transformOrigin = 'center';
          }
          return { g: g, net: net, dot: dot };
        });
        k.sway = function (r, d) { k.anim(r.net, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(1.5)' }, { transform: 'scaleY(.7)' }, { transform: 'scaleY(1.2)' }, { transform: 'scaleY(1)' }], { duration: 900, delay: d, easing: 'ease-in-out' }); };
      },
      intro: function (k) {
        k.rows.forEach(function (r, i) {
          if (r.dot) k.anim(r.dot, [{ transform: 'translateY(-60px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1, offset: 0.7 }, { transform: 'translateY(-4px)', offset: 0.85 }, { transform: 'translateY(0)' }], { duration: 600, delay: 100 + i * 90, easing: 'ease-in', fill: 'backwards' });
          if (r.net) k.sway(r, 520 + i * 90);
        });
      },
      show: function (k, s) {
        k.rows.forEach(function (r, i) {
          var on = !s || (s === 'pt' ? !!r.dot : !!r.net);
          k.set(r.g, { opacity: on ? '1' : '0.22' }, 350, i * 40);
          if (!on || !s) return;
          if (s === 'pt') k.pop(r.dot, 200 + i * 60, 1.35); else k.sway(r, 200 + i * 60);
        });
      }
    });
  };

  /* Unit 3. Headline and core. Food and energy are the two that will not sit
     still: with them in the basket the line it leaves is jumpy, without
     them it is calm. */
  SCENES['core'] = function () {
    var G = 146;
    var JUMPY = 'M2 74 L14 40 L26 82 L38 30 L50 70 L62 24 L74 78 L86 36 L98 66 L112 50', CALM = 'M2 60 C30 58 80 52 112 50';
    return sceneKit({
      id: 'core', vb: [300, 152], start: 0,
      label: 'A basket holding rent, goods and services, with food and energy bouncing on top. The line it leaves is jumpy. With food and energy taken out, the line is smooth.',
      options: [{ t: 'Everything', s: 0 }, { t: 'Without food and energy', s: 1 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: G, x2: 300, y2: G, 'class': 'ar-ground' });
        k.name = k.text(2, 14, '', 'sc-res', 'start');
        k.line = k.add('path', { d: JUMPY, 'class': 'ar-line' });
        function tile(w, t, cls) {
          var g = k.add('g', { 'class': 'a3-tile ' + (cls || '') }), h = k.add('g', {}, g);
          k.add('rect', { x: 0, y: 0, width: w, height: 28, rx: 7 }, h);
          k.text(w / 2, 19, t, '', 'middle', h);
          g._in = h;
          return g;
        }
        k.hop = [tile(48, 'Food', 'hop'), tile(60, 'Energy', 'hop')];
        k.hop.forEach(function (g, i) {
          k.loop(g._in, [{ transform: 'translateY(0) rotate(0deg)', easing: 'ease-out' }, { transform: 'translateY(' + (i ? -18 : -12) + 'px) rotate(' + (i ? 5 : -5) + 'deg)', easing: 'ease-in' }, { transform: 'translateY(0) rotate(0deg)' }], { duration: i ? 760 : 620 });
          g._in.style.transformBox = 'fill-box';
          g._in.style.transformOrigin = 'center';
        });
        k.add('path', { d: 'M112 72 H298 L290 ' + (G - 8) + ' q-1 7 -8 7 H128 q-7 0 -8 -7 Z', 'class': 'ar-basin' });
        k.add('path', { d: 'M116 124 H294 M118 134 H292', 'class': 'a3-weave' });
        [[44, 'Rent'], [54, 'Goods'], [66, 'Services']].reduce(function (x, t) { kPlace(k, tile(t[0], t[1]), [x, 86]); return x + t[0] + 4; }, 119);
        k.add('line', { x1: 112, y1: 50, x2: 112, y2: 72, 'class': 'a2-post' });
        k.add('circle', { cx: 112, cy: 50, r: 5, 'class': 'ar-dot' });
      },
      intro: function (k) { k.draw(k.line, 1200); },
      show: function (k, s) {
        k.hop.forEach(function (g, i) { kFly(k, g, s ? [[0, 51][i], G - 30] : [[146, 206][i], 42], 40, 700, i * 160); });
        k.set(k.hop[0], { opacity: s ? '0.55' : '1' }, 500);
        k.set(k.hop[1], { opacity: s ? '0.55' : '1' }, 500);
        k.line.setAttribute('d', s ? CALM : JUMPY);
        k.draw(k.line, 1000, 800);
        k.name.setAttribute('class', 'sc-res' + (s ? ' on' : ''));
        k.swap(k.name, s ? 'Core' : 'Headline', 800);
      }
    });
  };

  /* Unit 3. The yearly figure is the twelve months on the belt. When the big
     one from a year ago falls off the end, the figure drops, though the
     month that came on was an ordinary one. */
  SCENES['base-effect'] = function () {
    var V = [7, 2, 3, 2, 3, 2, 2, 3, 2, 3, 2, 3, 3], W = 21, X0 = 44, B = 92, PU = 7.5;
    return sceneKit({
      id: 'base', vb: [300, 144], start: 0,
      label: 'A belt carrying twelve months of price rises. A month later the big one from a year ago falls off the end, an ordinary one comes on, and the yearly figure falls.',
      options: [{ t: 'This month', s: 0 }, { t: 'One month later', s: 1 }],
      build: function (k) {
        k.text(X0, 14, 'One big month a year ago', 'sc-cap', 'start');
        k.blocks = V.map(function (v, i) {
          var g = k.add('g', {});
          k.add('rect', { x: 0, y: -v * PU, width: W - 4, height: v * PU, rx: 4, 'class': i ? 'a3-month' : 'a3-month big' }, g);
          return g;
        });
        k.add('rect', { x: X0 - 6, y: B, width: 300 - X0 + 6, height: 14, rx: 7, 'class': 'a2-table' });
        k.wheels = [0, 1, 2, 3, 4, 5].map(function (i) {
          var cx = X0 + 1 + i * 49.4, g = k.add('g', {});
          k.add('circle', { cx: cx, cy: B + 7, r: 4.5, 'class': 'a3-wheel' }, g);
          k.add('line', { x1: cx, y1: B + 3, x2: cx, y2: B + 11, 'class': 'a3-spoke' }, g);
          g.style.transformOrigin = cx + 'px ' + (B + 7) + 'px';
          return g;
        });
        k.tot = k.text(X0, 132, '', 'sc-res on', 'start');
      },
      show: function (k, s) {
        k.wheels.forEach(function (w) { k.set(w, { transform: 'rotate(' + (s ? -270 : 0) + 'deg)' }, 900); });
        k.blocks.forEach(function (g, i) {
          var x = X0 + (i - s) * W;
          if (!i) {   // the big one: along the belt, over the end, down
            k.set(g, { transform: s ? 'translate(16px,138px) rotate(-14deg)' : 'translate(' + x + 'px,' + B + 'px)' }, 0);
            k.anim(g, s ? [{ transform: 'translate(' + X0 + 'px,' + B + 'px) rotate(0deg)' }, { transform: 'translate(24px,' + B + 'px) rotate(0deg)', offset: 0.6, easing: 'ease-in' }, { transform: 'translate(16px,138px) rotate(-14deg)' }]
              : [{ transform: 'translate(16px,138px) rotate(-14deg)' }, { transform: 'translate(24px,' + (B - 14) + 'px) rotate(0deg)', offset: 0.5 }, { transform: 'translate(' + X0 + 'px,' + B + 'px) rotate(0deg)' }], { duration: 1300 });
          } else k.set(g, { transform: 'translate(' + (i === 12 && !s ? 306 : x) + 'px,' + B + 'px)', opacity: i === 12 && !s ? '0' : '1' }, 850, 0, 'ease-in-out');
        });
        var sum = V.slice(s, 12 + s).reduce(function (a, b) { return a + b; }, 0) / 10;
        k.swap(k.tot, 'Yearly figure: ' + sum.toFixed(1) + '%', 1200);
      }
    });
  };

  /* Unit 3. A jobs report is a stool on three legs. A strong headline is one
     leg: if the other two are short, it does not stand level. */
  SCENES['jobs-mixed'] = function () {
    var G = 116, X = [46, 150, 254], TOP = 48, A = 9;
    var NAMES = ['New jobs', 'Jobless rate', 'Pay growth'];
    function drop(x) { return Math.tan(A * Math.PI / 180) * (x - X[0]); }
    return sceneKit({
      id: 'jobs', vb: [300, 154], start: 0,
      label: 'A stool with three legs: new jobs, the jobless rate and pay growth. In a strong report it stands level. In a mixed report new jobs are strong, the other two legs are short, and it tips.',
      options: [{ t: 'Strong report', s: 1 }, { t: 'Mixed report', s: 0 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: G, x2: 300, y2: G, 'class': 'ar-ground' });
        k.legs = X.map(function (x) {
          var r = k.add('rect', { x: x - 7, y: TOP, width: 14, height: G - TOP, rx: 3, 'class': 'a3-leg' });
          r.style.transformOrigin = x + 'px ' + G + 'px';
          return r;
        });
        k.seat = k.add('g', {});
        k.seat.style.transformOrigin = X[0] + 'px ' + TOP + 'px';
        k.add('rect', { x: 18, y: TOP - 12, width: 264, height: 15, rx: 7, 'class': 'a2-table' }, k.seat);
        k.ball = k.add('g', {}, k.seat);
        kCoin(k, 0, 0, 13, k.ball);
        k.ball.style.transform = 'translate(150px,' + (TOP - 25) + 'px)';
        k.says = X.map(function (x, i) { k.text(x, 133, NAMES[i], 'sc-name'); return k.text(x, 150, '', 'sc-res'); });
      },
      intro: function (k) { k.legs.forEach(function (l, i) { k.anim(l, [{ transform: 'scaleY(.9)' }, { transform: 'scaleY(1.03)' }, { transform: 'scaleY(1)' }], { duration: 500, delay: i * 120 }); }); },
      show: function (k, ok) {
        k.legs.forEach(function (l, i) {   // 1. two legs give way
          k.set(l, { transform: ok || !i ? 'scaleY(1)' : 'scaleY(' + (1 - drop(X[i]) / (G - TOP)) + ')' }, 600, 0, 'cubic-bezier(.3,1.3,.5,1)');
          l.setAttribute('class', 'a3-leg' + (ok || !i ? '' : ' weak'));
          k.says[i].setAttribute('class', 'sc-res' + (ok || !i ? ' on' : ' dn'));
          k.swap(k.says[i], i === 0 ? 'Many' : i === 1 ? (ok ? 'Falling' : 'Rising') : (ok ? 'Solid' : 'Slowing'), 200 + i * 120);
        });
        k.set(k.seat, { transform: ok ? 'none' : 'rotate(' + A + 'deg)' }, 600, 0, 'cubic-bezier(.3,1.3,.5,1)');
        k.set(k.ball, { transform: 'translate(' + (ok ? 150 : 266) + 'px,' + (TOP - 25) + 'px)' }, 900, ok ? 200 : 450, 'cubic-bezier(.5,0,.6,1)');   // 2. what sat on it rolls
      }
    });
  };


  /* Unit 3. Growth numbers look backward. Surveys and jobs drop in by post
     right after each month; GDP comes by snail, weeks after the quarter. */
  SCENES['timeline'] = function () {
    var MW = 60, AX = 44, S = [66, 126, 186], J = [76, 136, 196], END = 180, GX = 246, T = 3600;
    return sceneKit({
      id: 'time', vb: [300, 146], start: null,
      label: 'Five months on a line. Envelopes with business surveys and jobs reports drop in soon after each month. GDP for the quarter arrives on a snail, weeks after the quarter ends.',
      actions: [{ t: 'Play the quarter', run: function (k) { k.play(); } }],
      build: function (k) {
        k.quart = k.add('rect', { x: 0, y: 4, width: 3 * MW, height: 34, rx: 8, 'class': 'a2-pond' });
        k.text(6, 17, 'The quarter', 'sc-cap', 'start');
        ['Jan', 'Feb', 'Mar', 'Apr', 'May'].forEach(function (m, i) { k.text(i * MW + MW / 2, 33, m, 'sc-lbl'); });
        k.add('line', { x1: 0, y1: AX, x2: 300, y2: AX, 'class': 'ar-ground' });
        k.text(0, 71, 'Surveys', 'sc-cap', 'start');
        k.text(0, 97, 'Jobs', 'sc-cap', 'start');
        k.text(0, 135, 'GDP', 'sc-cap', 'start');
        function post(x, y) {
          var g = k.add('g', { 'class': 'a3-post' });
          k.add('rect', { x: x - 11, y: y - 8, width: 22, height: 16, rx: 2.5 }, g);
          k.add('path', { d: 'M' + (x - 10) + ' ' + (y - 6) + ' L' + x + ' ' + (y + 2) + ' L' + (x + 10) + ' ' + (y - 6) }, g);
          return { g: g, x: x };
        }
        k.mail = S.map(function (x) { return post(x + 6, 66); }).concat(J.map(function (x) { return post(x + 6, 92); }));
        k.trail = k.add('line', { x1: END, y1: 138, x2: GX, y2: 138, 'class': 'a3-slime' });
        k.snail = k.add('g', {});
        k.add('path', { d: 'M-18 0 Q-14 -8 -4 -8 H12 Q15 -20 21 -20 Q27 -19 25 -12 Q23 0 14 0 Z', 'class': 'a3-snail' }, k.snail);
        k.add('path', { d: 'M20 -19 L18 -27 M24 -18 L27 -26', 'class': 'a3-horn' }, k.snail);
        k.shell = k.add('circle', { cx: -1, cy: -15, r: 13, 'class': 'a2-new' }, k.snail);
        k.add('path', { d: 'M-1 -15 a3 3 0 0 1 5 2 a6 6 0 0 1 -11 1 a8.5 8.5 0 0 1 14 -9', 'class': 'a3-swirl' }, k.snail);
        k.snail.style.transform = 'translate(' + GX + 'px,138px)';
        k.late = k.text(172, 135, 'Weeks later', 'sc-res dn', 'end');
        k.loop(k.shell, [{ transform: 'scale(1)' }, { transform: 'scale(1.04,.97)' }, { transform: 'scale(1)' }], { duration: 1400 });
        k.shell.style.transformOrigin = '-1px -3px';
        k.play = function () {
          if (!k.live) return;
          function at(x) { return x / GX * T; }
          k.quart.style.transformOrigin = '0 0';
          k.quart.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: at(END), easing: 'linear' });
          k.mail.forEach(function (m) {
            m.g.animate([{ transform: 'translateY(-46px) rotate(-8deg)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1, offset: 0.7 }, { transform: 'translateY(-4px)', offset: 0.85 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 480, delay: at(m.x), easing: 'ease-in', fill: 'backwards' });
            m.g.style.transformBox = 'fill-box';
          });
          var w = { duration: 2400, delay: at(END), easing: 'linear', fill: 'backwards' };
          k.snail.animate([{ transform: 'translate(' + END + 'px,138px)', opacity: 0 }, { opacity: 1, offset: 0.08 }, { transform: 'translate(' + GX + 'px,138px)', opacity: 1 }], w);
          k.trail.style.transformOrigin = END + 'px 0';
          k.trail.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], w);
          k.late.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: at(END) + 2400, fill: 'backwards' });
        };
      },
      intro: function (k) { k.play(); },
      show: function () {}
    });
  };

  /* Unit 3. A quarter's growth and the same thing as a yearly pace: about
     four quarters' worth. */
  SCENES['yearly-pace'] = function () {   // redrawn 2026-12-21: a staircase across the year
    var BASE = 92, STEP = 16, X0 = 8, BW = 64, GAP = 8;
    return sceneKit({
      id: 'pace', vb: [300, 110], start: 0,
      label: 'Growth of 0.5% in one quarter, and the same growth as a yearly pace: four quarters\u2019 worth stacked up, about 2%.',
      options: [{ t: 'On the quarter', s: 1 }, { t: 'As a yearly pace', s: 4 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: BASE, x2: 300, y2: BASE, 'class': 'sc-axis' });
        k.blocks = [0, 1, 2, 3].map(function (i) {
          var x = X0 + i * (BW + GAP), h = STEP * (i + 1);
          k.add('rect', { x: x, y: BASE - h, width: BW, height: h, rx: 6, 'class': 'sc-slot' });
          k.text(x + BW / 2, 106, 'Q' + (i + 1), 'sc-cap');
          var b = k.add('rect', { x: x, y: BASE - h, width: BW, height: h, rx: 6, 'class': 'sc-block' });
          b.style.transformBox = 'fill-box';
          b.style.transformOrigin = 'bottom';
          return b;
        });
        k.q = k.text(X0, 18, '0.5% in one quarter', 'sc-res on', 'start');
        k.y = k.text(300 - 4, 18, 'About 2% a year', 'sc-res on', 'end');
      },
      show: function (k, n) {
        k.blocks.forEach(function (b, i) {
          var on = i < n;
          k.set(b, { transform: on ? 'scaleY(1)' : 'scaleY(0)', opacity: on ? '1' : '0' }, 520, on && i ? 200 + (i - 1) * 260 : 0, 'cubic-bezier(.3,1.4,.5,1)');
        });
        k.set(k.q, { opacity: n === 1 ? '1' : '0' }, 300, n === 1 ? 200 : 0);
        k.set(k.y, { opacity: n > 1 ? '1' : '0' }, 400, n > 1 ? 1000 : 0);
      }
    });
  };
  /* ---- Pictures for the nine lessons written 2026-12-21. Same art rules:
     no frame, labels on the things, cause first, then the effect. ---- */
  function kCoin(k, x, y, r, parent) {
    var g = k.add('g', { 'class': 'ar-coin' }, parent);
    k.add('circle', { cx: x, cy: y, r: r }, g);
    k.add('circle', { cx: x, cy: y, r: r * 0.55, 'class': 'ar-coin-in' }, g);
    g.style.transformBox = 'fill-box';
    g.style.transformOrigin = 'center';
    return g;
  }
  function kPlace(k, node, p) { node._at = p; node.setAttribute('transform', 'translate(' + p[0] + ',' + p[1] + ')'); }
  function kFly(k, node, to, lift, ms, delay) {   // a thing thrown: it arcs from where it is and stays where it lands
    var a = node._at || to, kf = [], ay = Math.min(a[1], to[1]) - lift;
    kPlace(k, node, to);
    if (!k.motion() || (a[0] === to[0] && a[1] === to[1])) return;
    if (node._fly) node._fly.cancel();
    for (var i = 0; i <= 14; i++) {
      var t = i / 14, u = 1 - t;
      kf.push({ transform: 'translate(' + (a[0] * u + to[0] * t) + 'px,' + (lift ? u * u * a[1] + 2 * u * t * ay + t * t * to[1] : a[1] * u + to[1] * t) + 'px)' });
    }
    node._fly = node.animate(kf, { duration: ms, delay: delay || 0, easing: lift ? 'linear' : 'cubic-bezier(.3,1.2,.5,1)', fill: 'backwards' });
  }
  /* The forecast is a high-jump bar. The result jumps: over it, onto it or
     under it. The last reading is a mark on the post. */
  SCENES['three-numbers'] = function () {
    var G = 124, BAR = 66, X = 124;
    return sceneKit({
      id: 'three', vb: [300, 132], start: 0,
      label: 'A high-jump bar set at the forecast, with last time marked lower on the post. The result jumps and clears the bar, meets it or falls short.',
      options: [{ t: 'Beat', s: 34 }, { t: 'In line', s: BAR - 11 }, { t: 'Miss', s: 98 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: G, x2: 300, y2: G, 'class': 'ar-ground' });
        [80, 222].forEach(function (x) { k.add('line', { x1: x, y1: 20, x2: x, y2: G, 'class': 'a2-post' }); });
        k.barr = k.add('line', { x1: 74, y1: BAR, x2: 228, y2: BAR, 'class': 'a2-bar' });
        k.text(234, BAR + 5, 'Forecast', 'sc-cap', 'start');
        k.add('line', { x1: 215, y1: 88, x2: 229, y2: 88, 'class': 'a2-notch' });
        k.text(234, 93, 'Last time', 'sc-cap', 'start');
        k.trail = k.add('path', { d: '', 'class': 'a2-trail' });
        k.ball = k.add('g', {});
        k.add('circle', { cx: 0, cy: 0, r: 10, 'class': 'a2-ball' }, k.ball);
        kPlace(k, k.ball, [20, G - 11]);
        k.say = k.text(X + 14, 0, '', 'sc-res', 'start');
        k.ball.parentNode.appendChild(k.ball);
      },
      intro: function (k) { kPlace(k, k.ball, [20, G - 11]); k.st.jump(); },
      show: function (k, y) {
        k.st.jump = function () {
          if (k.motion()) kPlace(k, k.ball, [20, G - 11]);
          kFly(k, k.ball, [X, y], 14, 760, 150);
          k.trail.setAttribute('d', 'M20 ' + (G - 11) + ' Q' + ((20 + X) / 2) + ' ' + (y - 14) + ' ' + X + ' ' + y);
          k.anim(k.trail, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 800, fill: 'backwards' });
          if (y === BAR - 11) k.anim(k.barr, [{ transform: 'none' }, { transform: 'translateY(4px)' }, { transform: 'none' }], { duration: 300, delay: 890 });
          k.say.setAttribute('y', y + 5);
          k.say.setAttribute('class', 'sc-res' + (y < 50 ? ' on' : y > BAR ? ' dn' : ''));
          k.swap(k.say, y < 50 ? 'A beat' : y > BAR ? 'A miss' : 'No surprise', 900);
        };
        k.st.jump();
      }
    });
  };
  /* Two months stacked. The bottom block is shaved down, the top one drops,
     and the pair stands lower than the line it first reached. */
  SCENES['revision'] = function () {
    var G = 126, X = 92, W = 116, L = 50, T = 40, CUT = 26;
    return sceneKit({
      id: 'revision', vb: [300, 134], start: 0,
      label: 'This month stacked on last month. When last month is revised down, the stack drops below the height it first reached.',
      options: [{ t: 'First look', s: 0 }, { t: 'After the revision', s: 1 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: G, x2: 300, y2: G, 'class': 'ar-ground' });
        k.lo = k.add('rect', { x: X, y: G - L, width: W, height: L, rx: 6, 'class': 'a2-old' });
        k.lo.style.transformBox = 'fill-box'; k.lo.style.transformOrigin = 'bottom';
        k.loT = k.text(X + W / 2, G - L / 2 + 5, 'Last month', 'sc-lbl strong');
        k.hi = k.add('g', {});
        k.add('rect', { x: X, y: G - L - T - 2, width: W, height: T, rx: 6, 'class': 'a2-new' }, k.hi);
        k.text(X + W / 2, G - L - T / 2 + 3, 'This month', 'a2-on', 'middle', k.hi);
        k.add('line', { x1: X - 16, y1: G - L - T - 5, x2: 300, y2: G - L - T - 5, 'class': 'sc-tick' });
        k.text(300, G - L - T - 12, 'First look', 'sc-cap', 'end');
        k.cut = k.text(X - 8, G - 8, '', 'sc-res dn', 'end');
        k.weak = k.text(X + W + 12, G - L - T + 20, '', 'sc-res dn', 'start');
      },
      show: function (k, s) {
        k.set(k.lo, { transform: 'scaleY(' + (s ? (L - CUT) / L : 1) + ')' }, 420);
        k.set(k.loT, { transform: s ? 'translateY(' + CUT / 2 + 'px)' : 'none' }, 420);
        k.set(k.hi, { transform: s ? 'translateY(' + CUT + 'px)' : 'none' }, 520, s ? 380 : 0, s ? 'cubic-bezier(.5,0,.6,1.35)' : undefined);
        k.swap(k.cut, s ? 'Revised' : '', 200);
        k.swap(k.weak, s ? 'Weaker' : '', 950);
      }
    });
  };
  /* Each rate is a magnet. The stronger one pulls the money over, and a
     wider gap pulls more of it. */
  SCENES['rate-gap'] = function () {
    var CY = 74;
    function mid(i) { return [141 + (i % 2) * 18, CY - 36 + Math.floor(i / 2) * 18]; }
    function near(side, i) { var c = Math.floor(i / 4), r = i % 4; return [side ? 208 - c * 17 : 92 + c * 17, CY - 27 + r * 18]; }
    return sceneKit({
      id: 'gap', vb: [300, 134], start: 0,
      label: 'Two magnets, country A and country B, as strong as the rate each pays, with money between them. The higher rate pulls the money, and a wider gap pulls more.',
      options: [{ t: 'Same rates', s: [4, 4] }, { t: 'B raises rates', s: [4, 6] }, { t: 'A goes higher', s: [7, 6] }],
      build: function (k) {
        k.mag = [0, 1].map(function (s) {
          var g = k.add('g', s ? { transform: 'translate(300 0) scale(-1 1)' } : {});
          k.add('path', { d: 'M62 ' + (CY - 26) + ' H38 a26 26 0 0 0 0 52 H62', 'class': 'a2-mag' }, g);
          k.add('path', { d: 'M62 ' + (CY - 26) + ' h14 M62 ' + (CY + 26) + ' h14', 'class': 'a2-tip' }, g);
          return g;
        });
        k.t = [k.text(2, 128, '', 'ar-name', 'start'), k.text(298, 128, '', 'ar-name', 'end')];
        k.say = k.text(150, 16, '', 'sc-res on');
        k.coins = [];
        for (var i = 0; i < 10; i++) { var c = kCoin(k, 0, 0, 7.5); kPlace(k, c, mid(i)); k.coins.push(c); }
      },
      show: function (k, s) {
        var g = s[1] - s[0], n = Math.min(8, Math.abs(g) * 4), side = g > 0 ? 1 : 0;
        s.forEach(function (v, i) {
          k.set(k.mag[i], { strokeWidth: String(5 + v * 2) }, 500);
          k.swap(k.t[i], (i ? 'B' : 'A') + ' pays ' + v + '%');
        });
        k.coins.forEach(function (c, i) { kFly(k, c, i < n ? near(side, i) : mid(i), 0, 620, 480 + i * 60); });
        k.swap(k.say, !g ? 'No pull either way' : (side ? 'B' : 'A') + ' pulls' + (n > 4 ? ' hard' : ''), 1200);
      }
    });
  };
  /* A stone in a pond: the bank's rate drops in, the rings spread, and the
     rates floating on it rise or sink in turn. */
  SCENES['ripple'] = function () {
    var N = [['Mortgages', 56, 84, 88], ['Business loans', 243, 84, 112], ['Savings', 150, 136, 70]];
    return sceneKit({
      id: 'ripple', vb: [300, 160], start: null,
      label: 'A pond with the bank rate in the middle and mortgages, business loans and savings floating around it. A change in the bank rate ripples out and moves all three.',
      options: [{ t: 'Raise the bank rate', s: 1 }, { t: 'Cut the bank rate', s: -1 }],
      build: function (k) {
        k.svg.setAttribute('viewBox', '0 36 300 124');
        k.add('ellipse', { cx: 150, cy: 104, rx: 149, ry: 52, 'class': 'a2-pond' });
        k.rings = [0, 1, 2].map(function () { var r = k.add('ellipse', { cx: 150, cy: 92, rx: 30, ry: 10, 'class': 'a2-ring' }); r.style.transformBox = 'fill-box'; r.style.transformOrigin = 'center'; return r; });
        k.stone = k.add('g', {});
        k.add('ellipse', { cx: 150, cy: 74, rx: 32, ry: 25, 'class': 'a2-ball' }, k.stone);
        k.text(150, 71, 'Bank', 'a2-on', 'middle', k.stone);
        k.text(150, 86, 'rate', 'a2-on', 'middle', k.stone);
        k.nodes = N.map(function (n) {
          k.add('ellipse', { cx: n[1], cy: n[2] + 9, rx: n[3] / 2 - 6, ry: 6, 'class': 'a2-wet' });
          var g = k.add('g', { 'class': 'a2-float' });
          k.add('rect', { x: n[1] - n[3] / 2, y: n[2] - 15, width: n[3], height: 25, rx: 12.5 }, g);
          k.text(n[1], n[2] + 2, n[0], 'sc-lbl strong', 'middle', g);
          var ar = n[2] > 100 ? k.text(n[1] + n[3] / 2 + 10, n[2] + 3, '', 'sc-res on') : k.text(n[1], n[2] - 21, '', 'sc-res on');
          return { g: g, ar: ar };
        });
      },
      show: function (k, s) {
        if (s == null) return;
        k.anim(k.stone, [{ transform: 'translateY(-46px)' }, { transform: 'translateY(6px)', offset: 0.7 }, { transform: 'none' }], { duration: 460, easing: 'ease-in' });
        k.rings.forEach(function (r, i) { k.anim(r, [{ transform: 'scale(1)', opacity: 0.8 }, { transform: 'scale(4.6)', opacity: 0 }], { duration: 1500, delay: 330 + i * 230, easing: 'ease-out', fill: 'backwards' }); });
        k.nodes.forEach(function (n, i) {
          k.set(n.g, { transform: 'translateY(' + (s > 0 ? -9 : 7) + 'px)' }, 700, 700 + i * 170, 'cubic-bezier(.3,1.7,.5,1)');
          k.set(n.ar, { transform: 'translateY(' + (s > 0 ? -9 : 7) + 'px)' }, 0);
          k.swap(n.ar, s > 0 ? '\u2191' : '\u2193', 1000 + i * 170);
        });
      }
    });
  };
  /* The words are birds, so the picture is too: the hawk climbs toward
     higher rates, the dove glides toward lower ones. */
  SCENES['hawk-dove'] = function () {
    return sceneKit({
      id: 'hawk', vb: [300, 150], start: 1,
      label: 'A dove and a hawk on a wire marked neutral. The hawk climbs toward higher rates. The dove glides down toward lower rates.',
      options: [{ t: 'Dovish', s: -1 }, { t: 'Neutral', s: 0 }, { t: 'Hawkish', s: 1 }],
      build: function (k) {
        k.add('path', { d: 'M0 84 Q150 94 300 84', 'class': 'a2-wire' });
        k.text(150, 108, 'Neutral', 'sc-cap');
        k.hi = k.text(298, 16, 'Higher rates', 'sc-cap', 'end');
        k.lo = k.text(2, 146, 'Lower rates', 'sc-cap', 'start');
        k.dove = k.add('g', {});
        var d = k.add('g', { transform: 'translate(78 70)' }, k.dove);
        k.add('path', { d: 'M-34 2 C-28 -7 -18 -10 -8 -8 C6 -8 18 -4 26 4 L46 6 L38 12 L45 18 L24 14 C10 20 -12 18 -20 8 C-26 8 -30 6 -34 2 Z', 'class': 'a2-dove' }, d);
        k.dw = k.add('path', { d: 'M-8 0 C0 -20 18 -34 36 -36 C34 -20 26 -4 12 8 C4 10 -4 8 -8 0 Z', 'class': 'a2-dove' }, d);
        k.add('circle', { cx: -24, cy: 0, r: 1.8, 'class': 'a2-eye' }, d);
        k.hawk = k.add('g', {});
        var h = k.add('g', { transform: 'translate(222 70)' }, k.hawk);
        k.add('path', { d: 'M40 0 C38 -9 28 -13 18 -10 C4 -12 -14 -6 -26 4 L-50 4 L-44 9 L-50 14 L-24 16 C-6 22 16 18 26 6 C32 7 36 7 34 10 C39 9 41 5 40 0 Z', 'class': 'a2-hawk' }, h);
        k.hw = k.add('path', { d: 'M12 0 C4 -22 -12 -40 -40 -48 L-34 -39 L-46 -39 L-37 -30 L-48 -27 L-36 -20 L-44 -14 C-30 -6 -20 6 -6 10 C4 10 10 8 12 0 Z', 'class': 'a2-hawk wing' }, h);
        k.add('circle', { cx: 28, cy: -4, r: 1.8, 'class': 'a2-eye' }, h);
        [k.dw, k.hw].forEach(function (w) { w.style.transformBox = 'fill-box'; });
        k.dw.style.transformOrigin = '10% 95%'; k.hw.style.transformOrigin = '85% 95%';
      },
      show: function (k, s) {
        [[k.dove, k.dw, -1, 'translate(-8px,42px) rotate(-7deg)', 'scaleY(.55)'], [k.hawk, k.hw, 1, 'translate(4px,-14px) rotate(-9deg)', 'none']].forEach(function (b) {
          var on = s === b[2];
          b[0].style.transformBox = 'fill-box'; b[0].style.transformOrigin = 'center';
          k.set(b[0], { transform: on ? b[3] : 'none', opacity: s && !on ? '0.3' : '1' }, 1000, on ? 380 : 0);
          b[1].style.transform = on ? b[4] : 'scaleY(.3)';
          k.anim(b[1], on ? [{ transform: 'scaleY(.3)' }, { transform: 'scaleY(1)' }, { transform: 'scaleY(.35)' }, { transform: 'scaleY(1)' }, { transform: b[4] }] : [{ transform: 'scaleY(.8)' }, { transform: 'scaleY(.3)' }], { duration: on ? 1200 : 400, easing: 'ease-in-out' });
        });
        k.hi.setAttribute('class', s > 0 ? 'sc-res on' : 'sc-cap');
        k.lo.setAttribute('class', s < 0 ? 'sc-res on' : 'sc-cap');
      }
    });
  };
  /* Nine people at a table. Whoever wants to raise the rate puts up a card. */
  SCENES['vote'] = function () {
    return sceneKit({
      id: 'vote', vb: [300, 122], start: 0,
      label: 'Nine people at a table vote on the interest rate. All nine can agree, or four can vote against.',
      options: [{ t: 'All agree', s: 0 }, { t: 'A close vote', s: 4 }],
      build: function (k) {
        k.cards = [];
        for (var i = 0; i < 9; i++) {
          var x = 14 + i * 32.6;
          var c = k.add('g', {});
          k.add('line', { x1: x + 9, y1: 86, x2: x + 9, y2: 52, 'class': 'a2-stick' }, c);
          k.add('rect', { x: x - 2, y: 32, width: 22, height: 22, rx: 5, 'class': 'a2-card' }, c);
          k.add('path', { d: 'M' + (x + 9) + ' 49 V38 m-4.5 4.5 l4.5 -4.5 l4.5 4.5', 'class': 'a2-cardarrow' }, c);
          k.cards.push(c);
          k.add('path', { d: 'M' + (x - 13) + ' 104 c0 -26 26 -26 26 0 z', 'class': 'a2-person' });
          k.add('circle', { cx: x, cy: 73, r: 8, 'class': 'a2-person' });
        }
        k.add('rect', { x: 0, y: 98, width: 300, height: 20, rx: 6, 'class': 'a2-table' });
        k.hold = k.text(2, 20, '', 'ar-name', 'start');
        k.up = k.text(298, 20, '', 'sc-res on', 'end');
      },
      show: function (k, n) {
        k.cards.forEach(function (c, i) {
          var on = i >= 9 - n;
          k.set(c, { transform: on ? 'none' : 'translateY(62px)', opacity: on ? '1' : '0' }, 420, on ? (i - (9 - n)) * 170 : 0, 'cubic-bezier(.3,1.5,.5,1)');
        });
        k.swap(k.hold, n ? 'Five say hold' : 'All nine say hold', 200);
        k.swap(k.up, n ? 'Four say raise' : '', 800);
      }
    });
  };
  /* Where the number comes from: ten firms answer better, the same or
     worse. The share saying better, plus half of those saying the same. */
  SCENES['pmi'] = function () {
    var X0 = 20, X1 = 280;
    function px(v) { return X0 + (v - 40) / 20 * (X1 - X0); }
    return sceneKit({
      id: 'pmi', vb: [300, 146], start: 1,
      label: 'Ten factories say whether business is better, the same or worse. Their answers become one number on a line with 50 in the middle.',
      options: [{ t: 'More say worse', s: [2, 3, 45] }, { t: 'Balanced', s: [2, 2, 50] }, { t: 'More say better', s: [3, 2, 55] }],
      build: function (k) {
        k.f = [];
        for (var i = 0; i < 10; i++) {
          var x = 2 + i * 30;
          var g = k.add('g', { 'class': 'a2-fac' });
          k.add('path', { d: 'M' + x + ' 66 V44 l8 -7 v7 l8 -7 v7 l3 -3 V28 h6 V66 Z' }, g);
          var a = k.text(x + 12, 21, '', 'sc-res');
          k.f.push({ g: g, a: a });
        }
        k.add('line', { x1: 0, y1: 66, x2: 300, y2: 66, 'class': 'ar-ground' });
        k.add('line', { x1: X0, y1: 112, x2: 150, y2: 112, 'class': 'a2-track dn' });
        k.add('line', { x1: 150, y1: 112, x2: X1, y2: 112, 'class': 'a2-track up' });
        k.add('line', { x1: 150, y1: 102, x2: 150, y2: 122, 'class': 'a2-notch' });
        k.text(X0 - 6, 138, 'Shrinking', 'sc-cap', 'start');
        k.text(150, 138, '50', 'sc-cap');
        k.text(X1 + 6, 138, 'Growing', 'sc-cap', 'end');
        k.m = k.add('g', {});
        k.add('circle', { cx: 0, cy: 112, r: 9, 'class': 'a2-ball' }, k.m);
        k.v = k.text(0, 96, '', 'ar-res', 'middle', k.m);
      },
      show: function (k, s) {
        k.f.forEach(function (f, i) {
          var c = i < s[1] ? 'dn' : i >= 10 - s[0] ? 'up' : '';
          f.g.setAttribute('class', 'a2-fac ' + c);
          f.a.setAttribute('class', 'sc-res ' + (c === 'up' ? 'on' : 'dn'));
          k.swap(f.a, c === 'up' ? '\u2191' : c ? '\u2193' : '', i * 50);
        });
        k.set(k.m, { transform: 'translateX(' + px(s[2]) + 'px)' }, 900, 650, 'cubic-bezier(.3,1.35,.5,1)');
        k.swap(k.v, String(s[2]), 900);
      }
    });
  };
  /* One euro against a stack of ten-cent coins. A dashed line keeps the
     starting height, so a taller or shorter stack shows at once. */
  SCENES['pair-price'] = function () {
    var G = 134, H = 8.4;
    return sceneKit({
      id: 'pair', vb: [300, 142], start: 1,
      label: 'One euro on the left and the dollars it costs on the right, stacked in ten-cent coins. A dashed line marks the starting price of 1.10.',
      options: [{ t: 'Euro gains', s: 13 }, { t: 'Start', s: 11 }, { t: 'Dollar gains', s: 9 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: G, x2: 300, y2: G, 'class': 'ar-ground' });
        k.eu = k.add('g', {});
        k.add('circle', { cx: 50, cy: G - 38, r: 37, 'class': 'a2-ball' }, k.eu);
        k.text(50, G - 29, '\u20ac1', 'ar-big', 'middle', k.eu);
        k.text(118, G - 32, 'costs', 'sc-cap');
        k.stack = [];
        for (var i = 0; i < 13; i++) k.stack.push(k.add('rect', { x: 152, y: G - (i + 1) * H, width: 58, height: H - 1.4, rx: 3.4, 'class': 'a2-chip' }));
        k.add('line', { x1: 142, y1: G - 11 * H - 1, x2: 298, y2: G - 11 * H - 1, 'class': 'sc-tick' });
        k.tag = k.text(218, 0, '', 'ar-res', 'start');
        k.say = k.text(2, 16, '', 'sc-res', 'start');
      },
      show: function (k, n) {
        var had = k.st.n || 0;
        k.st.n = n;
        k.stack.forEach(function (c, i) {
          var on = i < n;
          k.set(c, { opacity: on ? '1' : '0', transform: on ? 'none' : 'translateY(-22px)' }, 360, on ? Math.max(0, i - had) * 170 : (12 - i) * 90, on ? 'cubic-bezier(.5,0,.6,1.3)' : 'ease-in');
        });
        k.tag.setAttribute('y', G - n * H + (n === 11 ? 18 : 7));
        k.tag.setAttribute('class', 'ar-res even');
        k.swap(k.tag, '$' + (n / 10).toFixed(2), 380);
        k.say.setAttribute('class', 'sc-res on');
        k.swap(k.say, n > 11 ? 'Euro up, dollar down' : n < 11 ? 'Dollar up, euro down' : '', 600);
      }
    });
  };
  /* Oil. Buyers pay into the world oil market and sellers are paid out of
     it. The price rises first, then more money goes in and comes out. */
  SCENES['oil'] = function () {
    var G = 138, T = [150, 48];
    function pile(x, i) { return [x + (i % 3) * 18, G - 50 - Math.floor(i / 3) * 17]; }
    return sceneKit({
      id: 'oil', vb: [300, 146], start: 0,
      label: 'An oil barrel for the world market, with Japan, which buys oil, on one side and Canada, which sells it, on the other. When oil costs more, Japan pays more in and Canada is paid more.',
      options: [{ t: 'Oil cheaper', s: 0 }, { t: 'Oil dearer', s: 1 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: G, x2: 300, y2: G, 'class': 'ar-ground' });
        [[2, 'Japan buys'], [206, 'Canada sells']].forEach(function (p) {
          k.add('rect', { x: p[0], y: G - 40, width: 92, height: 40, rx: 8, 'class': 'ar-post' });
          k.text(p[0] + 46, G - 15, p[1], 'sc-lbl strong');
        });
        k.jp = []; k.ca = [];
        for (var i = 0; i < 6; i++) {
          var a = kCoin(k, 0, 0, 7.5), b = kCoin(k, 0, 0, 7.5);
          kPlace(k, a, pile(30, i)); kPlace(k, b, pile(234, i));
          k.jp.push(a); k.ca.push(b);
        }
        k.add('rect', { x: 122, y: 56, width: 56, height: G - 56, rx: 9, 'class': 'ar-barrel' });
        k.fill = k.add('rect', { x: 126, y: 60, width: 48, height: G - 64, rx: 6, 'class': 'ar-oil' });
        k.fill.style.transformBox = 'fill-box'; k.fill.style.transformOrigin = 'bottom';
        k.add('path', { d: 'M122 82 H178 M122 112 H178', 'class': 'ar-hoop' });
        k.price = k.text(150, 16, '', 'ar-name');
        k.jt = k.text(48, 16, '', 'sc-res dn');
        k.ct = k.text(252, 16, '', 'sc-res on');
      },
      show: function (k, s) {
        k.set(k.fill, { transform: 'scaleY(' + (s ? 1 : 0.4) + ')' }, 700, 0, 'cubic-bezier(.3,1.2,.5,1)');
        k.swap(k.price, s ? 'Oil up' : 'Oil down', 150);
        k.jp.forEach(function (c, i) {
          var out = s && i > 1, w = 700 + (5 - i) * 120;
          c._fly && c._fly.cancel();
          kPlace(k, c, pile(30, i));
          c.style.opacity = out ? '0' : '1';
          if (out && k.motion()) { var h = pile(30, i); c.animate([{ opacity: 1, transform: 'translate(' + h[0] + 'px,' + h[1] + 'px)' }, { opacity: 1, transform: 'translate(98px,30px)', offset: 0.55 }, { opacity: 1, transform: 'translate(150px,' + T[1] + 'px)', offset: 0.95 }, { opacity: 0, transform: 'translate(150px,58px)' }], { duration: 620, delay: w, fill: 'backwards' }); }
        });
        k.ca.forEach(function (c, i) {
          var on = s ? true : i < 2, was = c.style.opacity === '1';
          c.style.opacity = on ? '1' : '0';
          if (on && !was && k.motion()) { var h = pile(234, i); c.animate([{ opacity: 0, transform: 'translate(150px,58px)' }, { opacity: 1, transform: 'translate(150px,' + T[1] + 'px)', offset: 0.05 }, { opacity: 1, transform: 'translate(202px,30px)', offset: 0.45 }, { opacity: 1, transform: 'translate(' + h[0] + 'px,' + h[1] + 'px)' }], { duration: 620, delay: 1300 + (i - 2) * 120, fill: 'backwards' }); }
        });
        k.swap(k.jt, s ? 'Pays more' : '', 1500);
        k.swap(k.ct, s ? 'Earns more' : '', 2200);
      }
    });
  };
  /* Gold hangs from a balloon. The interest you give up to hold it is the
     ballast. Less ballast, and gold floats up, pulling its price line. */
  SCENES['gold'] = function () {
    return sceneKit({
      id: 'gold', vb: [300, 176], start: 0,
      label: 'A gold bar hanging from a balloon, weighed down by the interest given up to hold it. When rates fall the weight shrinks and gold floats up. When rates rise it sinks.',
      options: [{ t: 'Start', s: 0 }, { t: 'Rates fall', s: -1 }, { t: 'Rates rise', s: 1 }],
      build: function (k) {
        k.text(0, 60, 'Price of gold', 'sc-cap', 'start');
        k.line = k.add('path', { d: '', 'class': 'ar-line a2-goldline' });
        k.g = k.add('g', {});
        k.add('path', { d: 'M196 58 L186 76 M224 58 L234 76', 'class': 'a2-string' }, k.g);
        k.add('path', { d: 'M210 6 a28 28 0 0 1 28 28 c0 14 -12 20 -16 27 h-24 c-4 -7 -16 -13 -16 -27 a28 28 0 0 1 28 -28 z', 'class': 'a2-balloon' }, k.g);
        k.add('path', { d: 'M210 6 c-16 12 -14 40 -6 55 M210 6 c16 12 14 40 6 55', 'class': 'a2-string' }, k.g);
        k.add('path', { d: 'M180 98 L187 76 H233 L240 98 Z', 'class': 'ar-gold' }, k.g);
        k.text(210, 92, 'Gold', 'a2-goldt', 'middle', k.g);
        k.add('line', { x1: 210, y1: 98, x2: 210, y2: 110, 'class': 'a2-string' }, k.g);
        k.w = k.add('rect', { x: 193, y: 109, width: 34, height: 30, rx: 5, 'class': 'a2-weight' }, k.g);
        k.w.style.transformBox = 'fill-box'; k.w.style.transformOrigin = 'top';
        k.text(242, 120, 'Interest', 'sc-cap', 'start', k.g);
        k.text(242, 136, 'given up', 'sc-cap', 'start', k.g);
        k.dy = 16;
        k.draw2 = function (dy) {
          k.dy = dy;
          k.g.setAttribute('transform', 'translate(0 ' + dy + ')');
          var y = 88 + dy;
          k.line.setAttribute('d', 'M2 104 C40 98 60 110 96 104 C130 98 140 ' + y + ' 180 ' + y);
        };
      },
      show: function (k, s) {
        k.set(k.w, { transform: s < 0 ? 'scale(.6,.5)' : s > 0 ? 'scale(1.5,1.2)' : 'none' }, 520, 0, 'cubic-bezier(.3,1.4,.5,1)');
        var a = k.dy, b = s < 0 ? 0 : s > 0 ? 32 : 16;
        if (k.tw) k.tw.cancel();
        k.tw = artTween(k.motion() ? 1300 : 0, 480, function (t) { k.draw2(a + (b - a) * t); }, null, function (t) { return t === 1 ? 1 : 1 - Math.pow(2, -7 * t) * Math.cos(t * 6); });
      }
    });
  };
  /* Safe havens: a cloud rolls in (the cause), then money hops from the
     growth currencies to the shelters (the effect). */
  SCENES['shelter'] = function () {
    var G = 132, L = [10, 140], R = [160, 290];
    function slot(side, i) { var x0 = side ? R[0] : L[0]; return [x0 + 16 + (i % 6) * 21, G - 11 - Math.floor(i / 6) * 19]; }
    return sceneKit({
      id: 'shelter', vb: [300, 150], start: 0,
      label: 'Money split between growth currencies on the left and shelter currencies on the right. When markets turn nervous, money moves to the shelters.',
      options: [{ t: 'Calm markets', s: 0 }, { t: 'Nervous markets', s: 1 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: G, x2: 300, y2: G, 'class': 'ar-ground' });
        k.text(L[0], 66, 'Australian, NZ,', 'sc-lbl strong', 'start');
        k.text(L[0], 82, 'Canadian dollars', 'sc-lbl strong', 'start');
        k.add('path', { d: 'M' + R[0] + ' ' + (G) + ' V96 L' + ((R[0] + R[1]) / 2) + ' 66 L' + R[1] + ' 96 V' + G, 'class': 'ar-house' });
        k.text((R[0] + R[1]) / 2, 56, 'Yen, franc, dollar', 'sc-lbl strong', 'middle');
        k.sun = k.add('circle', { cx: 128, cy: 26, r: 14, 'class': 'ar-sun' });
        k.cloud = k.add('path', { d: 'M196 40 a14 14 0 0 1 24 -12 a18 18 0 0 1 34 4 a12 12 0 0 1 2 24 h-56 a10 10 0 0 1 -4 -16 z', 'class': 'ar-cloud' });
        k.cloud.style.transformBox = 'fill-box';
        k.coins = [];
        for (var i = 0; i < 10; i++) {
          var p = slot(0, i), g = kCoin(k, 0, 0, 7.5);
          g.setAttribute('transform', 'translate(' + p[0] + ',' + p[1] + ')');
          k.coins.push({ g: g, at: p, i: i });
        }
        for (var h = 0; h < 4; h++) kCoin(k, R[0] + 22 + (h % 5) * 22, G - 11 - Math.floor(h / 5) * 19, 7.5);   // the shelters always hold some
        k.lres = k.text(L[0], 30, '', 'sc-res dn', 'start');
        k.rres = k.text(R[1], 30, '', 'sc-res on', 'end');
      },
      show: function (k, s) {
        k.set(k.cloud, { transform: s ? 'translate(-98px,-4px)' : 'none', opacity: s ? '1' : '0' }, 700);   // 1. the mood turns
        k.set(k.sun, { opacity: s ? '0.25' : '1' }, 500);
        var movers = k.coins.slice(4);
        movers.forEach(function (c, j) {   // 2. money moves
          var to = s ? [R[0] + 22 + ((j + 4) % 5) * 22, G - 11 - Math.floor((j + 4) / 5) * 19] : slot(0, c.i);
          var from = c.at;
          c.at = to;
          c.g.setAttribute('transform', 'translate(' + to[0] + ',' + to[1] + ')');
          if (!k.motion()) return;
          var apex = Math.min(from[1], to[1]) - 50, kf = [];
          for (var q = 0; q <= 10; q++) { var t = q / 10; kf.push({ transform: 'translate(' + (from[0] + (to[0] - from[0]) * t) + 'px,' + ((1 - t) * (1 - t) * from[1] + 2 * (1 - t) * t * apex + t * t * to[1]) + 'px)' }); }
          c.g.animate(kf, { duration: 760, delay: 650 + j * 110, easing: 'linear', fill: 'backwards' });
        });
        k.swap(k.lres, s ? 'Tend to fall' : '', k.motion() ? 1700 : 0);   // 3. what it means
        k.swap(k.rres, s ? 'Tend to rise' : '', k.motion() ? 1700 : 0);
      }
    });
  };
  /* When bets unwind: a row of bets standing like dominoes while the price
     drifts; a shock tips the first, the rest follow, and the price jumps. */
  SCENES['unwind'] = function () {
    var G = 66, N = 9;
    return sceneKit({
      id: 'unwind', vb: [300, 150], start: 0,
      label: 'A row of bets standing like dominoes above a price line. A shock tips them over one after another, and the price jumps.',
      options: [{ t: 'Bets build up', s: 0 }, { t: 'A shock', s: 1 }],
      build: function (k) {
        k.add('line', { x1: 0, y1: G, x2: 300, y2: G, 'class': 'ar-ground' });
        k.dom = [];
        for (var i = 0; i < N; i++) {
          var r = k.add('rect', { x: 26 + i * 28, y: G - 40, width: 10, height: 40, rx: 3, 'class': 'ar-domino' });
          r.style.transformBox = 'fill-box';
          r.style.transformOrigin = 'right bottom';
          k.dom.push(r);
        }
        k.text(4, 16, 'Bets', 'ar-name', 'start');
        k.text(4, 92, 'Price of the borrowed currency', 'sc-cap', 'start');
        k.add('line', { x1: 0, y1: 140, x2: 300, y2: 140, 'class': 'ar-base' });
        k.drift = 'M4 112 C60 116 120 122 190 128';
        k.line = k.add('path', { d: k.drift + ' L296 130', 'class': 'ar-line' });
        k.res = k.text(296, 100, '', 'ar-res', 'end');
        k.bang = k.add('path', { d: 'M14 30 l6 -6 l2 8 l8 -2 l-4 8 l6 4 l-8 2 l0 8 l-6 -6 l-6 4 l0 -8 l-8 -2 l6 -4 l-4 -8 z', 'class': 'ar-bang' });
        k.bang.style.transformBox = 'fill-box';
        k.bang.style.transformOrigin = 'center';
      },
      show: function (k, s) {
        k.set(k.bang, { opacity: s ? '1' : '0', transform: s ? 'scale(1)' : 'scale(0.3)' }, 300, 0, 'cubic-bezier(.3,1.6,.5,1)');   // 1. the shock
        k.dom.forEach(function (r, i) {   // 2. everyone closes at once
          k.set(r, { transform: s ? 'rotate(62deg)' : 'none' }, 260, s ? 250 + i * 95 : (N - 1 - i) * 40, 'cubic-bezier(.55,0,.9,.5)');
        });
        var d = s ? k.drift + ' C214 128 226 96 240 92 C262 88 280 90 296 90' : k.drift + ' L296 130';
        k.line.setAttribute('d', d);   // 3. the price jumps
        if (s) k.draw(k.line, 700, 250 + N * 95);
        k.res.setAttribute('y', s ? 80 : 122);
        k.swap(k.res, s ? 'Jumps' : 'Drifts', k.motion() ? (s ? 400 + N * 95 + 500 : 200) : 0);
      }
    });
  };
  /* A futures contract: a price fixed today; the market wanders to the
     settle date; the gap at the end is one side's gain and the other's loss. */
  SCENES['futures'] = function () {
    var Y0 = 80, X0 = 30, X1 = 270, PATHS = {
      up: 'M30 80 C70 76 90 92 130 82 C170 72 190 60 230 52 C250 48 260 44 270 42',
      dn: 'M30 80 C70 84 90 70 130 80 C170 90 190 100 230 108 C250 112 260 116 270 118'
    };
    return sceneKit({
      id: 'fut', vb: [300, 150], start: 0,
      label: 'A price agreed today, shown as a flat line, and the market price wandering until the settle date.',
      options: [{ t: 'Ends higher', s: 'up' }, { t: 'Ends lower', s: 'dn' }],
      build: function (k) {
        k.add('line', { x1: X0, y1: Y0, x2: X1, y2: Y0, 'class': 'ar-agreed' });
        k.text(X0 + 4, Y0 - 8, 'Agreed today', 'sc-cap', 'start');
        k.add('line', { x1: X1, y1: 24, x2: X1, y2: 134, 'class': 'sc-tick' });
        k.text(X0, 146, 'Today', 'sc-cap', 'start');
        k.text(X1, 146, 'Settle date', 'sc-cap', 'end');
        k.lock = k.add('g', { 'class': 'ar-lock' });
        k.add('rect', { x: X0 - 26, y: Y0 - 8, width: 18, height: 15, rx: 3 }, k.lock);
        k.add('path', { d: 'M' + (X0 - 22) + ' ' + (Y0 - 8) + ' v-5 a5 5 0 0 1 10 0 v5' }, k.lock);
        k.gap = k.add('rect', { x: X1 - 10, y: Y0, width: 20, height: 1, rx: 4, 'class': 'ar-gap' });
        k.mk = k.add('path', { d: PATHS.up, 'class': 'ar-line' });
        k.buy = k.text(X1 - 16, 30, '', 'sc-res', 'end');
        k.sell = k.text(X1 - 16, 48, '', 'sc-res', 'end');
      },
      show: function (k, s) {
        k.mk.setAttribute('d', PATHS[s]);
        k.draw(k.mk, 1300);   // 1. time passes
        var yEnd = s === 'up' ? 42 : 118;
        k.gap.setAttribute('y', Math.min(Y0, yEnd));
        k.gap.setAttribute('height', Math.abs(Y0 - yEnd));
        k.gap.setAttribute('class', 'ar-gap ' + s);
        k.gap.style.opacity = '1';
        k.anim(k.gap, [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 1300, fill: 'backwards' });   // 2. the gap at the end
        k.buy.setAttribute('y', s === 'up' ? 112 : 40);
        k.sell.setAttribute('y', s === 'up' ? 130 : 58);
        k.swap(k.buy, s === 'up' ? 'Buyer gains' : 'Buyer loses', k.motion() ? 1600 : 0);   // 3. who wins
        k.swap(k.sell, s === 'up' ? 'Seller loses' : 'Seller gains', k.motion() ? 1700 : 0);
        k.buy.setAttribute('class', 'sc-res ' + (s === 'up' ? 'on' : 'dn'));
        k.sell.setAttribute('class', 'sc-res ' + (s === 'up' ? 'dn' : 'on'));
      }
    });
  };
  /* The futures curve: one dot per contract date; the dots move one after
     another into the shape of the expected path. */
  SCENES['curve'] = function () {
    var XS = [24, 86, 148, 210, 272], MON = ['Mar', 'Jun', 'Sep', 'Dec', 'Mar'];
    var SH = { up: [96, 82, 66, 54, 46], flat: [80, 80, 80, 80, 80], dn: [64, 78, 94, 106, 114] };
    return sceneKit({
      id: 'curve', vb: [300, 150], start: 1,
      label: 'Five futures contracts by date, joined into a curve. Its slope shows the path of rates traders expect.',
      options: [{ t: 'Rises expected', s: 'up' }, { t: 'No change', s: 'flat' }, { t: 'Cuts expected', s: 'dn' }],
      build: function (k) {
        k.add('line', { x1: 0, y1: 128, x2: 300, y2: 128, 'class': 'sc-axis' });
        MON.forEach(function (m, i) { k.text(XS[i], 144, m, 'sc-cap', 'middle'); });
        k.text(4, 16, 'Expected rate', 'sc-cap', 'start');
        k.line = k.add('polyline', { points: '', 'class': 'ar-line' });
        k.dots = XS.map(function (x) { var c = k.add('circle', { cx: x, cy: 80, r: 7, 'class': 'ar-dot' }); return c; });
        k.res = k.text(296, 16, '', 'sc-res on', 'end');
      },
      show: function (k, s) {
        var ys = SH[s], from = k.st.ys || SH.flat;
        k.st.ys = ys;
        k.dots.forEach(function (c, i) {   // 1. each contract reprices, nearest first
          c.setAttribute('cy', ys[i]);
          k.anim(c, [{ transform: 'translateY(' + (from[i] - ys[i]) + 'px)' }, { transform: 'none' }], { duration: 520, delay: i * 120, easing: 'cubic-bezier(.3,1.4,.5,1)', fill: 'backwards' });
        });
        k.line.setAttribute('points', XS.map(function (x, i) { return x + ',' + ys[i]; }).join(' '));
        k.draw(k.line, 700, 600);   // 2. the curve
        k.swap(k.res, s === 'up' ? 'Slopes up: rises' : s === 'dn' ? 'Slopes down: cuts' : 'Flat: no change', k.motion() ? 1200 : 0);
      }
    });
  };
  /* Reading market pricing: a news card lands (the cause), then the bar
     of chances shifts between "No change" and "A cut" (the effect). */
  SCENES['odds'] = function () {
    var X0 = 4, W = 292, Y = 70, H = 40;
    return sceneKit({
      id: 'odds', vb: [300, 140], start: 0,
      label: 'A bar split between the chance of no change and the chance of a rate cut. News shifts the split.',
      options: [{ t: 'Before the news', s: 50 }, { t: 'Weak jobs report', s: 80 }, { t: 'Strong jobs report', s: 20 }],
      build: function (k) {
        k.card = k.add('g', { 'class': 'ar-card' });
        k.add('rect', { x: X0, y: 8, width: 150, height: 26, rx: 8 }, k.card);
        k.cardT = k.text(X0 + 75, 26, '', '', 'middle', k.card);
        k.add('rect', { x: X0, y: Y, width: W, height: H, rx: 12, 'class': 'ar-hold' });
        k.cut = k.add('rect', { x: X0, y: Y, width: W, height: H, rx: 12, 'class': 'ar-cut' });
        k.cut.style.transformBox = 'fill-box';
        k.cut.style.transformOrigin = 'left';
        k.cutT = k.text(X0 + 12, Y + 26, '', 'ar-in', 'start');
        k.holdT = k.text(X0 + W - 12, Y + 26, '', 'ar-in dark', 'end');
        k.text(X0, Y + 62, 'Chance of a cut', 'sc-cap', 'start');
        k.text(X0 + W, Y + 62, 'Chance of no change', 'sc-cap', 'end');
      },
      show: function (k, v) {
        var news = v > 50 ? 'Jobs: weak' : v < 50 ? 'Jobs: strong' : 'Waiting for data';
        k.swap(k.cardT, news);   // 1. the news
        if (v !== 50) k.anim(k.card, [{ transform: 'translateY(-14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.3,1.5,.5,1)' });
        k.set(k.cut, { transform: 'scaleX(' + (v / 100) + ')' }, 900, 400, 'cubic-bezier(.3,1.2,.5,1)');   // 2. the chances move
        k.swap(k.cutT, v + '%', k.motion() ? 900 : 0);
        k.swap(k.holdT, (100 - v) + '%', k.motion() ? 900 : 0);
      }
    });
  };
  /* The full picture: seven drivers pull at one currency. Putting one in
     focus makes its pull strong and the dot moves its way. */
  SCENES['full-picture'] = function () {
    var C = [150, 88], R = 66;
    var D = [['Rates', -90], ['Inflation', -38], ['Growth', 14], ['Trade', 66], ['Debt', 114], ['Positioning', 166], ['Mood', 218]];
    function at(deg, r) { var a = deg * Math.PI / 180; return [C[0] + r * Math.cos(a), C[1] + r * Math.sin(a)]; }
    return sceneKit({
      id: 'full', vb: [300, 176], start: 0,
      label: 'A currency in the middle with seven drivers pulling at it: rates, inflation, growth, trade, government debt, positioning and the mood of markets.',
      options: [{ t: 'All pulling', s: -1 }, { t: 'Rates in focus', s: 0 }, { t: 'Mood in focus', s: 6 }],
      build: function (k) {
        k.arms = D.map(function (d) {
          var p = at(d[1], R), q = at(d[1], R + 14);
          var ln = k.add('line', { x1: C[0], y1: C[1], x2: p[0], y2: p[1], 'class': 'ar-arm' });
          var cos = Math.cos(d[1] * Math.PI / 180);
          var t = k.text(q[0], q[1] + 5, d[0], 'sc-lbl', cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle');
          return { ln: ln, t: t, d: d };
        });
        k.dot = k.add('g', {});
        k.add('circle', { cx: C[0], cy: C[1], r: 16, 'class': 'ar-dot' }, k.dot);
      },
      show: function (k, s) {
        k.arms.forEach(function (a, i) {   // 1. which driver pulls hardest
          var on = s === -1 || s === i;
          k.set(a.ln, { strokeWidth: s === i ? '7' : '3', opacity: on ? '1' : '0.25' }, 500);
          a.t.setAttribute('class', 'sc-lbl' + (s === i ? ' strong' : ''));
          k.set(a.t, { opacity: on ? '1' : '0.45' }, 500);
        });
        var p = s >= 0 ? at(D[s][1], 26) : C;   // 2. the currency follows it
        k.set(k.dot, { transform: 'translate(' + (p[0] - C[0]) + 'px,' + (p[1] - C[1]) + 'px)' }, 900, 450, 'cubic-bezier(.3,1.35,.5,1)');
      }
    });
  };
  function lessonLive(l) {
    var spec = l.live;
    if (!spec) return null;
    var box = el('section', 'learn-live');
    if (spec.type === 'driver') {   // the driver's own page leads with today (2026-11-17)
      var row = ((learn.engine || {}).rows || []).filter(function (r) { return r.id === spec.key; })[0];
      if (!row || !row.read || !plainText(row.read, 700)) return null;
      box.className = 'card drv-today gl-scope';
      var hd = el('div', 'chc-head');
      var ic = el('span', 'drv-badge');
      ic.appendChild(driverIcon(row.id));
      hd.appendChild(ic);
      hd.appendChild(el('h2', 'chc-title', row.title + ' today'));
      box.appendChild(hd);
      box.appendChild(el('p', 'drv-read', row.read));
      var bc = pillarByCurrency(row.id);
      if (bc) {
        var sec = el('section', 'drv-sec');
        sec.appendChild(el('h3', 'section-label', 'By currency'));
        sec.appendChild(bc.node);
        box.appendChild(sec);
      }
      if (sourceList(row.sources || row.source, row.source_url).length) {
        var ss = el('section', 'drv-sec');
        ss.appendChild(sourceChips(row.sources || row.source, row.source_url));
        box.appendChild(ss);
      }
      return box;
    }
    if (spec.type === 'calendar') {
      var live = learnLive({ match: spec.match, ccy: spec.ccy, majors: true });
      if (!live) return null;
      box.appendChild(el('h2', 'section-label', 'From the calendar'));
      [['Next', live.next], ['Last', live.last]].forEach(function (x) {
        var e = x[1];
        if (!e) return;
        var isNum = function (v) { return /^[+\-−]?\d/.test(plainFig(v)); };
        var bits = [String(e.title).replace(/\s+[myq]\/[myq]$/, '') + (e.ccy ? ' (' + e.ccy + ')' : ''), e.ts ? fmtDateTime(e.ts) : e.date];
        if (x[0] === 'Last' && isNum(e.actual)) bits.push('came in at ' + plainFig(e.actual));
        if (isNum(e.forecast)) bits.push('expected ' + plainFig(e.forecast));
        box.appendChild(el('p', 'learn-live-row', x[0] + ': ' + bits.join(' · ')));
      });
      var c = el('a', 'more', 'Open the calendar →');
      c.href = '#calendar';
      box.appendChild(c);
      return box;
    }
    return null;
  }
  /* ---- Driver hubs (Rami, 2026-12-08): each of the seven drivers gets a
     page laid out like a currency hub: what it means and today's read, a row
     of quick facts, its news, the eight currencies, worked examples (recent
     or major cases, from learn.json), how it works, what's coming up on the
     calendar, and where to go next. ---- */
  var DRIVER_SCORE_KEY = { policy: 'rates' };   // engine id → score.json weights key
  var DRIVER_CATS = {   // calendar categories that move each driver
    policy: ['central-bank', 'speech'], growth: ['growth', 'jobs', 'sentiment'],
    inflation: ['inflation'], tot: ['energy', 'trade'], risk: [], positioning: [], fiscal: []
  };
  function driverName(key) {
    var p = PILLARS.filter(function (k) { return k[0] === key; })[0];
    return p ? p[1] : key;
  }
  function driverEvents(key, days, n) {
    var cats = DRIVER_CATS[key] || [];
    if (!cats.length) return [];
    var now = new Date(), lim = now.getTime() + days * 864e5, todayKey = dayKeyOf(now);
    return ((cal.data && cal.data.events) || []).filter(function (e) {
      if (e.impact !== 'high' || cats.indexOf(e.category) < 0 || !evUpcoming(e, now, todayKey)) return false;
      var w = evWhen(e);
      return w ? w.getTime() <= lim : true;
    }).sort(function (a, b) { return evSort(a) - evSort(b); }).slice(0, n);
  }
  function driverCcys(key) {
    return fxRanked().map(function (c) {
      var d = (c.drivers || {})[key];
      return { c: c, d: d, v: d ? +d.score || 0 : 0 };
    }).sort(function (a, b) { return b.v - a.v; });
  }
  function renderDriverHub(root, l) {
    var key = l.live.key;
    var row = ((learn.engine || {}).rows || []).filter(function (r) { return r.id === key; })[0] || {};
    var name = row.title || driverName(key);
    var box = el('div', 'drv-hub');
    root.appendChild(box);
    var back = el('a', 'more hub-back learn-back', '← Learn');
    back.href = '#learn';
    box.appendChild(back);
    var strip = courseStrip(l);
    if (strip) box.appendChild(strip);

    // 1. Header: icon and name, what it means, today's read.
    var head = el('header', 'hub-head card drv-head gl-scope');
    var idb = el('div', 'hh-id');
    var top = el('div', 'hh-name');
    var ic = el('span', 'drv-badge drv-badge-lg');
    ic.appendChild(driverIcon(key));
    top.appendChild(ic);
    top.appendChild(el('h1', 'display', l.title || name));   // the course title, as Next lesson names it
    idb.appendChild(top);
    idb.appendChild(el('p', 'drv-means', l.lead));
    head.appendChild(idb);
    box.appendChild(head);

    // 1b. How it works, the lesson itself, step by step (course, 2026-12-21:
    // above today's read).
    var how = hubSection('How it works', 'drv-how-sec');
    var card = el('div', 'card learn-card gl-scope');
    lessonSteps(card, l, 'h3');
    how.appendChild(card);
    box.appendChild(how);

    // 1c. Today's read.
    if (row.read) {
      var ts = hubSection('Today', 'drv-today-sec');
      ts.classList.add('ls-step');
      ts.appendChild(el('p', 'hh-read card', firstSentences(row.read, 2, 50)));
      box.appendChild(ts);
    }

    // The rest is about today's markets, not the lesson: it sits folded
    // under Next lesson so the course reads straight through (2026-12-21).
    var more = el('details', 'drv-more');
    var msum = el('summary', 'drv-more-sum', name + ' in today\u2019s markets');
    more.appendChild(msum);
    more.addEventListener('toggle', function () { if (more.open) { initStrips(); setTimeout(updateStripNav, 0); } });

    // 2. At a glance.
    var list = fx.data ? driverCcys(key) : [];
    var mrow = hubRow('drv-metrics', 'At a glance');
    var mol = mrow.querySelector('ol');
    mol.classList.add('metrics');
    var w = ((fx.data || {}).weights || {})[DRIVER_SCORE_KEY[key] || key];
    if (w != null) {
      mol.appendChild(metricTile('In the score', +w ? w + '%' : 'Not counted',
        +w ? 'Its share of each currency’s strength score' : 'Shown on each currency, but it adds no points', '#learn/blue-street-score'));
    }
    var best = list[0], worst = list[list.length - 1];
    [['Helps most', best, best && best.v > 0], ['Hurts most', worst, worst && worst.v < 0]].forEach(function (x) {
      if (!x[2]) return;
      var t = metricTile(x[0], '', x[1].c.name, '#fx/' + x[1].c.ccy);
      var v = t.querySelector('.mt-val');
      v.classList.add(x[1].v > 0 ? 'up' : 'dn');
      v.appendChild(flagEl(x[1].c.ccy));
      v.appendChild(document.createTextNode(x[1].c.ccy + ' ' + signed(x[1].v)));
      mol.appendChild(t);
    });
    if (list.length && !(w != null && !+w)) {   // a driver shown but not counted has no tally
      var np = list.filter(function (x) { return x.v > 0; }).length, nn = list.filter(function (x) { return x.v < 0; }).length;
      mol.appendChild(np + nn ? metricTile('Across the eight', np + ' helped · ' + nn + ' hurt',
        (list.length - np - nn) ? (list.length - np - nn) + ' not moved by it right now' : 'Every currency feels it right now')
        : metricTile('Across the eight', 'None moved', 'It is not pushing any currency right now'));
    }
    var evs = driverEvents(key, 21, 6);
    if (evs.length) {
      var ev = evs[0], ew = evWhen(ev);
      var cd = el('span', 'mt-val mono', ew ? countdown(ew - Date.now()) : 'Date to come');
      if (ew) cd.setAttribute('data-ts', ew.getTime());
      var et = metricTile('Next big event', '', ev.title + (ev.ccy ? ' (' + ev.ccy + ')' : '') +
        (ew ? ' · ' + ew.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''), '#calendar');
      var tv = et.querySelector('.mt-val');
      tv.parentNode.replaceChild(cd, tv);
      mol.appendChild(et);
    } else if (key === 'positioning') {
      mol.appendChild(metricTile('Next report', 'Friday', 'The weekly positioning report, as of Tuesday', '#positioning'));
    }
    if (mol.children.length) more.appendChild(mrow);

    // 3. In the news.
    var items = driverNews(key, 10);
    if (items.length) {
      var nr = hubRow('drv-news', name + ' in the news', ['All news →', '#news']);
      var nol = nr.querySelector('ol');
      nol.classList.add('t-news');
      items.forEach(function (it) { nol.appendChild(newsTile(it)); });
      more.appendChild(nr);
    }

    // 4. By currency: all eight, strongest help first, each into its hub.
    if (list.length) {
      var bc = hubSection('By currency', 'drv-ccys');
      var grid = el('ul', 'pillar-tiles');
      list.forEach(function (x) {
        var off = x.d && x.d.counted === false;
        var cls = x.v > 0 ? 'bull' : x.v < 0 ? 'bear' : 'mixed';
        var li = el('li', 'pt card drv-pt ' + (x.v > 0 ? 'pos' : x.v < 0 ? 'neg' : 'zero'));
        var a = el('a', 'drv-pt-link');
        a.href = '#fx/' + x.c.ccy;
        var hd = el('div', 'pt-head');
        var nm = el('span', 'pt-name');
        nm.appendChild(flagEl(x.c.ccy));
        nm.appendChild(document.createTextNode(x.c.name));
        hd.appendChild(nm);
        var tag = el('span', 'pt-tag ' + cls);
        tag.appendChild(trendIcon(cls));
        tag.appendChild(document.createTextNode(off ? 'Not counted' : x.v > 0 ? 'Supports' : x.v < 0 ? 'Weighs' : 'Neutral'));
        hd.appendChild(tag);
        a.appendChild(hd);
        var dn = driverNote(x.d);
        a.appendChild(el('p', 'pt-note', dn ? sentence(dn.charAt(0).toUpperCase() + dn.slice(1))
          : x.v > 0 ? 'Working in the ' + inName(x.c.name) + '’s favour right now.'
          : x.v < 0 ? 'Working against the ' + inName(x.c.name) + ' right now.'
          : 'Not pushing the ' + inName(x.c.name) + ' either way right now.'));
        li.appendChild(a);
        grid.appendChild(li);
      });
      bc.appendChild(grid);
      bc.classList.add('gl-scope');
      if (sourceList(row.sources || row.source, row.source_url).length) bc.appendChild(sourceChips(row.sources || row.source, row.source_url));
      more.appendChild(bc);
    }

    // 4b. Positioning: this week's takeaways from the weekly report.
    if (key === 'positioning') {
      var ms = (cot.data && cot.data.markets) || [];
      var lines = ms.length ? cotTakeaway(ms) : [];
      if (lines.length) {
        var ps = hubSection('This week', 'drv-cot');
        var pc = el('div', 'card cot-take');
        var pul = el('ul', 'cot-lines');
        lines.forEach(function (t) { pul.appendChild(el('li', null, t)); });
        pc.appendChild(pul);
        var pa = el('a', 'more', 'Full positioning board →');
        pa.href = '#positioning';
        pc.appendChild(pa);
        ps.appendChild(pc);
        more.appendChild(ps);
      }
    }

    // 5. Examples: recent or major cases of this driver moving a currency.
    if ((l.examples || []).length) {
      var ex = hubSection('Examples', 'drv-examples');
      var eg = el('ul', 'ex-tiles');
      l.examples.forEach(function (x) {
        var li = el('li', 'ex card gl-scope');
        var eh = el('div', 'ex-head');
        (x.ccys || []).forEach(function (c) { eh.appendChild(flagEl(c)); });
        eh.appendChild(el('span', 'ex-when', x.when));
        li.appendChild(eh);
        li.appendChild(el('h3', 'ex-title', x.title));
        li.appendChild(el('p', 'ex-p', x.text));
        if (x.lesson) li.appendChild(el('p', 'ex-lesson', x.lesson));
        eg.appendChild(li);
      });
      ex.appendChild(eg);
      box.appendChild(ex);
    }

    // 7. Coming up on the calendar.
    if (evs.length) {
      var cu = hubSection('Coming up', 'drv-events');
      var cul = el('ul', 'drv-evs card');
      evs.forEach(function (e) {
        var li = el('li');
        var wn = evWhen(e);
        li.appendChild(el('span', 'drv-ev-when mono', wn ? wn.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : (e.date || '')));
        var t = el('span', 'drv-ev-t');
        if (e.ccy && CCYS.indexOf(e.ccy) >= 0) t.appendChild(flagEl(e.ccy));
        t.appendChild(document.createTextNode(String(e.title).replace(/\s+[myq]\/[myq]$/, '')));
        li.appendChild(t);
        cul.appendChild(li);
      });
      cu.appendChild(cul);
      var ca = el('a', 'more', 'Open the calendar →');
      ca.href = '#calendar';
      cu.appendChild(ca);
      more.appendChild(cu);
    }

    // 8. Keep learning: the other drivers, then related lessons and terms.
    var others = (((learn.data || {}).paths || []).filter(function (p) { return p.id === 'drivers'; })[0] || {}).lessons || [];
    var kr = hubRow('drv-more', 'The other drivers');
    var kol = kr.querySelector('ol');
    kol.classList.add('t-lessons');
    others.forEach(function (id) {
      var o = learn.byId[id];
      if (!o || id === l.id || !o.live) return;
      var li = el('li');
      var a = el('a', 'lt-tile card drv-tile');
      a.href = '#learn/' + encodeURIComponent(id);
      var th = el('span', 'chc-head');
      var b = el('span', 'drv-badge');
      b.appendChild(driverIcon(o.live.key));
      th.appendChild(b);
      var orow = ((learn.engine || {}).rows || []).filter(function (r) { return r.id === o.live.key; })[0];
      th.appendChild(el('span', 'lh-name', (orow && orow.title) || driverName(o.live.key)));
      a.appendChild(th);
      if (o.lead) a.appendChild(el('span', 'lt-lead', firstSentences(o.lead, 1, 30)));
      li.appendChild(a);
      kol.appendChild(li);
    });
    if (kol.children.length) more.appendChild(kr);
    var nav = el('div', 'lesson-nav');
    (l.related || []).forEach(function (id) {
      var o = learn.byId[id];
      if (!o) return;
      var a = el('a', 'chip', o.title);
      a.href = '#learn/' + encodeURIComponent(id);
      nav.appendChild(a);
    });
    (l.terms || []).forEach(function (t) {
      var g = gloss.map[String(t).toLowerCase()];
      if (!g) return;
      var term = gloss.list[g.i];
      var a = el('a', 'chip', term.term);
      a.href = '#learn/' + encodeURIComponent(term.id);
      nav.appendChild(a);
    });
    (l.see || []).forEach(function (x) {
      var a = el('a', 'chip', x.label);
      a.href = x.href;
      nav.appendChild(a);
    });
    if (nav.childNodes.length) {
      var ks = hubSection('Keep learning', 'drv-keep');
      ks.appendChild(nav);
      more.appendChild(ks);
    }
    box.appendChild(nextLessonCard(l));
    if (more.children.length > 1) box.appendChild(more);
    initStrips();
    setTimeout(updateStripNav, 0);
  }
  function lessonSteps(box, l, hTag) {   // each section is one step of the scroll
    (l.sections || []).forEach(function (sx) {
      var sec = el('section', 'learn-sec ls-step');
      sec.appendChild(el(hTag, 'section-label', sx.h));
      sec.appendChild(el('p', 'learn-p', sx.p));
      if (sx.scene && SCENES[sx.scene]) { sec.appendChild(SCENES[sx.scene]()); sec.classList.add('has-pic'); }
      box.appendChild(sec);
    });
  }
  /* A lesson reads as one continuous scroll: the title and lead, then each
     section as a step that rises in, then "Next lesson" in course order. */
  function renderLesson(root, l) {
    if (l.live && l.live.type === 'driver') { renderDriverHub(root, l); revealSteps(root); slideLessonIn(root); return; }
    var unit = courseUnitOf(l.id);
    var back = el('a', 'more learn-back', '\u2190 Learn');
    back.href = '#learn';
    root.appendChild(back);
    var head = el('div', 'view-head');
    var strip = courseStrip(l);
    if (strip) root.appendChild(strip);
    head.appendChild(el('p', 'kicker', (unit ? 'Unit ' + unit.n + ' \u00b7 ' + unit.title + ' \u00b7 ' : '') + (l.minutes || 3) + ' min read'));
    head.appendChild(el('h1', 'view-title', l.title));
    root.appendChild(head);
    root.appendChild(el('p', 'learn-lead', l.lead));
    var card = el('div', 'learn-flow gl-scope');
    lessonSteps(card, l, 'h2');
    var live = lessonLive(l);
    if (live) { live.classList.add('ls-step'); card.appendChild(live); }
    root.appendChild(card);
    root.appendChild(nextLessonCard(l));
    var nav = el('div', 'lesson-nav');
    (l.see || []).forEach(function (x) {
      var a = el('a', 'chip', x.label);
      a.href = x.href;
      nav.appendChild(a);
    });
    if (nav.childNodes.length) root.appendChild(nav);
    revealSteps(root);
    slideLessonIn(root);
  }

  /* The glossary (Rami, 2026-12-08): filter chips by kind (Central banks,
     Data releases, Policy words, Rates & bonds), a search box, and every term
     listed A to Z under its kind. Each term opens its own page. */
  var GLOSS_KINDS = ['Central banks', 'Data releases', 'Policy words', 'Rates & bonds'];
  function renderLearnLibrary(root, terms) {
    var sec = el('section', 'learn-topic');
    sec.id = 'lt-glossary';
    sec.appendChild(el('h2', 'section-label', 'Glossary'));
    sec.appendChild(el('p', 'lt-blurb', 'The words you will meet on Blue Street, in plain English. Dotted words anywhere on the site open the same definitions.'));
    var search = el('input', 'learn-search');
    search.type = 'search';
    search.placeholder = 'Search ' + terms.length + ' terms';
    search.setAttribute('aria-label', 'Search terms');
    sec.appendChild(search);
    var kinds = GLOSS_KINDS.filter(function (k) { return terms.some(function (t) { return t.kind === k; }); });
    terms.forEach(function (t) { var k = t.kind || 'Terms'; if (kinds.indexOf(k) < 0) kinds.push(k); });
    var pick = '';
    var chips = el('div', 'gl-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Filter by kind');
    var cbtn = {};
    ['All'].concat(kinds).forEach(function (k) {
      var b = el('button', 'gl-chip', k);
      b.type = 'button';
      b.addEventListener('click', function () { pick = k === 'All' ? '' : k; paint(); });
      cbtn[k] = b;
      chips.appendChild(b);
    });
    sec.appendChild(chips);
    var out = el('div', 'gl-groups');
    sec.appendChild(out);
    root.appendChild(sec);

    function paint() {
      var q = search.value.trim().toLowerCase();
      out.textContent = '';
      Object.keys(cbtn).forEach(function (k) { cbtn[k].setAttribute('aria-pressed', (k === 'All' ? !pick : k === pick) ? 'true' : 'false'); });
      var any = false;
      kinds.forEach(function (k) {
        if (pick && k !== pick) return;
        var hits = terms.filter(function (t) {
          if ((t.kind || 'Terms') !== k) return false;
          return !q || [t.term, t.definition].concat(t.aliases || []).join(' ').toLowerCase().indexOf(q) >= 0;
        }).sort(function (a, b) { return a.term.toLowerCase() < b.term.toLowerCase() ? -1 : 1; });
        if (!hits.length) return;
        any = true;
        var grp = el('div', 'gl-group');
        grp.appendChild(el('h3', 'gl-group-h', k + ' · ' + hits.length));
        var ul = el('ul', 'gl-list');
        hits.forEach(function (t) {
          var li = el('li');
          var a = el('a', 'gl-row');
          a.href = '#learn/' + encodeURIComponent(t.id);
          a.appendChild(el('span', 'gl-term', t.term));
          a.appendChild(el('span', 'gl-def', t.definition));
          li.appendChild(a);
          ul.appendChild(li);
        });
        grp.appendChild(ul);
        out.appendChild(grp);
      });
      if (!any) out.appendChild(el('p', 'meta gl-none', 'Nothing matches that.'));
    }
    search.addEventListener('input', paint);
    paint();
  }

  function renderLearnTerm(root, t) {
    var back = el('a', 'more learn-back', '← Learn');
    back.href = '#learn';
    root.appendChild(back);
    var head = el('div', 'view-head');
    head.appendChild(el('p', 'kicker', t.kind || 'Term'));
    head.appendChild(el('h1', 'view-title', t.term));
    root.appendChild(head);
    root.appendChild(el('p', 'learn-lead', t.definition));
    if (t.aliases && t.aliases.length) root.appendChild(el('p', 'meta', 'Also written: ' + t.aliases.join(', ')));

    var d = t.detail;
    if (!hasDetail(t)) {
      return;   // plain words or nothing (Rami, 2026-11-16)
    }
    var card = el('div', 'card learn-card');
    [['What it measures', 'measures'], ['Why it moves currencies', 'why_moves_fx'],
     ['What a surprise looks like', 'surprise_looks_like']].forEach(function (s) {
      var v = d[s[1]];
      if (!v || (Array.isArray(v) && !v.length)) return;
      var sec = el('section', 'learn-sec');
      sec.appendChild(el('h2', 'section-label', s[0]));
      if (Array.isArray(v)) {
        var ul = el('ul', 'learn-bullets');
        v.forEach(function (x) { ul.appendChild(el('li', null, x)); });
        sec.appendChild(ul);
      } else {
        sec.appendChild(el('p', 'learn-p', v));
      }
      card.appendChild(sec);
    });

    var live = learnLive(d.calendar);
    if (live) {
      var box = el('section', 'learn-live');
      box.appendChild(el('h2', 'section-label', 'Live from the calendar'));
      if (live.next) {
        var n = live.next;
        var when = n.ts ? fmtDateTime(n.ts) : (n.date + ' (time to be confirmed)');
        var bits = [n.title, when];
        if (n.forecast) bits.push('forecast ' + n.forecast);
        if (n.previous) bits.push('previous ' + n.previous);
        box.appendChild(el('p', 'learn-live-row', 'Next: ' + bits.join(' · ')));
      }
      if (live.last) {
        var l = live.last;
        var lb = [l.title, 'actual ' + l.actual];
        if (l.forecast) lb.push('forecast ' + l.forecast);
        if (l.previous) lb.push('previous ' + l.previous);
        box.appendChild(el('p', 'learn-live-row', 'Last: ' + lb.join(' · ')));
      }
      box.appendChild(el('p', 'meta', 'Pulled from the calendar, so it stays current.'));
      card.appendChild(box);
    }
    root.appendChild(card);

    var rel = (d.related_ids || []).filter(function (r) { return gloss.byId[slugId(r)] != null; });
    if (rel.length) {
      var rw = el('div', 'learn-related');
      rw.appendChild(el('span', 'sources-lbl', 'Related'));
      rel.forEach(function (r) {
        var rt = gloss.list[gloss.byId[slugId(r)]];
        var a = el('a', 'chip', rt.term);
        a.href = '#learn/' + encodeURIComponent(rt.id);
        rw.appendChild(a);
      });
      root.appendChild(rw);
    }
    if (d.sources && d.sources.length) root.appendChild(sourceChips(d.sources));
  }

  /* ---------------- focus mode ----------------
     Big event days (FOMC, CPI, payrolls) take over the top of Today in three
     acts, driven by data/focus.json (Hercules) + the wire thread it names:
       preview — story so far → stakes → setup → forks → what to watch, with
                 a countdown to the print;
       live    — the wire thread as a live blog, refreshed every minute;
       recap   — outcome vs expected, pricing, what it does to the thesis.
     Phase comes from the feed, except preview flips to live on this device
     the moment the countdown hits zero (the feed catches up on its next push).
     Event title / time / ccy / chapter join from calendar.json by event_id;
     focus.json may override them. ?focus-demo=preview|live|recap renders
     assets/focus-demo.json with times shifted to now (labelled as a demo). */
  var focus = { data: null, sig: '', wire: [], seen: null, fresh: 0, phase: null,
                demo: null, demoItems: null, timer: 0, title: document.title };
  var FOCUS_ACTS = [['preview', 'Preview'], ['live', 'Live'], ['recap', 'Recap']];

  /* Focus Mode is tabled (Rami, 2026-10-19): it needs a fresh look after the
     redesign. Off = no focus.json polling and no takeover on Today. The code
     stays; ?focus-demo=preview|live|recap still shows it for the redesign. */
  var FOCUS_ON = false;
  function initFocus() {
    var m = /[?&]focus-demo=(preview|live|recap)\b/.exec(location.search);
    if (m) focus.demo = m[1];
    if (!FOCUS_ON && !focus.demo) return;
    pollFocus();
    setInterval(tickFocus, 1000);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      focus.fresh = 0;
      focusTitle();
      pollFocus();
    });
  }

  /* Re-fetch focus.json (and the wire while live). Every minute while an event
     is armed, every five otherwise; paused while the page is hidden. */
  function pollFocus() {
    clearTimeout(focus.timer);
    var next = function () {
      var armed = focus.data && focus.data.active;
      focus.timer = setTimeout(function () { if (!document.hidden) pollFocus(); else next(); },
        armed ? 60000 : 300000);
    };
    if (focus.demo) {
      if (!focus.data) loadDemo();
      return;
    }
    fetch('data/focus.json', { cache: 'no-store' }).then(function (r) {
      return r.ok ? r.text() : '{"active":false}';
    }).catch(function () { return null; }).then(function (txt) {
      if (txt == null) return null;   // offline — keep what's on screen
      var changed = txt !== focus.sig;
      focus.sig = txt;
      if (changed) {
        try { focus.data = JSON.parse(txt); } catch (e) { focus.data = null; }
      }
      // While live, pull the wire too (new thread items are the live blog).
      if (focus.data && focus.data.active && focusPhase(focus.data) === 'live') {
        return fetchJSON('data/latest.json').then(renderWire).catch(function () {
          if (changed) renderFocus();
        });
      }
      if (changed) renderFocus();
    }).then(next, next);
  }

  function loadDemo() {
    fetch('assets/focus-demo.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      var f = d.focus, now = Date.now();
      var print = now + (focus.demo === 'preview' ? 3 * 3600e3 + 25 * 60e3 : -42 * 60e3);
      f.phase = focus.demo;
      f.ts = new Date(print).toISOString();
      f.demo = true;
      focus.demoItems = focus.demo === 'preview' ? [] : (d.items || []).map(function (it) {
        var c = JSON.parse(JSON.stringify(it));
        c.ts = new Date(print + c.offset_min * 60e3).toISOString();
        return c;
      }).filter(function (it) { return focus.demo === 'recap' || new Date(it.ts) <= now; });
      focus.data = f;
      renderFocus();
    }).catch(function () { /* no demo file */ });
  }

  function focusEvent(f) {
    var evs = (cal.data && cal.data.events) || [];
    for (var i = 0; i < evs.length; i++) if (evs[i].id === f.event_id) return evs[i];
    return {};
  }

  /* Merge the feed with its calendar event. */
  function focusMeta(f) {
    var ev = focusEvent(f);
    var ccy = f.ccy || ev.ccy || [];
    return {
      title: f.title || ev.title || 'Focus event',
      ts: f.ts || ev.ts || null,
      ccy: Array.isArray(ccy) ? ccy : [ccy],
      chapter: f.chapter || ev.chapter || null,
      ev: ev
    };
  }

  function focusPhase(f) {
    var p = f.phase === 'live' || f.phase === 'recap' ? f.phase : 'preview';
    var ts = focusMeta(f).ts;
    if (p === 'preview' && ts && Date.now() >= new Date(ts).getTime()) p = 'live';
    return p;
  }

  /* Thread items for the live blog / recap, newest first. */
  function focusItems(f) {
    if (f.demo) return (focus.demoItems || []).slice().sort(function (a, b) { return new Date(b.ts) - new Date(a.ts); });
    var tid = f.thread || f.event_id;
    return (focus.wire || []).filter(function (it) { return tid && it.thread === tid; })
      .sort(function (a, b) { return new Date(b.ts) - new Date(a.ts); });
  }
  function itemKey(it) { return it.ts + '|' + it.headline; }

  function renderFocus() {
    var box = $('#focus'), view = $('#view-today'), badge = $('#focus-badge');
    if (!box) return;
    var f = (FOCUS_ON || focus.demo) ? focus.data : null;
    if (!f || !f.active) {
      box.hidden = true;
      box.textContent = '';
      if (view) view.classList.remove('focus-on');
      if (badge) badge.hidden = true;
      focus.phase = null;
      focusTitle();
      return;
    }
    var phase = focusPhase(f), meta = focusMeta(f), items = focusItems(f);

    // New live updates since the last render (first render seeds silently).
    var keys = items.map(itemKey), freshKeys = {};
    if (focus.seen) keys.forEach(function (k) { if (!focus.seen[k]) freshKeys[k] = true; });
    var nFresh = Object.keys(freshKeys).length;
    if (nFresh && document.hidden) focus.fresh += nFresh;
    focus.seen = {};
    keys.forEach(function (k) { focus.seen[k] = true; });

    // Act change: animate in, and keep the class through the re-renders that
    // follow straight after (wire refresh) so the animation isn't cut.
    if (focus.phase && focus.phase !== phase) focus.flipAt = Date.now();
    focus.phase = phase;
    box.className = 'focus gl-scope phase-' + phase + (Date.now() - (focus.flipAt || 0) < 1500 ? ' flipped' : '');
    box.removeAttribute('data-gl');   // rebuilt below → glossary pass again
    box.textContent = '';
    box.hidden = false;
    if (view) view.classList.add('focus-on');
    if (badge) {
      badge.textContent = phase === 'live' ? 'Live' : phase === 'recap' ? 'Recap' : 'Focus';
      badge.className = 'badge focus-badge ' + phase;
      badge.hidden = false;
    }

    if (f.demo) {
      box.appendChild(el('p', 'focus-demo', 'Demo with sample data — not a real event. Real focus days run from data/focus.json.'));
    }
    box.appendChild(focusHead(f, meta, phase));
    if (phase === 'preview') focusPreview(box, f, meta);
    else if (phase === 'live') focusLive(box, f, meta, items, freshKeys);
    else focusRecap(box, f, meta, items);

    var tail = el('div', 'focus-tail');
    tail.appendChild(el('span', 'kicker', 'Today’s edition'));
    tail.appendChild(el('span', 'meta', 'The rest of the day’s read continues below'));
    box.appendChild(tail);

    focusTitle();
    tickFocus();
    measureScenes();
    queueScroll();
  }

  function focusTitle() {
    var p = focus.phase;
    var pre = p === 'live' ? (focus.fresh ? '(' + focus.fresh + ') ' : '') + '● LIVE · ' : '';
    document.title = pre + focus.title;
  }

  /* Head: act stepper, title, stakes, print time — and the clock for the act. */
  function focusHead(f, meta, phase) {
    var head = el('header', 'focus-head');
    var acts = el('ol', 'focus-acts');
    acts.setAttribute('aria-label', 'Focus mode acts');
    var at = FOCUS_ACTS.map(function (a) { return a[0]; }).indexOf(phase);
    FOCUS_ACTS.forEach(function (a, i) {
      var li = el('li', i < at ? 'done' : i === at ? 'now' : null);
      li.appendChild(el('span', 'mono', String(i + 1)));
      li.appendChild(document.createTextNode(' ' + a[1]));
      if (i === at) li.setAttribute('aria-current', 'step');
      acts.appendChild(li);
    });
    head.appendChild(acts);

    var kick = el('p', 'kicker focus-kicker');
    kick.appendChild(el('span', 'focus-pill ' + phase, phase === 'live' ? 'Live' : phase === 'recap' ? 'Recap' : 'Focus'));
    meta.ccy.forEach(function (c) {
      var a = el('a', 'tag ccy mono', c);
      a.href = '#fx/' + c;
      kick.appendChild(a);
    });
    head.appendChild(kick);
    head.appendChild(el('h1', 'display focus-title', meta.title));
    if (f.stakes) head.appendChild(el('p', 'focus-stakes', f.stakes));

    if (meta.ts) {
      var w = new Date(meta.ts);
      var when = el('p', 'focus-when');
      var ct = w.toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' CT';
      var mine = fmtClock(w);
      when.appendChild(el('span', null, (phase === 'preview' ? 'Prints ' : 'Printed ') + ct));
      if (tzOpt() || ct.indexOf(mine) < 0) when.appendChild(el('span', 'meta', ' · ' + mine + ' your time'));
      head.appendChild(when);

      if (phase === 'preview') {
        var cd = el('div', 'focus-cd');
        cd.id = 'focus-cd';
        cd.setAttribute('data-focus-ts', w.getTime());   // ticked by tickFocus
        cd.setAttribute('role', 'timer');
        [['d', 'days'], ['h', 'hrs'], ['m', 'min'], ['s', 'sec']].forEach(function (u) {
          var c = el('span', 'cd-cell');
          c.appendChild(el('b', 'mono cd-' + u[0], '--'));
          c.appendChild(el('small', null, u[1]));
          cd.appendChild(c);
        });
        head.appendChild(cd);
      } else {
        var el2 = el('p', 'focus-elapsed mono');
        el2.id = 'focus-elapsed';
        el2.setAttribute('data-focus-ts', w.getTime());
        head.appendChild(el2);
      }
    }
    return head;
  }

  function focusSection(cls, label, sub) {
    var s = el('section', 'focus-sec ' + cls);
    s.setAttribute('data-reveal', '');
    s.appendChild(el('h2', 'section-label', label));
    if (sub) s.appendChild(el('p', 'meta focus-sub', sub));
    return s;
  }

  function beatsList(beats) {
    var ol = el('ol', 'beats');
    beats.forEach(function (b, i) {
      var li = el('li', i === beats.length - 1 ? 'last' : null);
      withFigures(li, b);
      ol.appendChild(li);
    });
    return ol;
  }

  function setupTiles(setup) {
    var g = el('div', 'setup-tiles');
    [['consensus', 'Consensus'], ['previous', 'Previous'], ['priced', 'Priced']].forEach(function (k) {
      if (!setup || !setup[k[0]]) return;
      var t = el('div', 'setup-tile');
      t.appendChild(el('span', 'callout-lbl', k[1]));
      t.appendChild(withFigures(el('p'), setup[k[0]]));
      g.appendChild(t);
    });
    return g;
  }

  /* Forks: conditional branches, never a call. `played` marks the branch the
     print took (recap). */
  function forkCards(forks, played) {
    var g = el('div', 'forks');
    forks.forEach(function (fk, i) {
      var c = el('div', 'fork' + (played == null ? '' : i === played ? ' played' : ' not-played'));
      if (played === i) c.appendChild(el('span', 'fork-flag', 'Played out'));
      var a = el('p', 'fork-if');
      a.appendChild(el('span', 'callout-lbl', 'If'));
      withFigures(a, fk['if'] || '');
      c.appendChild(a);
      var b = el('p', 'fork-then');
      b.appendChild(el('span', 'callout-lbl', 'Then'));
      b.appendChild(document.createTextNode(fk.then || ''));
      c.appendChild(b);
      g.appendChild(c);
    });
    return g;
  }

  function focusPreview(box, f, meta) {
    if ((f.story_so_far || []).length) {
      var s1 = focusSection('sec-story', 'How we got here');
      s1.appendChild(beatsList(f.story_so_far));
      box.appendChild(s1);
    }
    if (f.setup) {
      var s2 = focusSection('sec-setup', 'The setup');
      s2.appendChild(setupTiles(f.setup));
      box.appendChild(s2);
    }
    if ((f.forks || []).length) {
      var s3 = focusSection('sec-forks', 'The forks', 'Conditional branches, not a call — the board is set, you form the bias.');
      s3.appendChild(forkCards(f.forks));
      box.appendChild(s3);
    }
    if ((f.watch || []).length) {
      var s4 = focusSection('sec-watch', 'What to watch');
      var ul = el('ul', 'watch');
      f.watch.forEach(function (w) { ul.appendChild(withFigures(el('li'), w)); });
      s4.appendChild(ul);
      box.appendChild(s4);
    }
    focusLinks(box, f, meta);
  }

  /* The board (setup + forks) stays one tap away while it breaks. */
  function boardBlock(f, open) {
    var d = el('details', 'focus-board');
    if (open) d.open = true;
    d.appendChild(el('summary', null, 'The board — setup & forks'));
    if (f.setup) d.appendChild(setupTiles(f.setup));
    if ((f.forks || []).length) d.appendChild(forkCards(f.forks));
    return d;
  }

  function liveEntry(it, fresh) {
    var li = el('li', 'blog-item' + (fresh ? ' fresh' : ''));
    var t = el('time', 'blog-time mono');
    var w = new Date(it.ts);
    t.dateTime = it.ts;
    t.title = fmtDateTime(it.ts, true);
    t.appendChild(el('b', null, fmtClock(w)));
    t.appendChild(el('small', null, relTime(it.ts)));
    li.appendChild(t);
    var body = el('div', 'blog-body');
    if (fresh) body.appendChild(el('span', 'blog-new', 'New'));
    var h = el('h3', 'blog-hl');
    var hu = safeUrl(it.url);
    if (hu) h.appendChild(extLink(it.headline, hu)); else h.textContent = it.headline;
    body.appendChild(h);
    var parts = fxPart(it);
    if (parts.fx) {
      var fx = el('div', 'fx-callout small');
      fx.appendChild(el('span', 'callout-lbl', 'FX'));
      fx.appendChild(withFigures(el('p'), parts.fx.text));
      body.appendChild(fx);
    }
    parts.rest.forEach(function (p) {
      var para = el('p', 'blog-p');
      if (p.key) para.appendChild(el('span', 'lbl', p.key === 'numbers' ? 'Numbers' : 'Meaning'));
      withFigures(para, p.text);
      body.appendChild(para);
    });
    if ((it.sources || []).length) body.appendChild(sourceChips(it.sources));
    li.appendChild(body);
    return li;
  }

  function focusLive(box, f, meta, items, freshKeys) {
    box.appendChild(boardBlock(f, window.innerWidth >= 760));
    var sec = el('section', 'focus-sec sec-blog');
    var hd = el('div', 'blog-head');
    hd.appendChild(el('h2', 'section-label', 'Live'));
    hd.appendChild(el('span', 'meta', f.demo ? 'Demo updates' : 'Updates appear here as it breaks · refreshes every minute'));
    sec.appendChild(hd);
    if (!items.length) {
      sec.appendChild(el('p', 'blog-empty', 'Waiting for the first update — this page refreshes itself, no need to reload.'));
    } else {
      var ol = el('ol', 'liveblog');
      items.forEach(function (it) { ol.appendChild(liveEntry(it, freshKeys[itemKey(it)])); });
      sec.appendChild(ol);
    }
    var nx = items.length && items[0].next;
    if (nx) {
      var n = el('div', 'wire-next');
      n.appendChild(el('span', 'callout-lbl', 'What’s next'));
      var nt = nx.replace(/^Next:\s*/i, '');
      n.appendChild(el('p', null, nt.charAt(0).toUpperCase() + nt.slice(1)));
      sec.appendChild(n);
    }
    box.appendChild(sec);
    if ((f.watch || []).length) {
      var d = el('details', 'focus-board');
      d.appendChild(el('summary', null, 'What to watch'));
      var ul = el('ul', 'watch');
      f.watch.forEach(function (w) { ul.appendChild(withFigures(el('li'), w)); });
      d.appendChild(ul);
      box.appendChild(d);
    }
  }

  var VERDICTS = { confirms: 'Confirms the thesis', breaks: 'Breaks the thesis', mixed: 'Mixed for the thesis' };

  function focusRecap(box, f, meta, items) {
    var r = f.recap || {};
    if (r.outcome) {
      var o = el('p', 'recap-outcome');
      withFigures(o, r.outcome);
      o.setAttribute('data-reveal', '');
      box.appendChild(o);
    }
    var s1 = focusSection('sec-result', 'Outcome vs expected');
    var tiles = el('div', 'setup-tiles recap-tiles');
    var exp = r.expected || (f.setup && f.setup.consensus);
    [['Actual', r.actual, 'actual'], ['Expected', exp], ['Pricing', r.pricing, 'pricing']].forEach(function (t) {
      if (!t[1]) return;
      var d = el('div', 'setup-tile' + (t[2] ? ' ' + t[2] : ''));
      d.appendChild(el('span', 'callout-lbl', t[0]));
      d.appendChild(withFigures(el('p'), t[1]));
      tiles.appendChild(d);
    });
    if (tiles.childNodes.length) { s1.appendChild(tiles); box.appendChild(s1); }

    var th = r.thesis;
    if (th && (th.verdict || th.note)) {
      var s2 = focusSection('sec-thesis', 'The standing thesis');
      var v = String(th.verdict || '').toLowerCase();
      var card = el('div', 'thesis ' + (VERDICTS[v] ? v : 'mixed'));
      card.appendChild(el('span', 'thesis-verdict', VERDICTS[v] || 'Thesis check'));
      if (th.note) card.appendChild(el('p', null, th.note));
      s2.appendChild(card);
      box.appendChild(s2);
    }
    if ((f.forks || []).length) {
      var played = typeof r.fork === 'number' ? r.fork : null;
      var s3 = focusSection('sec-forks', 'The forks', played == null ? 'The branches set before the print.' : 'Which branch the print took.');
      s3.appendChild(forkCards(f.forks, played));
      box.appendChild(s3);
    }
    if (items.length) {
      var s4 = focusSection('sec-unfold', 'How it unfolded');
      var ol = el('ol', 'arc');
      items.slice().reverse().forEach(function (u) {
        var li = el('li');
        var when = el('time', 'mono', fmtClock(new Date(u.ts)));
        when.dateTime = u.ts;
        when.title = fmtDateTime(u.ts, true);
        li.appendChild(when);
        var b = el('div', 'arc-body');
        b.appendChild(el('p', 'arc-hl', u.headline));
        var pp = fxPart(u);
        if (pp.fx) b.appendChild(el('p', 'arc-fx', 'FX: ' + pp.fx.text));
        li.appendChild(b);
        ol.appendChild(li);
      });
      s4.appendChild(ol);
      box.appendChild(s4);
    }
    if ((f.story_so_far || []).length) {
      var d = el('details', 'focus-board');
      d.appendChild(el('summary', null, 'How we got here'));
      d.appendChild(beatsList(f.story_so_far));
      box.appendChild(d);
    }
    focusLinks(box, f, meta);
  }

  function focusLinks(box, f, meta) {
    var row = el('div', 'focus-links');
    row.setAttribute('data-reveal', '');
    if (meta.chapter && story && (story.chapters || [])[meta.chapter - 1]) {
      var a = el('a', 'btn', 'In the world story: ' + story.chapters[meta.chapter - 1].title + ' →');
      a.href = chapterHref(meta.chapter) || '#fx';
      row.appendChild(a);
    }
    var c = el('a', 'btn ghost', 'On the calendar →');
    c.href = '#calendar';
    row.appendChild(c);
    if ((f.sources || []).length) row.appendChild(sourceChips(f.sources));
    box.appendChild(row);
  }

  /* Every second: countdown / elapsed clock, and the preview → live flip at
     print time. */
  function tickFocus() {
    if (!focus.data || !focus.data.active) return;
    if (focus.phase === 'preview' && focusPhase(focus.data) === 'live') {
      renderFocus();
      pollFocus();          // start pulling the wire right away
      return;
    }
    var now = Date.now();
    var cd = $('#focus-cd');
    if (cd) {
      var ms = Math.max(0, +cd.getAttribute('data-focus-ts') - now);
      var s = Math.floor(ms / 1000);
      var v = { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 };
      Object.keys(v).forEach(function (k) {
        var n = cd.querySelector('.cd-' + k);
        if (n) n.textContent = pad2(v[k]);
      });
      cd.classList.toggle('no-days', v.d === 0);
      cd.classList.toggle('soon', ms < 15 * 60000);
      cd.setAttribute('aria-label', 'Prints in ' + countdown(ms));
    }
    var ep = $('#focus-elapsed');
    if (ep) {
      var mins = Math.max(0, Math.floor((now - +ep.getAttribute('data-focus-ts')) / 60000));
      ep.textContent = mins < 1 ? 'Just printed' : (mins < 60 ? mins + ' min' : Math.floor(mins / 60) + 'h ' + pad2(mins % 60) + 'm') + ' since the print';
    }
  }

})();
