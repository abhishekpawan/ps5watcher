/* PS5 Watcher: renders the page from JSON files (see DATA-CONTRACT.md).
   Plain ES, no dependencies. Data goes into the page through textContent / DOM APIs only. */
(function () {
  'use strict';

  var FILES = ['projects', 'games', 'firmware', 'news', 'github'];
  var CHECKS = {
    projects: function (d) { return d && d.headline && Array.isArray(d.ladder) && Array.isArray(d.projects); },
    games: function (d) { return d && Array.isArray(d.games); },
    firmware: function (d) { return d && Array.isArray(d.entries); },
    news: function (d) { return d && Array.isArray(d.items); },
    github: function (d) { return d && d.repos && typeof d.repos === 'object'; }
  };
  // undefined = still loading, null = failed, object = loaded
  var state = { site: null, projects: undefined, games: undefined, firmware: undefined, news: undefined, github: undefined };
  var ui = { newsAll: false, gq: '', gshown: 24, gview: 'top', gsort: 'best', gall: 48 };
  var STEPS = ['Started', 'Boots', 'Starts games', 'In-game', 'Playable', 'Smooth'];
  var STEAM = 'https://cdn.cloudflare.steamstatic.com/steam/apps/';
  var DAY = 86400000;

  var params = new URLSearchParams(location.search);
  var skipLive = ['localhost', '127.0.0.1', '[::1]'].indexOf(location.hostname) !== -1 || params.get('local') === '1';
  var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---------- small helpers ---------- */

  function $(id) { return document.getElementById(id); }

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }

  function attrs(el, o) { for (var k in o) el.setAttribute(k, o[k]); return el; }

  function safeUrl(u) {
    if (typeof u !== 'string' || u.indexOf('https://') !== 0) return null;
    try { new URL(u); } catch (e) { return null; }
    return u;
  }

  function link(label, url, cls) {
    var u = safeUrl(url);
    if (!u) return null;
    var a = h('a', cls, label);
    a.href = u;
    a.rel = 'noopener noreferrer';
    return a;
  }

  function msg(text, isErr) { return h('p', 'msg' + (isErr ? ' err' : ''), text); }
  function num(n) { return typeof n === 'number' && isFinite(n) ? n.toLocaleString('en') : null; }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's') + ' ago'; }
  function clampLevel(n) { return typeof n === 'number' ? Math.min(5, Math.max(0, Math.round(n))) : 0; }

  // "3 hours ago". Date-only values (YYYY-MM-DD) are counted in whole days.
  function ago(ts) {
    var t = Date.parse(ts);
    if (isNaN(t)) return 'unknown';
    var now = Date.now();
    if (typeof ts === 'string' && ts.length === 10) {
      var d = Math.floor(now / DAY) - Math.floor(t / DAY);
      if (d <= 0) return 'today';
      if (d === 1) return 'yesterday';
      return d < 60 ? d + ' days ago' : plural(Math.round(d / 30), 'month');
    }
    var s = Math.max(0, Math.round((now - t) / 1000));
    if (s < 60) return 'just now';
    var m = Math.round(s / 60);
    if (m < 60) return plural(m, 'minute');
    var hr = Math.round(m / 60);
    if (hr < 48) return plural(hr, 'hour');
    var d2 = Math.round(hr / 24);
    if (d2 < 60) return plural(d2, 'day');
    return plural(Math.round(d2 / 30), 'month');
  }

  function absDate(ts) {
    var t = new Date(ts);
    if (isNaN(t)) return '';
    return t.toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  function timeEl(ts) {
    var e = h('time', null, ago(ts));
    e.dateTime = ts;
    e.title = absDate(ts);
    e.setAttribute('data-rel', ts);
    return e;
  }

  function refreshTimes() {
    var list = document.querySelectorAll('time[data-rel]');
    for (var i = 0; i < list.length; i++) list[i].textContent = ago(list[i].getAttribute('data-rel'));
  }

  // Run one section's renderer; a failure only affects that section.
  function safe(host, fn) {
    try { fn(); } catch (e) {
      if (window.console) console.error(e);
      if (host) host.replaceChildren(msg('This part could not be shown. The rest of the page still works.', true));
    }
  }

  function levelName(level) {
    var ladder = state.projects && state.projects.ladder || [];
    for (var i = 0; i < ladder.length; i++) if (ladder[i].level === level) return ladder[i].name;
    return STEPS[level] || 'Step ' + (level + 1);
  }
  // A game at step 0 simply does not run.
  function gameStep(level) { return level === 0 ? 'Nothing yet' : levelName(level); }

  function project(id) {
    var list = state.projects && state.projects.projects || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function projectName(id) { var p = project(id); return p ? p.name : id; }

  function repoData(p) {
    var gh = state.github;
    var r = p && p.repo && gh && gh.repos ? gh.repos[p.repo] : null;
    return r && r.ok === true ? r : null;
  }

  function plays(p) { return p.stats && typeof p.stats.playable === 'number' ? p.stats.playable : 0; }

  // Highest step, then most playable games, then GitHub stars, then name.
  function ranked() {
    function stars(p) { var r = repoData(p); return r && typeof r.stars === 'number' ? r.stars : -1; }
    return state.projects.projects.slice().sort(function (a, b) {
      return (clampLevel(b.level) - clampLevel(a.level)) || (plays(b) - plays(a)) || (stars(b) - stars(a)) || String(a.name).localeCompare(String(b.name));
    });
  }

  /* ---------- motion: all of it runs once, and not at all with reduced motion ---------- */

  var seen = {};
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      io.unobserve(en.target);
      if (en.target._onview) en.target._onview();
    });
  }, { threshold: 0.2 }) : null;

  function onView(el, fn) { if (!io) { fn(); return; } el._onview = fn; io.observe(el); }

  // Adds class "in" the first time the element scrolls into view (at once if seen before).
  function revealOnce(el, key) {
    if (reduce || seen[key]) { el.classList.add('in'); seen[key] = true; return; }
    onView(el, function () { seen[key] = true; el.classList.add('in'); });
  }

  function countTo(el, v) {
    el._v = v;
    if (el._done || reduce || !io) { el.textContent = v.toLocaleString('en'); el._done = true; return; }
    if (el._wait) return;
    el._wait = true;
    el.textContent = '0';
    onView(el, function () {
      var t0 = performance.now();
      (function step(t) {
        var k = Math.min(1, (t - t0) / 900);
        el.textContent = Math.round(el._v * (1 - Math.pow(1 - k, 3))).toLocaleString('en');
        if (k < 1) requestAnimationFrame(step); else el._done = true;
      })(t0);
    });
  }

  /* ---------- images (Steam covers, GitHub avatars) ---------- */

  function initials(t) {
    var w = String(t).replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/);
    return ((w[0] || '?')[0] + (w.length > 1 ? w[1][0] : (w[0] || '')[1] || '')).toUpperCase();
  }

  function hue(t) {
    var n = 0;
    for (var i = 0; i < t.length; i++) n = (n * 31 + t.charCodeAt(i)) % 360;
    return n;
  }

  function tile(text, cls) {
    var d = h('div', cls + ' ini', initials(text));
    d.style.setProperty('--h', String(hue(text)));
    d.setAttribute('aria-hidden', 'true');
    return d;
  }

  function artEntry(title) { return state.games && state.games.art && state.games.art[title]; }

  function artId(title) {
    var a = artEntry(title);
    return a && Number.isInteger(a.steam_appid) && a.steam_appid > 0 ? a.steam_appid : null;
  }

  // IGDB cover id for games not sold on Steam (DATA-CONTRACT.md, art). Steam stays first.
  function igdbId(title) {
    var a = artEntry(title);
    return a && !artId(title) && typeof a.igdb_image_id === 'string' && /^[a-z0-9]+$/.test(a.igdb_image_id) ? a.igdb_image_id : null;
  }

  // True when the game has a real cover (Steam or IGDB): used for ranking, so covered games come first.
  function hasArt(title) { return !!(artId(title) || igdbId(title)); }

  // Newer Steam apps keep their header under a hashed folder: games.json then gives the exact address (art.image).
  var STEAM_NEW = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/';
  function artImage(title) {
    var id = artId(title), a = id && state.games.art[title], u = a && a.image;
    return typeof u === 'string' && u.indexOf(STEAM_NEW + id + '/') === 0 && !/["'<>\s?#]/.test(u) ? u : null;
  }

  /* Designed title tile for games with no cover at all: the title on a dark tinted gradient.
     Six tones that sit with the violet accent; the tone comes from a hash of the title, so it never changes.
     Small boxes (xs, sm, thumb, md on phones) show up to three initials; md on wide screens and lg show the title. */
  var TILE_SKIP = { the: 1, of: 1, and: 1, a: 1, an: 1, in: 1, to: 1, for: 1, on: 1 };
  function tileInitials(t) {
    var w = String(t).replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
    var k = w.filter(function (x) { return !TILE_SKIP[x.toLowerCase()]; });
    if (k.length) w = k;
    if (w.length < 2) return ((w[0] || '?').slice(0, 2)).toUpperCase();
    return w.slice(0, 3).map(function (x) { return x[0]; }).join('').toUpperCase();
  }

  function titleTile(title, cls) {
    var n = 0;
    for (var i = 0; i < title.length; i++) n = (n * 31 + title.charCodeAt(i)) >>> 0;
    var d = h('div', 'cover ' + cls + ' tt tone-' + (n % 6) + (title.length > 26 ? ' long' : ''));
    // Both are in the tile; the CSS shows the title where the box is big enough and the initials where it is not.
    d.appendChild(h('span', 'tt-text', title));
    d.appendChild(h('span', 'tt-ini', tileInitials(title)));
    d.setAttribute('aria-hidden', 'true');
    return d;
  }

  // IGDB portrait cover, shown whole and centred over a blurred, darkened copy of itself that fills the landscape box.
  // Two images (no inline styles: the page's CSP blocks them).
  var IGDB = 'https://images.igdb.com/igdb/image/upload/';
  function igdbImg(id, cls, alt) {
    var img = new Image();
    img.className = cls;
    img.alt = alt;
    img.width = 264; img.height = 374;
    img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.srcset = IGDB + 't_cover_big/' + id + '.jpg 1x, ' + IGDB + 't_cover_big_2x/' + id + '.jpg 2x';
    img.src = IGDB + 't_cover_big/' + id + '.jpg';
    return img;
  }

  // Official Steam header art if we know the game's app id, an IGDB cover otherwise, else a title tile.
  function cover(title, cls) {
    var gid = igdbId(title);
    if (gid) {
      var gw = h('div', 'cover igdb ' + cls);
      var bg = igdbImg(gid, 'cover-bg', '');
      bg.setAttribute('aria-hidden', 'true');
      var fg = igdbImg(gid, 'cover-fg', title);
      fg.addEventListener('error', function () { gw.replaceWith(titleTile(title, cls)); });
      gw.appendChild(bg); gw.appendChild(fg);
      return gw;
    }
    var id = artId(title);
    if (!id) return titleTile(title, cls);
    var wrap = h('div', 'cover ' + cls);
    var img = new Image();
    img.addEventListener('error', function () { wrap.replaceWith(titleTile(title, cls)); });
    img.alt = title;
    img.width = 460; img.height = 215;
    img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.src = artImage(title) || STEAM + id + '/header.jpg';
    wrap.appendChild(img);
    return wrap;
  }

  function avatar(p, cls) {
    var r = repoData(p);
    var u = r && safeUrl(r.avatar_url);
    if (!u) return tile(p.name || '?', 'logo ' + cls);
    var wrap = h('span', 'logo ' + cls);
    var img = new Image();
    img.addEventListener('error', function () { wrap.replaceWith(tile(p.name || '?', 'logo ' + cls)); });
    img.alt = '';
    img.width = 96; img.height = 96;
    img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.src = u + (u.indexOf('?') > -1 ? '&' : '?') + 's=96';
    wrap.appendChild(img);
    return wrap;
  }

  /* ---------- loading ---------- */

  function fetchJSON(url, ms) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, ms || 10000);
    return fetch(url, { cache: 'no-cache', signal: ctl.signal }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error(url + ' ' + r.status);
      return r.json();
    }, function (e) { clearTimeout(timer); throw e; });
  }

  // Live copy first (so bot updates show without a redeploy), then the local copy.
  function loadData(name) {
    var base = !skipLive && state.site && typeof state.site.data_live_base === 'string' ? state.site.data_live_base : null;
    var local = function () {
      return fetchJSON('data/' + name + '.json').then(function (d) {
        if (!CHECKS[name](d)) throw new Error(name + ' has the wrong shape');
        return d;
      });
    };
    if (!base || base.indexOf('https://') !== 0) return local();
    return fetchJSON(base + name + '.json', 8000).then(function (d) {
      if (!CHECKS[name](d)) throw new Error('live ' + name + ' has the wrong shape');
      return d;
    }).catch(local);
  }

  /* ---------- derived data ---------- */

  var ixCache = { g: null, v: null };
  // Game rows grouped by project and by title (built once per games.json).
  function ix() {
    var g = state.games;
    if (!g) return null;
    if (ixCache.g === g) return ixCache.v;
    var byP = {}, byT = new Map();
    g.games.forEach(function (r) {
      if (!r || typeof r.title !== 'string' || typeof r.level !== 'number') return;
      (byP[r.project] = byP[r.project] || []).push(r);
      var t = byT.get(r.title);
      if (!t) { var nn = norm(r.title); t = { title: r.title, n: nn, w: nn.split(' '), rows: [], best: 0, date: '', fps: -1, agree: 0, names: [] }; byT.set(r.title, t); }
      t.rows.push(r);
      if (r.level > t.best) t.best = r.level;
      if (typeof r.date === 'string' && r.date > t.date) t.date = r.date; // newest row date across projects
      var f = fpsLow(r.fps);
      if (f !== null && f > t.fps) t.fps = f;
      if (r.level >= 3) t.agree++; // projects that get it to gameplay or better
    });
    var titles = Array.from(byT.values());
    // Every name a title can be found by: its own, plus the "aliases" listed in games.json (GTA 5, FF7, ...).
    titles.forEach(function (t) {
      var al = g.aliases && Array.isArray(g.aliases[t.title]) ? g.aliases[t.title] : [];
      t.names = [t.title].concat(al.filter(function (a) { return typeof a === 'string'; })).map(function (nm) {
        var fn = fold(norm(nm));
        return { n: fn, w: fn.split(' ') };
      });
    });
    // Which titles have their own page (/games/<slug>/), so the page only links where one exists.
    // Same rule as tools/build-pages.mjs (wantsPage, Latin slug, first wins).
    var taken = Object.create(null);
    titles.forEach(function (t) {
      t.slug = slugOf(t.title);
      t.page = false;
      if (!(t.best >= 2 || t.rows.some(function (r) { return r.level >= 3; }))) return;
      if (!/^[a-z0-9-]+$/.test(t.slug) || taken[t.slug]) return;
      taken[t.slug] = true;
      t.page = true;
    });
    ixCache = { g: g, v: { byP: byP, byT: byT, titles: titles, sorted: {} } };
    return ixCache.v;
  }

  function newestUpdate() {
    var dates = [];
    ['projects', 'games', 'firmware', 'news'].forEach(function (k) { if (state[k] && state[k].updated) dates.push(state[k].updated); });
    if (state.github && state.github.generated_at) dates.push(state.github.generated_at);
    var best = null, bt = -Infinity;
    dates.forEach(function (d) { var t = Date.parse(d); if (!isNaN(t) && t > bt) { bt = t; best = d; } });
    return best;
  }

  /* ---------- top bar and hero ---------- */

  function renderUpdated() {
    var box = $('updated');
    var ts = newestUpdate();
    if (!ts) {
      var pending = FILES.some(function (k) { return state[k] === undefined; });
      box.textContent = pending ? 'Loading…' : 'Update time unknown';
      return;
    }
    box.replaceChildren('Updated ', timeEl(ts));
  }

  function renderHero() {
    var p = state.projects;
    var a = $('hero-a'), detail = $('hero-detail');
    if (p === null) {
      a.textContent = 'Hmm.';
      detail.textContent = 'We could not load the latest status. Please try again in a minute.';
      $('progress-expl').textContent = '';
    } else if (p) {
      var hl = p.headline;
      $('hero-q').textContent = hl.question || 'Can you play PS5 games on a PC yet?';
      a.textContent = hl.answer || '';
      detail.textContent = hl.detail || '';
      var pct = typeof hl.overall_progress === 'number' ? Math.min(100, Math.max(0, hl.overall_progress)) : null;
      if (pct !== null) {
        $('progress-fill').style.setProperty('--p', String(Math.max(1, pct)));
        $('progress').setAttribute('aria-valuenow', String(pct));
        $('progress').setAttribute('aria-valuetext', pct + ' percent');
        countTo($('progress-num'), pct);
        revealOnce($('progress'), 'progress');
      }
      $('progress-expl').textContent = hl.progress_explainer || '';
    }

    var x = ix(), total = $('counter-total');
    if (x) {
      var c = { start: 0, play: 0, smooth: 0 };
      x.titles.forEach(function (t) {
        if (t.best >= 2) c.start++;
        if (t.best >= 4) c.play++;
        if (t.best === 5) c.smooth++;
      });
      countTo($('cnt-start'), c.start);
      countTo($('cnt-play'), c.play);
      countTo($('cnt-smooth'), c.smooth);
      total.textContent = 'Out of ' + x.titles.length.toLocaleString('en') + ' games we track. A game counts once, at the best step any project reaches with it.';
    } else if (state.games === null) {
      total.textContent = 'The game counts could not be loaded right now.';
    }
    var sd = $('short-date'), nu = state.projects && state.projects.updated;
    if (sd && nu && !isNaN(Date.parse(nu))) sd.textContent = new Date(nu).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    var m = $('how-count-extra');
    if (m) m.textContent = state.games && state.games.source_note ? state.games.source_note : '';
  }

  function fact(id, main, sub, accentPart, thumb) {
    var dd = $(id);
    dd.replaceChildren();
    var box = thumb ? add(h('div', 'fact-row'), thumb, h('div', 'fact-text')) : dd;
    var tx = thumb ? box.lastChild : dd;
    tx.appendChild(document.createTextNode(main));
    if (accentPart) { tx.appendChild(document.createTextNode(' · ')); tx.appendChild(h('span', 'accent', accentPart)); }
    if (sub) tx.appendChild(h('span', 'sub', sub));
    if (thumb) dd.appendChild(box);
  }

  // The game with the highest step; ties go to one with cover art, then one with an fps figure.
  function bestGame(rows) {
    var best = null;
    function score(g) { return (g.level * 4) + (hasArt(g.title) ? 2 : 0) + (g.fps ? 1 : 0); }
    rows.forEach(function (g) { if (!best || score(g) > score(best)) best = g; });
    return best;
  }

  function renderNow() {
    var p = state.projects, g = state.games, f = state.firmware;
    if (p === null) fact('now-lead', 'Unavailable', 'The project list could not be loaded.');
    else if (p) {
      var lead = ranked()[0];
      if (lead) {
        var lv = clampLevel(lead.level);
        fact('now-lead', lead.name, 'Step ' + (lv + 1) + ' of 6', levelName(lv), avatar(lead, 'sm'));
      } else fact('now-lead', 'No projects yet', '');
    }
    var x = ix();
    if (g === null || (g && p === null)) fact('now-game', 'Unavailable', 'The game list could not be loaded.');
    else if (x && p) {
      var rows = [];
      x.titles.forEach(function (t) { t.rows.forEach(function (r) { rows.push(r); }); });
      var b = bestGame(rows);
      if (b) fact('now-game', b.title, gameStep(clampLevel(b.level)) + ' on ' + projectName(b.project) + (b.fps ? ', about ' + b.fps + ' fps' : ''), null, cover(b.title, 'thumb'));
      else fact('now-game', 'No games yet', '');
    }
    if (f === null) fact('now-jb', 'Unavailable', 'The jailbreak data could not be loaded.');
    else if (f) {
      var full = null;
      for (var i = 0; i < f.entries.length; i++) if (f.entries[i].status === 'full') { full = f.entries[i]; break; }
      var latest = f.latest_firmware && f.latest_firmware.version ? 'Newest PS5 software: ' + f.latest_firmware.version : '';
      if (full) fact('now-jb', 'Fully hacked: ' + full.firmware, latest);
      else fact('now-jb', 'No full hack is public', latest);
    }
  }

  /* ---------- the track (every project on the six steps) ---------- */

  function renderTrack() {
    var host = $('track'), p = state.projects;
    if (p === undefined) return;
    if (p === null) { host.replaceChildren(h('li', 'msg err', 'The steps could not be loaded right now.')); return; }
    var list = ranked(), lead = list[0];
    var maxLevel = lead ? clampLevel(lead.level) : -1;
    var steps = p.ladder.slice().sort(function (a, b) { return a.level - b.level; });
    host.replaceChildren.apply(host, steps.map(function (s) {
      var li = h('li', 'step' + (s.level <= maxLevel ? ' reached' : ''));
      li.setAttribute('data-level', String(s.level));
      li.style.setProperty('--i', String(s.level));
      var chips = h('div', 'chips');
      list.forEach(function (x) {
        if (clampLevel(x.level) === s.level) chips.appendChild(h('span', 'chip' + (x === lead ? ' lead' : ''), x.name));
      });
      var seg = h('span', 'seg');
      seg.setAttribute('aria-hidden', 'true');
      add(li, chips, seg, h('span', 'lbl', s.name));
      return li;
    }));
    revealOnce(host, 'track');
  }

  /* ---------- leaderboard rows ---------- */

  function sparkline(weekly) {
    var NS = 'http://www.w3.org/2000/svg';
    var n = weekly.length, W = 120, H = 36, gap = 2;
    var bw = (W - gap * (n - 1)) / n;
    var max = Math.max.apply(null, weekly.concat([1]));
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'spark');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Code changes per week over the last ' + n + ' weeks, oldest on the left');
    var base = document.createElementNS(NS, 'line');
    base.setAttribute('x1', '0'); base.setAttribute('x2', String(W)); base.setAttribute('y1', String(H - 0.5)); base.setAttribute('y2', String(H - 0.5));
    svg.appendChild(base);
    weekly.forEach(function (v, i) {
      var ht = Math.max(2, (v / max) * (H - 3));
      var r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', String(i * (bw + gap)));
      r.setAttribute('y', String(H - 1 - ht));
      r.setAttribute('width', String(bw));
      r.setAttribute('height', String(ht));
      r.setAttribute('rx', '1.5');
      if (i === n - 1) r.setAttribute('class', 'last');
      svg.appendChild(r);
    });
    return svg;
  }

  function metric(label, cls) {
    var box = h('div', 'metric' + (cls ? ' ' + cls : ''));
    box.appendChild(h('dt', null, label));
    return box;
  }

  function metricsList(p) {
    var dl = h('dl', 'metrics');
    var gh = state.github, r = repoData(p), note = null;
    if (!p.repo) note = 'No official code to track';
    else if (gh === undefined) note = 'Loading code activity…';
    else if (!r) note = 'GitHub data unavailable';

    if (note) {
      var n = metric('Code activity', 'wide');
      n.appendChild(h('dd', 'metrics-note', note));
      dl.appendChild(n);
    } else {
      var st = metric('GitHub stars');
      st.appendChild(h('dd', 'mono', '★ ' + (num(r.stars) || '–')));
      dl.appendChild(st);

      var ch = metric('Code changes this week', 'mact');
      var cd = h('dd', 'act');
      if (Array.isArray(r.weekly_commits) && r.weekly_commits.length) {
        cd.appendChild(sparkline(r.weekly_commits.map(function (v) { return typeof v === 'number' ? v : 0; })));
      }
      var c7 = num(r.commits_7d), box = h('span');
      box.appendChild(h('span', 'mono', c7 !== null ? c7 : '–'));
      var c4 = num(r.commits_30d);
      if (c4 !== null) box.appendChild(h('span', 'small', c4 + ' in the last 4 weeks'));
      cd.appendChild(box);
      ch.appendChild(cd);
      dl.appendChild(ch);

      var last = metric('Last code change');
      var ld = h('dd');
      if (r.last_commit && r.last_commit.date) {
        ld.appendChild(timeEl(r.last_commit.date));
        if (r.last_commit.message) {
          var m = h('span', 'small');
          var ml = link('“' + r.last_commit.message + '”', r.last_commit.url);
          if (ml) m.appendChild(ml); else m.textContent = '“' + r.last_commit.message + '”';
          ld.appendChild(m);
        }
      } else ld.textContent = 'Unknown';
      last.appendChild(ld);
      dl.appendChild(last);

      var rel = metric('Latest release');
      var rd = h('dd');
      if (r.latest_release && r.latest_release.tag) {
        rd.appendChild(link(r.latest_release.tag, r.latest_release.url) || document.createTextNode(r.latest_release.tag));
        if (r.latest_release.date) { var sm = h('span', 'small'); sm.appendChild(timeEl(r.latest_release.date)); rd.appendChild(sm); }
      } else rd.textContent = 'No release yet';
      rel.appendChild(rd);
      dl.appendChild(rel);
    }

    if (p.stats && typeof p.stats.tested === 'number') {
      var t = metric('Games tested');
      var td = h('dd', 'mono', num(p.stats.tested));
      var bits = [];
      if (typeof p.stats.playable === 'number') bits.push(p.stats.playable + ' playable');
      if (typeof p.stats.smooth === 'number') bits.push(p.stats.smooth + ' smooth');
      if (bits.length) td.appendChild(h('span', 'small', bits.join(', ')));
      t.appendChild(td);
      dl.appendChild(t);
    }
    return dl;
  }

  function stepbar(level, key) {
    var bar = h('div', 'stepbar');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', 'Step ' + (level + 1) + ' of 6: ' + levelName(level));
    for (var i = 0; i < 6; i++) {
      var cell = h('div', 'sb' + (i <= level ? ' on' : '') + (i === level ? ' cur' : ''));
      cell.setAttribute('data-l', String(i));
      cell.style.setProperty('--i', String(i));
      add(cell, h('i'), h('span', null, levelName(i)));
      bar.appendChild(cell);
    }
    revealOnce(bar, key);
    return bar;
  }

  /* technical figures a project publishes (hidden when there are none) */
  function techFold(p) {
    var list = Array.isArray(p.tech) ? p.tech.filter(function (t) { return t && t.label; }) : [];
    if (!list.length) return null;
    var d = h('details', 'tech');
    d.appendChild(h('summary', null, 'Technical details (' + list.length + ')'));
    var grid = h('div', 'tech-grid');
    list.forEach(function (t) {
      var item = h('div', 'tech-item');
      item.appendChild(h('div', 'tech-label', t.label));
      var hasTotal = typeof t.value === 'number' && typeof t.total === 'number' && t.total > 0;
      var unit = t.unit ? (t.unit === '%' ? '%' : ' ' + t.unit) : '';
      var val = typeof t.value === 'number' ? num(t.value) : String(t.value == null ? '–' : t.value);
      item.appendChild(h('div', 'tech-val mono', hasTotal ? val + ' / ' + num(t.total) + unit : val + unit));
      if (hasTotal) {
        var m = h('div', 'tech-meter');
        m.setAttribute('role', 'img');
        m.setAttribute('aria-label', Math.round(t.value / t.total * 100) + ' percent');
        var f = h('i');
        f.style.width = Math.min(100, Math.max(0, t.value / t.total * 100)) + '%';
        m.appendChild(f);
        item.appendChild(m);
      }
      if (t.plain) item.appendChild(h('p', 'tech-plain', t.plain));
      var foot = h('p', 'tech-src');
      if (t.as_of) foot.appendChild(document.createTextNode('as of ' + absDate(t.as_of) + ' · '));
      var sl = link('source', t.source);
      if (sl) foot.appendChild(sl);
      if (foot.firstChild) item.appendChild(foot);
      grid.appendChild(item);
    });
    d.appendChild(grid);
    return d;
  }

  /* ---------- custom dropdown (written once, used wherever the site sorts) ---------- */

  var SORTS = [['best', 'Best first'], ['az', 'A to Z'], ['new', 'Newest first']];
  var openDd = null; // the one dropdown that is open right now (its API object)

  function closeDropdown() { if (openDd) openDd.close(false); }

  // dropdown({ id, label, options: [[value, text], ...], value, onChange }) returns the element.
  // Pattern: button (aria-haspopup="listbox") + a listbox that takes focus when open and points at the
  // current option with aria-activedescendant. The open list is position: fixed (placed from the button's
  // rectangle) so no overflow: hidden ancestor, like the panel's, can ever clip it.
  function dropdown(o) {
    var opts = o.options, cur = 0, act = 0, isOpen = false, spaceDown = false, typed = '', typedAt = 0;
    opts.forEach(function (op, i) { if (op[0] === o.value) cur = i; });
    var wrap = h('div', 'dd');
    var lab = h('span', 'sr', o.label); lab.id = o.id + '-lab';
    var btn = h('button', 'dd-btn'); btn.type = 'button'; btn.id = o.id;
    var val = h('span', 'dd-val', opts[cur][1]); val.id = o.id + '-val';
    var chev = h('span', 'dd-chev'); chev.setAttribute('aria-hidden', 'true');
    var list = h('ul', 'dd-list'); list.id = o.id + '-list'; list.hidden = true;
    attrs(btn, { 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-controls': list.id, 'aria-labelledby': lab.id + ' ' + val.id });
    attrs(list, { role: 'listbox', tabindex: '-1', 'aria-labelledby': lab.id });
    add(btn, val, chev);
    var items = opts.map(function (op, i) {
      var li = h('li', 'dd-opt', op[1]);
      attrs(li, { role: 'option', id: o.id + '-o' + i, 'aria-selected': String(i === cur) });
      li.addEventListener('click', function () { choose(i); });
      li.addEventListener('mousemove', function () { if (act !== i) setActive(i, false); });
      list.appendChild(li);
      return li;
    });
    add(wrap, lab, btn, list);

    function setActive(i, scroll) {
      act = i;
      items.forEach(function (li, j) { li.classList.toggle('act', j === i); });
      list.setAttribute('aria-activedescendant', items[i].id);
      if (scroll && items[i].scrollIntoView) items[i].scrollIntoView({ block: 'nearest' });
    }

    function place() {
      var r = btn.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) { api.close(false); return; } // the button scrolled out of view
      list.style.minWidth = r.width + 'px';
      list.style.maxWidth = Math.max(120, vw - 16) + 'px';
      list.style.maxHeight = '';
      var lh = list.offsetHeight, lw = list.offsetWidth;
      var below = vh - r.bottom - 12, above = r.top - 12;
      var up = lh > below && above > below; // open upwards only when it does not fit below and there is more room above
      var room = Math.max(96, up ? above : below);
      list.style.maxHeight = room + 'px';
      var top = up ? r.top - Math.min(lh, room) - 6 : r.bottom + 6;
      var left = Math.min(Math.max(8, r.right - lw), Math.max(8, vw - lw - 8)); // right edge lines up with the button
      list.style.top = Math.round(top) + 'px';
      list.style.left = Math.round(left) + 'px';
    }
    function onMove(e) { if (e && e.target === list) return; place(); } // scrolling inside the list itself is fine

    function setOpen(open, refocus) {
      if (open === isOpen) return;
      if (open) {
        if (openDd && openDd !== api) openDd.close(false);
        isOpen = true; openDd = api;
        list.hidden = false;
        btn.setAttribute('aria-expanded', 'true');
        place();
        if (!isOpen) return; // place() closed it: its button is off screen
        setActive(cur, true);
        list.focus({ preventScroll: true });
        window.addEventListener('scroll', onMove, true);
        window.addEventListener('resize', onMove);
      } else {
        isOpen = false; spaceDown = false;
        if (openDd === api) openDd = null;
        list.hidden = true;
        list.removeAttribute('aria-activedescendant');
        btn.setAttribute('aria-expanded', 'false');
        window.removeEventListener('scroll', onMove, true);
        window.removeEventListener('resize', onMove);
        if (refocus) btn.focus();
      }
    }
    var api = { wrap: wrap, close: function (refocus) { setOpen(false, refocus); } };

    function choose(i) {
      var changed = i !== cur;
      cur = i;
      items.forEach(function (li, j) { li.setAttribute('aria-selected', String(j === i)); });
      val.textContent = opts[i][1];
      setOpen(false, true);
      if (changed && o.onChange) o.onChange(opts[i][0]);
    }

    // Enter and Space on the button open it through its normal click; only the arrows are added here.
    btn.addEventListener('click', function () { setOpen(!isOpen, true); });
    btn.addEventListener('keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); }
    });
    list.addEventListener('keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      var k = e.key, n = items.length;
      if (k === 'ArrowDown') { e.preventDefault(); setActive(Math.min(n - 1, act + 1), true); }
      else if (k === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, act - 1), true); }
      else if (k === 'Home') { e.preventDefault(); setActive(0, true); }
      else if (k === 'End') { e.preventDefault(); setActive(n - 1, true); }
      else if (k === 'Enter') { e.preventDefault(); choose(act); }
      else if (k === ' ') { e.preventDefault(); spaceDown = true; } // chosen on key up, so the key up never lands on the button
      else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false, true); }
      else if (k === 'Tab') { setOpen(false, true); } // focus goes back to the button, then Tab moves on from there
      else if (k.length === 1 && /\S/.test(k)) { // type a letter: jump to the next option that starts with it
        var now = Date.now();
        typed = now - typedAt < 700 ? typed + k.toLowerCase() : k.toLowerCase();
        typedAt = now;
        var from = typed.length > 1 ? act : act + 1;
        for (var s = 0; s < n; s++) {
          var j = (from + s) % n;
          if (opts[j][1].toLowerCase().indexOf(typed) === 0) { setActive(j, true); break; }
        }
      }
    });
    list.addEventListener('keyup', function (e) {
      if (e.key === ' ' && spaceDown) { spaceDown = false; choose(act); }
    });
    if (!dropdown.wired) { // one listener for the page: a press outside the open list closes it
      dropdown.wired = true;
      document.addEventListener('pointerdown', function (e) {
        if (openDd && !openDd.wrap.contains(e.target)) openDd.close(false);
      });
    }
    return wrap;
  }

  /* ----- a project's full game list (built the first time its row is opened) ----- */

  var FILTERS = [[5, 'Smooth'], [4, 'Playable'], [3, 'In-game'], [2, 'Starts games'], [1, 'Boots'], [0, 'Nothing yet']];

  function projectRows(p) { var x = ix(); return x && x.byP[p.id] || []; }

  function sortRows(rows, how) {
    var a = rows.slice();
    if (how === 'az') a.sort(function (x, y) { return x.title.localeCompare(y.title); });
    else if (how === 'new') a.sort(function (x, y) { return String(y.date || '').localeCompare(String(x.date || '')) || x.title.localeCompare(y.title); });
    else a.sort(function (x, y) { return (y.level - x.level) || (x.title.localeCompare(y.title)); });
    return a;
  }

  // Links to the generated pages. A game links only when it has a page (see ix()); every project has one.
  function gameHref(title) {
    var x = ix(), t = x && x.byT.get(title);
    return t && t.page ? '/games/' + t.slug + '/' : null;
  }
  function projectHref(id) { return '/projects/' + encodeURIComponent(id) + '/'; }
  // `el` gets the text, or a link with that text when href is set.
  function maybeLink(el, text, href, cls) {
    if (!href) { el.textContent = text; return el; }
    var a = h('a', cls || 'tlink', text);
    a.href = href;
    el.appendChild(a);
    return el;
  }

  function gameItem(g) {
    var li = h('li', 'gitem');
    li.appendChild(cover(g.title, 'sm'));
    var body = h('div', 'gbody');
    var top = h('div', 'gtop');
    top.appendChild(maybeLink(h('strong', 'gtitle'), g.title, gameHref(g.title)));
    var sp = h('span', 'sp', gameStep(clampLevel(g.level)));
    sp.setAttribute('data-l', String(clampLevel(g.level)));
    top.appendChild(sp);
    if (g.fps) top.appendChild(h('span', 'fps mono', g.fps + ' fps'));
    body.appendChild(top);
    if (g.notes) body.appendChild(h('p', 'gnotes', g.notes));
    var meta = h('p', 'gmeta');
    if (g.date) meta.appendChild(document.createTextNode(absDate(g.date)));
    var sl = link('source', g.source);
    if (sl) { if (meta.firstChild) meta.appendChild(document.createTextNode(' · ')); meta.appendChild(sl); }
    if (meta.firstChild) body.appendChild(meta);
    li.appendChild(body);
    return li;
  }

  function buildPanel(r) {
    var p = r.p, ui_ = r.ui, rows = projectRows(p);
    var inner = r.panelIn;
    closeDropdown();
    inner.replaceChildren();
    if (state.games === null) { inner.appendChild(msg('The game list could not be loaded right now.', true)); return; }
    if (!rows.length) { inner.appendChild(msg('We have not listed any games for ' + p.name + ' yet.')); }
    else {
      // source note
      var note = h('p', 'pnl-note');
      note.appendChild(document.createTextNode('From ' + p.name + '’s own compatibility list · ' + rows.length.toLocaleString('en') + ' games'));
      var asOf = (p.stats && p.stats.as_of) || (state.games && state.games.updated);
      if (asOf) note.appendChild(document.createTextNode(' · as of ' + absDate(asOf)));
      var sl = link('Open the list', p.stats && p.stats.source);
      if (sl) { note.appendChild(document.createTextNode(' · ')); note.appendChild(sl); }
      inner.appendChild(note);

      var counts = [0, 0, 0, 0, 0, 0];
      rows.forEach(function (g) { counts[clampLevel(g.level)]++; });

      // stacked bar: how this project's games spread over the steps (each part filters the list)
      var dist = h('div', 'dist');
      dist.setAttribute('role', 'group');
      dist.setAttribute('aria-label', 'Games by step. Choose a part to filter the list.');
      var fbtns = [];
      for (var lv = 0; lv <= 5; lv++) if (counts[lv]) {
        var seg = h('button', 'dseg');
        seg.type = 'button';
        seg.setAttribute('data-l', String(lv));
        seg.style.flexGrow = String(counts[lv]);
        seg.title = gameStep(lv) + ': ' + counts[lv];
        seg.setAttribute('aria-label', gameStep(lv) + ': ' + counts[lv] + ' games. Show only these.');
        seg.setAttribute('aria-pressed', 'false');
        seg.addEventListener('click', toggleFilter.bind(null, r, lv));
        fbtns.push([lv, seg]);
        dist.appendChild(seg);
      }
      inner.appendChild(dist);

      // filter chips (they double as the legend)
      var chips = h('div', 'fchips');
      chips.setAttribute('role', 'group');
      chips.setAttribute('aria-label', 'Filter by step');
      var all = h('button', 'fc', 'All ' + rows.length.toLocaleString('en'));
      all.type = 'button';
      all.setAttribute('aria-pressed', 'true');
      all.addEventListener('click', function () { ui_.lvl = -1; ui_.shown = 30; refreshList(r); });
      chips.appendChild(all);
      fbtns.push([-1, all]);
      FILTERS.forEach(function (f) {
        if (!counts[f[0]]) return;
        var b = h('button', 'fc');
        b.type = 'button';
        b.setAttribute('data-l', String(f[0]));
        b.setAttribute('aria-pressed', 'false');
        b.appendChild(h('i', 'dot'));
        b.appendChild(document.createTextNode(f[1] + ' ' + counts[f[0]].toLocaleString('en')));
        b.addEventListener('click', toggleFilter.bind(null, r, f[0]));
        fbtns.push([f[0], b]);
        chips.appendChild(b);
      });
      inner.appendChild(chips);
      r.fbtns = fbtns;

      // search and sort
      var ctl = h('div', 'pnl-ctl');
      var sid = 'q-' + p.id, oid = 's-' + p.id;
      var l1 = h('label', 'sr', 'Search ' + p.name + ' games'); l1.htmlFor = sid;
      var q = h('input', 'gsearch');
      attrs(q, { type: 'search', id: sid, placeholder: 'Search ' + rows.length.toLocaleString('en') + ' games…', autocomplete: 'off', spellcheck: 'false' });
      q.value = ui_.q;
      var timer = null;
      q.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () { ui_.q = q.value.trim().toLowerCase(); ui_.shown = 30; refreshList(r); }, 120);
      });
      var sel = dropdown({ id: oid, label: 'Sort ' + p.name + ' games', options: SORTS, value: ui_.sort, onChange: function (v) { ui_.sort = v; ui_.shown = 30; refreshList(r); } });
      add(ctl, l1, q, sel);
      inner.appendChild(ctl);

      var cnt = h('p', 'pnl-count');
      cnt.setAttribute('aria-live', 'polite');
      var list = h('ul', 'glist');
      var more = h('button', 'moreb', 'Show 30 more');
      more.type = 'button';
      more.addEventListener('click', function () { ui_.shown += 30; refreshList(r, true); });
      add(inner, cnt, list, more);
      r.cnt = cnt; r.list = list; r.more = more;
      refreshList(r);
    }
    var tf = techFold(p);
    if (tf) inner.appendChild(tf);
  }

  function toggleFilter(r, lv) {
    r.ui.lvl = r.ui.lvl === lv ? -1 : lv;
    r.ui.shown = 30;
    refreshList(r);
  }

  function refreshList(r, keepScroll) {
    var u = r.ui, rows = projectRows(r.p);
    r.fbtns.forEach(function (f) { f[1].setAttribute('aria-pressed', String(f[0] === u.lvl)); });
    var out = rows.filter(function (g) {
      return (u.lvl < 0 || clampLevel(g.level) === u.lvl) && (!u.q || g.title.toLowerCase().indexOf(u.q) !== -1);
    });
    out = sortRows(out, u.sort);
    var shown = out.slice(0, u.shown);
    r.list.replaceChildren.apply(r.list, shown.map(gameItem));
    var filtered = u.q || u.lvl >= 0;
    if (!out.length) {
      r.cnt.textContent = u.q ? 'No games match “' + u.q + '”. Try a shorter word or clear the filter.' : 'No games at this step yet.';
    } else {
      r.cnt.textContent = (filtered ? out.length.toLocaleString('en') + ' of ' + rows.length.toLocaleString('en') + ' games' : rows.length.toLocaleString('en') + ' games') +
        (out.length > shown.length ? ', showing ' + shown.length : '');
    }
    r.more.hidden = out.length <= shown.length;
    r.more.textContent = 'Show ' + Math.min(30, out.length - shown.length) + ' more';
  }

  function setOpen(r, open) {
    r.open = open;
    r.el.classList.toggle('open', open);
    r.btn.setAttribute('aria-expanded', String(open));
    if (!open) closeDropdown();
    r.panel.inert = !open;
    r.btnText.textContent = open ? 'Hide the game list' : r.label;
    if (open && !r.built) { r.built = true; buildPanel(r); }
  }

  function gamesLabel(p) {
    var n = projectRows(p).length;
    if (state.games === undefined) return 'Loading games…';
    if (!n) return 'Game list';
    return 'See all ' + n.toLocaleString('en') + ' games';
  }

  var rowEls = {};

  function makeRow(p) {
    var level = clampLevel(p.level);
    var art = h('article', 'row');
    art.setAttribute('data-level', String(level));
    var hid = 'proj-' + p.id, pid = 'pnl-' + p.id;
    art.id = p.id; // stable anchor, e.g. /#anyps5
    art.setAttribute('aria-labelledby', hid);
    var r = { p: p, el: art, ui: { lvl: -1, q: '', sort: 'best', shown: 30 }, open: false, built: false };

    r.rank = h('div', 'row-rank mono');
    art.appendChild(r.rank);

    var head = h('div', 'row-head');
    var nameLine = h('div', 'name-line');
    r.logo = h('span', 'logo-slot');
    var title = maybeLink(h('h3'), p.name || 'Unnamed project', p.id ? projectHref(p.id) : null);
    title.id = hid;
    add(nameLine, r.logo, title);
    head.appendChild(nameLine);
    head.appendChild(h('p', 'repo', p.repo || 'No official repository confirmed'));
    var pills = h('ul', 'pills');
    var isPort = p.kind === 'port-tool';
    var kind = h('li', 'pill kind', isPort ? 'Port tool' : 'Emulator');
    kind.title = isPort ? 'Rewrites a game so it runs on a PC.' : 'Pretends to be a PS5 on your PC.';
    pills.appendChild(kind);
    (Array.isArray(p.platforms) ? p.platforms : []).forEach(function (pl) { pills.appendChild(h('li', 'pill', pl)); });
    if (p.active === false) pills.appendChild(h('li', 'pill inactive', 'Not active'));
    head.appendChild(pills);
    head.appendChild(h('p', 'kind-help', isPort ? 'Rewrites a game so it runs on a PC.' : 'Pretends to be a PS5 on your PC.'));
    art.appendChild(head);

    art.appendChild(add(h('div', 'row-result'), h('span', 'result-name', levelName(level)), h('span', 'result-count', 'Step ' + (level + 1) + ' of 6')));

    var body = h('div', 'row-body');
    body.appendChild(stepbar(level, 'bar-' + p.id));
    if (p.status_text) body.appendChild(h('p', 'status', p.status_text));
    r.metrics = h('div', 'metrics-slot');
    body.appendChild(r.metrics);
    if (p.watch_out) body.appendChild(add(h('p', 'warn'), h('strong', null, 'Watch out: '), document.createTextNode(p.watch_out)));
    if (Array.isArray(p.official_links) && p.official_links.length) {
      var ul = h('ul', 'btns');
      p.official_links.forEach(function (l) {
        var a = l && link(l.label || 'Link', l.url);
        if (a) ul.appendChild(add(h('li'), a));
      });
      if (ul.children.length) { ul.setAttribute('aria-label', 'Official links for ' + p.name); body.appendChild(ul); }
    }
    if (p.how_it_works) {
      var d = h('details', 'how');
      d.appendChild(h('summary', null, 'How it works'));
      d.appendChild(h('p', null, p.how_it_works));
      body.appendChild(d);
    }

    // the expand control and the panel it opens
    r.btn = h('button', 'expand');
    r.btn.type = 'button';
    attrs(r.btn, { 'aria-expanded': 'false', 'aria-controls': pid });
    r.btnText = h('span', 'expand-text', 'Loading games…');
    add(r.btn, r.btnText, h('span', 'chev'));
    r.btn.querySelector('.chev').setAttribute('aria-hidden', 'true');
    r.panel = h('div', 'panel');
    r.panel.id = pid;
    r.panel.inert = true;
    r.panelIn = h('div', 'panel-in');
    r.panel.appendChild(r.panelIn);
    add(body, r.btn, r.panel);
    art.appendChild(body);

    r.btn.addEventListener('click', function () { setOpen(r, !r.open); });
    // the whole top of the row opens it too (links and buttons keep their own job)
    [r.rank, head, art.querySelector('.row-result')].forEach(function (z) {
      z.addEventListener('click', function (e) { if (!e.target.closest('a, button, summary')) setOpen(r, !r.open); });
    });
    return r;
  }

  function fillRow(r) {
    var p = r.p;
    r.logo.replaceChildren(avatar(p, 'md'));
    r.metrics.replaceChildren(metricsList(p));
    r.label = gamesLabel(p);
    if (!r.open) r.btnText.textContent = r.label;
    var n = projectRows(p).length;
    r.btn.disabled = state.games !== undefined && !n && state.games !== null && false;
    if (r.built && r.gamesRef !== state.games) { buildPanel(r); }
    r.gamesRef = state.games;
  }

  function renderRace() {
    var host = $('race-body'), p = state.projects;
    if (p === undefined) return;
    if (p === null) { host.replaceChildren(msg('The list of projects could not be loaded right now. Please try again later.', true)); return; }
    var list = ranked();
    var els = list.map(function (x, i) {
      var r = rowEls[x.id];
      if (!r) r = rowEls[x.id] = makeRow(x);
      r.rank.textContent = String(i + 1);
      r.el.classList.toggle('first', i === 0);
      fillRow(r);
      return r.el;
    });
    var cur = Array.prototype.slice.call(host.children);
    var same = cur.length === els.length && els.every(function (e, i) { return e === cur[i]; });
    if (!same) host.replaceChildren.apply(host, els);
  }

  /* ---------- the six steps, explained ---------- */

  function renderLadder() {
    var host = $('ladder-body'), p = state.projects;
    if (p === undefined) return;
    if (p === null) { host.replaceChildren(h('li', 'msg err', 'The steps could not be loaded right now.')); return; }
    var steps = p.ladder.slice().sort(function (a, b) { return a.level - b.level; });
    host.replaceChildren.apply(host, steps.map(function (s) {
      var li = h('li', 'rung');
      li.setAttribute('data-level', String(s.level));
      var bar = h('span', 'rung-bar');
      bar.setAttribute('aria-hidden', 'true');
      add(li, bar, h('div', 'rung-num', 'Step ' + (s.level + 1) + ' of 6'), h('div', 'rung-name', s.name), h('p', 'rung-plain', s.plain));
      var here = p.projects.filter(function (x) { return clampLevel(x.level) === s.level; }).map(function (x) { return x.name; });
      if (here.length) li.appendChild(h('p', 'rung-here', 'Right now: ' + here.join(', ')));
      return li;
    }));
  }

  /* ---------- game search (every game, every project) ---------- */

  function stepChip(row) {
    var lv = clampLevel(row.level);
    var txt = projectName(row.project) + ' · ' + gameStep(lv) + (row.fps ? ' · ' + row.fps + ' fps' : '');
    var a = link(txt, row.source, 'pchip');
    if (!a) a = h('span', 'pchip', txt);
    a.setAttribute('data-l', String(lv));
    if (row.notes) a.title = row.notes;
    return a;
  }

  function gameCard(t) {
    // A card with a page is one link (the title link stretches over the card); cards without a page stay plain.
    var li = h('li', 'gcard' + (t.page ? ' has-page' : ''));
    li.appendChild(cover(t.title, 'lg'));
    var b = h('div', 'gcard-b');
    b.appendChild(maybeLink(h('h4'), t.title, t.page ? '/games/' + t.slug + '/' : null, 'gcard-link'));
    var chips = h('div', 'pchips');
    t.rows.slice().sort(function (a, c) { return c.level - a.level; }).forEach(function (r) { chips.appendChild(stepChip(r)); });
    b.appendChild(chips);
    li.appendChild(b);
    return li;
  }

  function searchTitles(q) { return askSearch(q); }

  // Best first: highest step, then the best speed a tester stated (60 fps beats nothing), then more projects that
  // reach gameplay with it, then listed by more projects, then has cover art, then title.
  function byPromise(a, b) {
    return (b.best - a.best) || (b.fps - a.fps) || (b.agree - a.agree) || (b.rows.length - a.rows.length) || ((hasArt(b.title) ? 1 : 0) - (hasArt(a.title) ? 1 : 0)) || a.title.localeCompare(b.title);
  }

  // Every game title in the chosen order (cached per games.json). Newest first = most recent row date
  // across projects; titles without a date come last.
  function allSorted(how) {
    var x = ix();
    if (x.sorted[how]) return x.sorted[how];
    var a = x.titles.slice();
    if (how === 'az') a.sort(function (p, q) { return p.title.localeCompare(q.title); });
    else if (how === 'new') a.sort(function (p, q) {
      if (!p.date !== !q.date) return p.date ? -1 : 1;
      return (p.date === q.date ? 0 : p.date > q.date ? -1 : 1) || p.title.localeCompare(q.title);
    });
    else a.sort(byPromise);
    return (x.sorted[how] = a);
  }

  function promising() { return allSorted('best').slice(0, 12); }

  var SORT_WORDS = { best: 'best first', az: 'A to Z', 'new': 'newest first' };

  var gamesBuilt = false;
  function renderGames() {
    var host = $('games-body');
    if (state.games === undefined) return;
    if (state.games === null) { host.replaceChildren(msg('The game list could not be loaded right now. The rest of the page still works.', true)); gamesBuilt = false; return; }
    if (!gamesBuilt) {
      gamesBuilt = true;
      host.replaceChildren();
      var lab = h('label', 'sr', 'Search all games'); lab.htmlFor = 'gq';
      var q = h('input', 'gsearch big');
      attrs(q, { type: 'search', id: 'gq', placeholder: 'Type a game name, for example “Elden”…', autocomplete: 'off', spellcheck: 'false' });
      q.value = ui.gq;
      var timer = null;
      q.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () { ui.gq = q.value.trim(); ui.gshown = 24; renderGames(); }, 140);
      });
      host.appendChild(h('div', 'gbar'));
      host.firstChild.appendChild(lab); host.firstChild.appendChild(q);
      var cnt = h('p', 'pnl-count'); cnt.id = 'gcount'; cnt.setAttribute('aria-live', 'polite');
      var out = h('ul', 'gcards'); out.id = 'gout';
      var more = h('button', 'moreb', 'Show more'); more.type = 'button'; more.id = 'gmore';
      more.addEventListener('click', function () { if (ui.gq) ui.gshown += 24; else ui.gall += 48; renderGames(); }); // no focus jump: the button stays put
      var allLine = h('p', 'gall');
      allLine.appendChild(document.createTextNode('Or see every game on one page: '));
      var allA = h('a', null, 'All games, A to Z');
      allA.href = '/games/';
      allLine.appendChild(allA);
      var head0 = h('h3', 'gh', ''); head0.id = 'ghead'; head0.tabIndex = -1; // focus lands here after "Show all"
      // sort and way back, only in the "All games" view
      var tools = h('div', 'gtools'); tools.id = 'gtools'; tools.hidden = true;
      var back = h('button', 'linkb', 'Back to most promising'); back.type = 'button';
      back.addEventListener('click', function () { ui.gview = 'top'; renderGames(); $('gshowall').focus(); });
      add(tools, dropdown({ id: 'gsort', label: 'Sort all games', options: SORTS, value: ui.gsort, onChange: function (v) { ui.gsort = v; ui.gall = 48; renderGames(); } }), back);
      var showAll = h('button', 'moreb', ''); showAll.type = 'button'; showAll.id = 'gshowall';
      showAll.addEventListener('click', function () { ui.gview = 'all'; ui.gall = 48; renderGames(); $('ghead').focus(); });
      add(host, allLine, head0, cnt, tools, out, more, showAll);
    }
    var x = ix(), cnt2 = $('gcount'), out2 = $('gout'), more2 = $('gmore'), head = $('ghead'), tools2 = $('gtools'), showAll2 = $('gshowall');
    var list, total = x.titles.length.toLocaleString('en');
    if (!ui.gq && ui.gview === 'all') {
      var sorted = allSorted(ui.gsort);
      list = sorted.slice(0, ui.gall);
      head.textContent = 'All games';
      cnt2.textContent = (list.length < sorted.length ? 'Showing ' + list.length.toLocaleString('en') + ' of ' + total + ' games' : 'Showing all ' + total + ' games') + ', ' + SORT_WORDS[ui.gsort] + '.';
      tools2.hidden = false;
      showAll2.hidden = true;
      more2.hidden = sorted.length <= list.length;
      out2.replaceChildren.apply(out2, list.map(gameCard));
      return;
    }
    tools2.hidden = true;
    if (!ui.gq) {
      list = promising();
      head.textContent = 'Most promising games';
      cnt2.textContent = 'Searching across ' + total + ' games from every project. Here are the ones that get furthest today.';
      more2.hidden = true;
      showAll2.hidden = false;
      showAll2.textContent = 'Show all ' + total + ' games';
      out2.replaceChildren.apply(out2, list.map(gameCard));
      return;
    }
    showAll2.hidden = true;
    var all = searchTitles(ui.gq);
    list = all.slice(0, ui.gshown);
    var near = all.length ? [] : askClosest(ui.gq);
    if (near.length) list = near;
    head.textContent = near.length ? 'Closest matches' : 'Results';
    cnt2.textContent = all.length ? all.length.toLocaleString('en') + ' game' + (all.length === 1 ? '' : 's') + ' match “' + ui.gq + '”, best first.' : 'No game matches “' + ui.gq + '”. ' + (near.length ? 'It may not be on any project’s list yet. These are the closest.' : 'It may not be on any project’s list yet. Try a shorter word.');
    more2.hidden = all.length <= list.length;
    out2.replaceChildren.apply(out2, list.map(gameCard));
  }

  /* ---------- jailbreak watch ---------- */

  var JB = {
    full: ['Full', 'Game backups can run', 'full'],
    partial: ['Partial', 'Some access, no backups', 'partial'],
    none: ['Nothing public', 'No public hack', 'none'],
    claimed: ['Claimed', 'Announced, not proven or released', 'claimed']
  };

  function renderJailbreak() {
    var host = $('jb-body'), f = state.firmware;
    if (f === undefined) return;
    if (f === null) { host.replaceChildren(msg('The jailbreak data could not be loaded right now. The rest of the page still works.', true)); return; }
    var box = document.createDocumentFragment();
    var top = h('div', 'jb-top');
    top.appendChild(h('p', 'jb-explain', f.explainer || ''));
    var lf = f.latest_firmware;
    if (lf && lf.version) {
      var card = h('div', 'jb-latest');
      card.appendChild(h('span', 'label', 'Newest PS5 software'));
      card.appendChild(h('strong', 'jb-ver mono', lf.version));
      var meta = h('span', 'small');
      if (lf.date) meta.appendChild(document.createTextNode('Released ' + absDate(lf.date)));
      var sl = link('source', lf.source);
      if (sl) { if (meta.firstChild) meta.appendChild(document.createTextNode(' · ')); meta.appendChild(sl); }
      card.appendChild(meta);
      top.appendChild(card);
    }
    box.appendChild(top);
    if (f.summary) box.appendChild(h('p', 'jb-summary', f.summary));
    var ol = h('ol', 'timeline');
    ol.setAttribute('aria-label', 'PS5 software versions, newest first');
    f.entries.forEach(function (e) {
      var st = JB[e.status] || JB.none;
      var li = h('li', 'tl-item');
      li.setAttribute('data-st', st[2]);
      var c = h('div', 'tl-card');
      var row = h('div', 'tl-head');
      row.appendChild(h('h3', 'tl-fw mono', e.firmware));
      var b = h('span', 'badge', st[0]);
      b.title = st[1];
      row.appendChild(b);
      if (e.confirmed === false) row.appendChild(h('span', 'badge unc', 'Unconfirmed'));
      c.appendChild(row);
      c.appendChild(h('p', 'tl-state', st[1]));
      if (e.plain) c.appendChild(h('p', 'tl-plain', e.plain));
      var m = h('p', 'tl-meta');
      var bits = [];
      if (e.exploit) bits.push('Exploit: ' + e.exploit);
      if (e.date) bits.push(absDate(e.date));
      m.appendChild(document.createTextNode(bits.join(' · ')));
      var s2 = link('source', e.source);
      if (s2) { if (bits.length) m.appendChild(document.createTextNode(' · ')); m.appendChild(s2); }
      if (m.firstChild) c.appendChild(m);
      li.appendChild(c);
      ol.appendChild(li);
    });
    box.appendChild(ol);
    host.replaceChildren(box);
  }

  /* ---------- news ---------- */

  var TAGS = { milestone: 'Milestone', release: 'New release', jailbreak: 'Jailbreak', warning: 'Warning', industry: 'Industry' };

  function renderNews() {
    var host = $('news-body'), n = state.news;
    if (n === undefined) return;
    if (n === null) { host.replaceChildren(msg('The news could not be loaded right now. The rest of the page still works.', true)); return; }
    var items = n.items.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var shown = ui.newsAll ? items : items.slice(0, 6);
    var grid = h('ul', 'ncards');
    shown.forEach(function (it) {
      var li = h('li', 'ncard');
      var top = h('div', 'n-top');
      top.appendChild(h('span', 'tag', TAGS[it.tag] || 'News'));
      top.lastChild.setAttribute('data-tag', it.tag || '');
      var p = it.project ? project(it.project) : null;
      if (p) top.appendChild(add(h('span', 'pchip2'), avatar(p, 'xs'), h('span', null, p.name)));
      if (it.date) top.appendChild(h('span', 'n-date', absDate(it.date)));
      li.appendChild(top);
      li.appendChild(h('h3', null, it.title));
      if (it.summary) li.appendChild(h('p', 'n-sum', it.summary));
      var a = link('Read at ' + (it.source_name || 'the source'), it.source_url, 'n-read');
      if (a) li.appendChild(a);
      grid.appendChild(li);
    });
    var box = document.createDocumentFragment();
    box.appendChild(grid);
    if (items.length > 6) {
      var b = h('button', 'moreb', ui.newsAll ? 'Show fewer' : 'Show all ' + items.length + ' news items');
      b.type = 'button';
      b.addEventListener('click', function () { ui.newsAll = !ui.newsAll; renderNews(); });
      box.appendChild(b);
    }
    host.replaceChildren(box);
  }

  /* ---------- stay safe: official links straight from the data ---------- */

  function renderSafe() {
    var host = $('safe-links'), p = state.projects;
    if (p === undefined) return;
    if (p === null) { host.replaceChildren(msg('The official links could not be loaded right now. Please do not search for them; try this page again later.', true)); return; }
    host.replaceChildren.apply(host, p.projects.map(function (x) {
      var d = h('div', 'off');
      var head = h('div', 'off-head');
      add(head, avatar(x, 'sm'), h('h4', null, x.name));
      d.appendChild(head);
      var ul = h('ul', 'btns');
      (x.official_links || []).forEach(function (l) {
        var a = l && link(l.label || 'Link', l.url);
        if (a) ul.appendChild(add(h('li'), a));
      });
      if (ul.children.length) d.appendChild(ul); else d.appendChild(h('p', 'muted', 'No official links confirmed.'));
      if (x.watch_out) d.appendChild(h('p', 'off-warn', x.watch_out));
      return d;
    }));
  }

  /* ---------- footer ---------- */

  function renderFooter() {
    var s = state.site;
    if (!s) return;
    var c = s.creator || {};
    var credit = $('foot-credit');
    credit.replaceChildren();
    var parts = [];
    var me = link(c.name || 'the author', c.github);
    parts.push(me ? add(h('span'), document.createTextNode((c.role || 'Built by') + ' '), me) : null);
    parts.push(link(c.studio_name || 'Studio', c.studio_url));
    parts.push(link('Open source on GitHub', s.repo_url));
    parts.filter(Boolean).forEach(function (n, i) {
      if (i) credit.appendChild(h('span', 'dot', '·'));
      credit.appendChild(n);
    });
    $('foot-license').textContent = 'Code: ' + (s.license_code || 'MIT') + ' · Data: ' + (s.license_data || 'CC BY 4.0');
    var data = $('foot-data');
    data.replaceChildren('Raw data: ');
    FILES.forEach(function (f, i) {
      var a = h('a', null, f + '.json');
      a.href = 'data/' + f + '.json';
      if (i) data.appendChild(h('span', 'dot', '·'));
      data.appendChild(a);
    });
  }

  /* ---------- "Can I play it on PC?" (search box in the hero and its answer card) ---------- */

  var ask = { items: [], opts: [], active: -1, title: null, mode: null, query: '', key: '', pendingHash: false, copyTimer: null };

  function norm(s) {
    return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[™®©'’`]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function slugOf(t) { var s = norm(t).replace(/ /g, '-'); return s || encodeURIComponent(t); }

  // Roman numerals match digits ("GTA V" = "GTA 5", "Hades II" = "Hades 2") and "and" is ignored ("Ratchet and Clank").
  // I, V and X count as numerals only after the first word. Both the typed text and every title and alias go through this.
  var ROMAN = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9', xi: '11', xii: '12', xiii: '13', xiv: '14', xv: '15' };
  var ROMAN_LATE = { i: '1', v: '5', x: '10' };
  function fold(n) {
    var out = [];
    n.split(' ').forEach(function (w) {
      if (!w || w === 'and') return;
      if (ROMAN[w]) w = ROMAN[w];
      else if (out.length && ROMAN_LATE[w]) w = ROMAN_LATE[w];
      out.push(w);
    });
    return out.join(' ');
  }
  // The lowest number in a speed note like "45-60", "~30" or "4-7"; null when it has none.
  function fpsLow(v) {
    var m = typeof v === 'string' && v.match(/\d+(?:\.\d+)?/g);
    return m ? Math.min.apply(null, m.map(Number)) : null;
  }

  // exact > starts with > every word starts a word > contains, over the title and its aliases
  function askSearch(q) {
    var nq = fold(norm(q)), x = ix();
    if (!nq || !x) return [];
    var toks = nq.split(' '), hits = [];
    x.titles.forEach(function (t) {
      var s = 9;
      t.names.forEach(function (nm) {
        var k;
        if (nm.n === nq) k = 0;
        else if (nm.n.indexOf(nq) === 0) k = 1;
        else if (toks.every(function (w1) { return nm.w.some(function (w) { return w.indexOf(w1) === 0; }); })) k = 2;
        else if (toks.every(function (w1) { return nm.n.indexOf(w1) > -1; })) k = 3;
        else return;
        if (k < s) s = k;
      });
      if (s === 9) return;
      hits.push({ t: t, s: s });
    });
    hits.sort(function (a, b) {
      return (a.s - b.s) || (b.t.best - a.t.best) || ((hasArt(b.t.title) ? 1 : 0) - (hasArt(a.t.title) ? 1 : 0)) || (a.t.n.length - b.t.n.length) || a.t.title.localeCompare(b.t.title);
    });
    return hits.map(function (h2) { return h2.t; });
  }

  // When nothing matches: titles that share a word with what was typed (3+ letters, or a number), most shared words first.
  function askClosest(q) {
    var x = ix(), toks = fold(norm(q)).split(' ').filter(function (w) { return w.length >= 3 && !/^\d+$/.test(w); });
    if (!x || !toks.length) return [];
    var hits = [];
    x.titles.forEach(function (t) {
      var c = toks.filter(function (k) { return t.names.some(function (nm) { return nm.w.some(function (w) { return w.indexOf(k) === 0; }); }); }).length;
      if (c) hits.push({ t: t, c: c });
    });
    hits.sort(function (a, b) { return (b.c - a.c) || (b.t.best - a.t.best) || (a.t.n.length - b.t.n.length) || a.t.title.localeCompare(b.t.title); });
    if (hits.length && hits[0].c >= 2) hits = hits.filter(function (h2) { return h2.c >= 2; }); // several words shared: drop the one-word accidents
    return hits.slice(0, 5).map(function (h2) { return h2.t; });
  }

  function joinNames(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

  function closeList() {
    var i = $('ask-q');
    $('ask-list').hidden = true;
    i.setAttribute('aria-expanded', 'false');
    i.removeAttribute('aria-activedescendant');
    ask.active = -1;
  }

  function setActive(n) {
    ask.active = n;
    ask.opts.forEach(function (o, j) { o.setAttribute('aria-selected', String(j === n)); o.classList.toggle('act', j === n); });
    var i = $('ask-q');
    if (n >= 0) { i.setAttribute('aria-activedescendant', ask.opts[n].id); if (ask.opts[n].scrollIntoView) ask.opts[n].scrollIntoView({ block: 'nearest' }); }
    else i.removeAttribute('aria-activedescendant');
  }

  function showSuggestions() {
    var i = $('ask-q'), list = $('ask-list'), st = $('ask-status');
    var q = i.value;
    if (!norm(q) || !ix()) { closeList(); st.textContent = ''; return; }
    var hits = askSearch(q).slice(0, 6);
    ask.items = hits;
    ask.opts = hits.map(function (t, n) {
      var li = h('li', 'opt');
      li.id = 'ask-opt-' + n;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      var sp = h('span', 'sp', gameStep(clampLevel(t.best)));
      sp.setAttribute('data-l', String(clampLevel(t.best)));
      add(li, cover(t.title, 'xs'), h('span', 'opt-title', t.title), sp);
      li.addEventListener('mousedown', function (e) { e.preventDefault(); });
      li.addEventListener('click', function () { pickTitle(t.title); });
      return li;
    });
    list.replaceChildren.apply(list, ask.opts);
    list.hidden = !hits.length;
    i.setAttribute('aria-expanded', String(!!hits.length));
    ask.active = -1;
    i.removeAttribute('aria-activedescendant');
    st.textContent = hits.length ? hits.length + (hits.length === 1 ? ' suggestion' : ' suggestions') + '. Use the up and down arrow keys, then Enter.' : 'No suggestions. Press Enter to see what we know.';
  }

  function askKey() {
    return [ask.mode, ask.title, ask.query, state.games && 1, state.projects && 1, state.firmware && 1, state.github && 1].join('|');
  }

  function openCard(scroll) {
    var card = $('ask-card');
    card.hidden = false;
    $('hero-body').classList.add('asking');
    if (scroll && card.scrollIntoView) {
      var r = card.getBoundingClientRect();
      if (r.top < 60 || r.bottom > innerHeight) card.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    }
  }

  function setHash(v) {
    if (!history.replaceState) return;
    history.replaceState(null, '', location.pathname + location.search + (v ? '#game=' + v : ''));
  }

  function pickTitle(title, quiet) {
    var i = $('ask-q');
    i.value = title;
    closeList();
    $('ask-status').textContent = '';
    ask.mode = 'found'; ask.title = title; ask.query = '';
    if (!quiet) setHash(slugOf(title));
    buildCard();
    openCard(!quiet);
  }

  function pickNone(query, quiet) {
    closeList();
    ask.mode = 'none'; ask.title = null; ask.query = query;
    if (!quiet) setHash('');
    buildCard();
    openCard(!quiet);
  }

  function closeCard(focus) {
    $('ask-card').hidden = true;
    $('hero-body').classList.remove('asking');
    ask.mode = null; ask.title = null; ask.key = '';
    if (/^#game=/.test(location.hash)) setHash('');
    if (focus) $('ask-q').focus();
  }

  function verdictFor(lv, rows) {
    var names = function (min) { return joinNames(rows.filter(function (r) { return min(clampLevel(r.level)); }).map(function (r) { return projectName(r.project); })); };
    if (lv >= 5) return 'Yes. It runs smoothly on ' + names(function (l) { return l === 5; }) + '.';
    if (lv === 4) return 'Yes, with some issues. Playable on ' + names(function (l) { return l === 4; }) + '.';
    if (lv === 3) return 'Not really yet. It reaches gameplay on ' + names(function (l) { return l === 3; }) + ', but runs slowly or breaks.';
    if (lv === 2) return 'Not yet. It only reaches the title screen or menus.';
    return 'Not yet. It doesn’t start.';
  }

  function officialGithub(p) {
    var l = (p && p.official_links || []).filter(function (x) { return x && /github/i.test(x.label || '') && safeUrl(x.url); })[0];
    return l ? l.url : null;
  }

  function safetyList(topProject, open, onlySafety) {
    var f = state.firmware, full = null;
    if (f) for (var i = 0; i < f.entries.length; i++) if (f.entries[i].status === 'full') { full = f.entries[i]; break; }
    var d = h('details', 'before');
    d.open = open;
    d.appendChild(h('summary', null, 'Before you try anything'));
    var ul = h('ul');
    if (!onlySafety) {
      var li1 = h('li');
      var x = full && String(full.firmware).replace(/^\s*up to\s+/i, '').trim();
      li1.appendChild(document.createTextNode('You need your own copy of the game, copied from your own PS5. Today that is only possible on consoles with system software ' + (x ? (/^[\d.]+$/.test(x) ? x + ' or older' : x) : 'that can be jailbroken') + '. '));
      var a1 = h('a', null, 'See the jailbreak watch'); a1.href = '#jailbreak';
      li1.appendChild(a1);
      ul.appendChild(li1);
      var li2 = h('li');
      var gh = officialGithub(topProject);
      if (topProject && gh) {
        li2.appendChild(document.createTextNode('Download ' + topProject.name + ' only from its official GitHub page: '));
        li2.appendChild(link('official GitHub page', gh));
      } else li2.appendChild(document.createTextNode('Use only the official links listed in Stay safe.'));
      ul.appendChild(li2);
    }
    var li3 = h('li');
    li3.appendChild(document.createTextNode('Avoid sites or videos offering a “PS5 emulator download” or game files, and never turn off your antivirus for one. Fake copies of AnyPS5 and KytyPS5 have spread password-stealing malware. '));
    var a3 = h('a', null, 'Read how to stay safe'); a3.href = '#safe';
    li3.appendChild(a3);
    ul.appendChild(li3);
    d.appendChild(ul);
    return d;
  }

  function steamBlock(title, strong) {
    var u = artId(title) && safeUrl(artEntry(title).source); // Steam entries only: an IGDB source is not a store page
    if (!u) return null;
    var b = h('div', 'steam' + (strong ? ' strong' : ''));
    b.appendChild(h('p', null, 'A PC version of this game is sold on Steam. That is the easiest and safest way to play it on PC.'));
    b.appendChild(link('See it on Steam', u, 'steam-link'));
    return b;
  }

  function whereRows(rows) {
    var rk = {};
    ranked().forEach(function (p, n) { rk[p.id] = n; });
    var ul = h('ul', 'aw-rows');
    rows.slice().sort(function (a, b) { return (b.level - a.level) || ((rk[a.project] || 0) - (rk[b.project] || 0)); }).forEach(function (r) {
      var p = project(r.project);
      var li = h('li', 'aw-row');
      var top = h('div', 'aw-top');
      if (p) top.appendChild(avatar(p, 'xs'));
      top.appendChild(maybeLink(h('strong', 'aw-name'), p ? p.name : r.project, p ? projectHref(p.id) : null));
      var sp = h('span', 'sp', gameStep(clampLevel(r.level)));
      sp.setAttribute('data-l', String(clampLevel(r.level)));
      top.appendChild(sp);
      if (r.fps) top.appendChild(h('span', 'fps mono', r.fps + ' fps'));
      var links = h('span', 'aw-links');
      var s1 = link('source', r.source), g1 = link('Official GitHub', officialGithub(p));
      if (s1) links.appendChild(s1);
      if (g1) links.appendChild(g1);
      top.appendChild(links);
      li.appendChild(top);
      var meta = [];
      if (r.date) meta.push(absDate(r.date));
      if (r.notes || meta.length) {
        var n = h('p', 'aw-note');
        n.appendChild(document.createTextNode(r.notes || ''));
        if (r.notes) n.title = r.notes;
        if (meta.length) n.appendChild(h('span', 'aw-date', (r.notes ? ' · ' : '') + meta.join('')));
        li.appendChild(n);
      }
      ul.appendChild(li);
    });
    return ul;
  }

  function buildCard() {
    var x = ix();
    if (!x || !ask.mode) return;
    ask.key = askKey();
    var body = $('ask-body'), verdict = $('ask-verdict'), foot = $('ask-foot');
    var card = $('ask-card');
    var gu = state.games && state.games.updated;
    foot.textContent = 'Based on each project’s own public compatibility list' + (gu ? ' · updated ' + absDate(gu) : '');
    body.replaceChildren();
    var copy = $('ask-copy'); copy.hidden = true; $('ask-url').hidden = true;
    var top = state.projects ? ranked()[0] : null;

    if (ask.mode === 'found') {
      var t = x.byT.get(ask.title);
      if (!t) { pickNone(ask.title, true); return; }
      var rows = t.rows.slice();
      var lv = clampLevel(t.best);
      card.setAttribute('data-vl', String(lv));
      var at = $('ask-title');
      at.replaceChildren();
      maybeLink(at, t.title, t.page ? '/games/' + t.slug + '/' : null);
      $('ask-cover').replaceChildren(cover(t.title, 'md'));
      verdict.replaceChildren(h('p', 'v-main', verdictFor(lv, rows)));
      var sb = steamBlock(t.title, lv <= 3);
      if (sb && lv <= 3) body.appendChild(sb);
      body.appendChild(h('h3', 'ac-h', 'Where it runs'));
      body.appendChild(whereRows(rows));
      if (sb && lv > 3) body.appendChild(sb);
      var bp = null;
      if (state.projects) { var best = rows.slice().sort(function (a, b) { return b.level - a.level; })[0]; bp = project(best.project) || top; }
      var small = window.matchMedia && matchMedia('(max-width: 47.99rem)').matches; // keep the phone answer short
      body.appendChild(safetyList(bp, lv >= 3 && !small, false));
      copy.hidden = false;
    } else {
      card.setAttribute('data-vl', '0');
      $('ask-title').textContent = ask.query ? '“' + ask.query + '”' : 'No game found';
      $('ask-cover').replaceChildren();
      verdict.replaceChildren(h('p', 'v-main', ask.query ? 'No project has reported testing “' + ask.query + '” yet.' : 'No game on our lists matches that link.'));
      var p2 = h('p', 'ac-none');
      p2.appendChild(document.createTextNode('Check the spelling, or '));
      var gl = h('a', null, 'see the games list'); gl.href = '#games';
      p2.appendChild(gl);
      p2.appendChild(document.createTextNode('. No news is not good news: it only means nobody has listed it.'));
      body.appendChild(p2);
      var near = ask.query ? askClosest(ask.query) : [];
      if (near.length) {
        var dm = h('p', 'ac-none');
        dm.appendChild(document.createTextNode('Closest matches: '));
        near.forEach(function (c, k) {
          var b = h('button', 'linkb', c.title); b.type = 'button';
          b.addEventListener('click', function () { pickTitle(c.title); });
          if (k) dm.appendChild(document.createTextNode(' · '));
          dm.appendChild(b);
        });
        body.appendChild(dm);
      }
      body.appendChild(safetyList(null, true, true));
    }
  }

  // The game's own page when it has one (its own title and preview in chat apps), else the #game= answer link.
  function shareUrl() {
    var page = gameHref(ask.title);
    return page ? location.origin + page : location.origin + location.pathname + location.search + '#game=' + slugOf(ask.title);
  }

  function copyLink() {
    var lab = $('ask-copy-t'), url = shareUrl(), box = $('ask-url'), st = $('ask-status');
    var say = function (t) { lab.textContent = t; st.textContent = t; clearTimeout(ask.copyTimer); ask.copyTimer = setTimeout(function () { lab.textContent = 'Share'; }, 2500); };
    var fallback = function () { box.value = url; box.hidden = false; box.focus(); box.select(); say('Link selected. Press Ctrl+C to copy.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { box.hidden = true; say('Link copied'); }, fallback);
    else fallback();
  }

  // Phones and tablets open the system share sheet; on a computer the button copies the link.
  function shareLink() {
    var coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (!navigator.share || !coarse || !ask.title) { copyLink(); return; }
    var data = { title: 'Can I play ' + ask.title + ' on PC?', text: 'Can you play ' + ask.title + ' on PC yet? See how far PS5 emulators have got.', url: shareUrl() };
    var fail = function (e) { if (!(e && e.name === 'AbortError')) copyLink(); };
    try { navigator.share(data).catch(fail); } catch (e) { fail(e); }
  }

  function resolveHash() {
    var m = /^#game=(.+)$/.exec(location.hash);
    if (!m) return;
    var raw;
    try { raw = decodeURIComponent(m[1]); } catch (e) { raw = m[1]; }
    if (!ix()) { ask.pendingHash = state.games === undefined; return; }
    var x = ix(), title = null, s = slugOf(raw);
    x.titles.some(function (t) { if (slugOf(t.title) === s) { title = t.title; return true; } });
    // Text from a shared link is shown back to the reader: keep it short and never echo anything that looks like a web address.
    var q = raw.replace(/-/g, ' ').trim().slice(0, 60);
    if (/https?:|www\.|\.(com|net|org|io|gg|xyz|site|ru|cn|top|app|link|me)\b|@/i.test(q)) q = '';
    if (!title) { var hit = askSearch(q)[0]; if (hit && (hit.n === norm(q) || hit.n.indexOf(norm(q)) === 0)) title = hit.title; }
    $('ask-q').value = title || q;
    if (title) pickTitle(title, true); else pickNone(q, true);
    var top = $('top');
    if (top && top.scrollIntoView) top.scrollIntoView({ block: 'start' });
    ask.pendingHash = false;
  }

  function renderAsk() {
    var i = $('ask-q');
    if (state.games && i.disabled) { i.disabled = false; }
    if (state.games === null) { i.disabled = true; i.placeholder = 'Game search is unavailable right now'; }
    if (ask.pendingHash && state.games !== undefined && state.projects !== undefined) resolveHash();
    else if (ask.mode && ask.key !== askKey()) buildCard();
  }

  function setupAsk() {
    var i = $('ask-q');
    i.addEventListener('input', showSuggestions);
    i.addEventListener('focus', function () { if (norm(i.value) && !ask.mode) showSuggestions(); });
    i.addEventListener('blur', function () { setTimeout(closeList, 120); });
    i.addEventListener('keydown', function (e) {
      var list = $('ask-list'), open = !list.hidden, n = ask.opts.length;
      if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) showSuggestions(); else setActive(ask.active + 1 >= n ? 0 : ask.active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (open) setActive(ask.active <= 0 ? n - 1 : ask.active - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (!norm(i.value)) return;
        if (open && n) pickTitle(ask.items[ask.active >= 0 ? ask.active : 0].title);
        else { var hit = askSearch(i.value)[0]; if (hit) pickTitle(hit.title); else pickNone(i.value.trim()); }
      } else if (e.key === 'Escape') {
        if (open) { e.preventDefault(); closeList(); }
        else if (ask.mode) { e.preventDefault(); closeCard(false); }
      }
    });
    $('ask-close').addEventListener('click', function () { closeCard(true); });
    $('ask-card').addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.preventDefault(); closeCard(true); } });
    $('ask-copy').addEventListener('click', shareLink);
    window.addEventListener('hashchange', function () { if (/^#game=/.test(location.hash)) { ask.pendingHash = true; renderAsk(); } });
    if (/^#game=/.test(location.hash)) ask.pendingHash = true;
  }

  /* ---------- main ---------- */

  function renderAll() {
    safe(null, renderUpdated);
    safe(null, renderHero);
    safe(null, renderNow);
    safe(null, renderAsk);
    safe($('track'), renderTrack);
    safe($('race-body'), renderRace);
    safe($('ladder-body'), renderLadder);
    safe($('games-body'), renderGames);
    safe($('jb-body'), renderJailbreak);
    safe($('news-body'), renderNews);
    safe($('safe-links'), renderSafe);
  }

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(function () { queued = false; renderAll(); }, 30);
  }

  // The top bar turns into a compact dark bar once the white hero is scrolled away.
  function setupNav() {
    if (!io) return;
    var bar = $('site-top');
    new IntersectionObserver(function (e) { bar.classList.toggle('compact', !e[0].isIntersecting); }, { rootMargin: '-72px 0px 0px 0px' }).observe($('top'));
  }

  function start() {
    renderFooter();
    setupNav();
    setupAsk();
    FILES.forEach(function (name) {
      loadData(name).then(function (d) { state[name] = d; }, function (e) {
        if (window.console) console.warn('Could not load ' + name, e);
        state[name] = null;
      }).then(schedule);
    });
    setInterval(refreshTimes, 60000);
  }

  fetchJSON('data/site.json').then(function (s) { state.site = s; }, function () { state.site = null; }).then(start);
})();
