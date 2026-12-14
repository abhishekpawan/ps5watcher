#!/usr/bin/env node
// PS5 Watcher: rebuilds the `games` rows of site/data/games.json from the three projects' official public
// compatibility lists. No dependencies. Node 20+.
//   node tools/import-lists.mjs [--dry-run] [--only sharpemu,kytyps5,anyps5] [--date YYYY-MM-DD]
//                               [--cache DIR] [--fresh] [--verbose]
//   --dry-run  fetch and compare, print the diff, write nothing
//   --only     rebuild only these projects (the others are copied untouched)
//   --date     "today" for `updated`, the source_note date and the future-date check (default: local date)
//   --cache    keep every downloaded page in DIR and reuse it on the next run (for repeated dry runs while testing)
//   --fresh    do not keep hand-written fields of existing rows (titles, SharpEmu notes/fps/level 5): shows how much
//              of the file the script can regenerate on its own (testing only; never write with it)
//   --verbose  list every added / changed / removed row, not only the counts
// Contract: DATA-CONTRACT.md (`games.json`, the ladder). Content rules: CLAUDE.md. It only reads the public lists,
// never links or downloads anything else, and changes only `games`, `updated` and the date in `source_note`.
//
// WHAT EACH LIST GIVES US
//  SharpEmu  https://sharpemu.app/compatibility/ : server-rendered cards; the "all" panel of the tested tab has one card
//            per game (the Windows report if there is one, else Linux, else macOS). status -> level: nothing 0,
//            boots 2, menus 2, ingame 3, playable 4. Row source = the card's own link (/game/<TITLEID>/?os=<os>).
//  KytyPS5   github.com/KytyPS5/kytyps5.github.io, src/content/compat/*.md (one report per game and OS). Reports are
//            grouped into one game by the site's own src/data/aliases.json (report file or title id -> main title id; a game's
//            Windows and Linux files meet there), with the store catalogue src/data/games.json (allTitleIds) as the
//            fallback; the title is the catalogue's name. status -> level: doesnt-boot 0,
//            logo 2, main-menu 2, in-game 3 (it has no playable label, so 3 is its best). One row per game: level =
//            best OS, date = newest report, notes = "<OS>: <status>." per OS, best first, source = the best report's file
//            (Windows first on a tie).
//  AnyPS5    https://anyps5.gg/compatibility/ : one card per game with the stage it reached counting open pull
//            requests (data-reach, 0 to 7) and the systems it was tested on. reach -> level: Converts/Loads/Starts/
//            First draw 0, Presents 2, Menus 2, Ingame 3, Playable 4. Date = the card's "last tested" date, null if
//            none. Row source = the game's own page.
//            HOMEBREW RULE (not games, so no rows): AnyPS5's own game page (<slug>.md) says "Kind: Homebrew" for
//            apps, emulators, media players, launchers, tools and the like (about 150 of the ~490 staged entries,
//            nearly all with made-up PPSA9xxxx ids; plus the NOT_GAMES list below). Entries with that line are dropped. Rows we already publish
//            are never dropped by this rule (two entries, Middle Ages Ping Pong and VITA5 PPSA17035, were published
//            while carrying the tag: we do not silently remove a published row; only upstream removing the entry does).
//
// KEPT BY HAND (the script preserves them while the upstream report is unchanged)
//  - a row's title: titles were cleaned by hand (casing, trademark signs) and art keys / game pages depend on them.
//    Matching is by project + source (Kyty: any report file of the game).
//  - SharpEmu notes and fps (they summarise each tester's free text) and a level 5 (a "playable" row marked 60 fps).
//    A SharpEmu row counts as unchanged when its date and level are the same as upstream's.
//  New or changed SharpEmu rows get a first-draft note from the tester's own words, listed as NEEDS A NOTE: rewrite
//  those in plain English by hand in games.json; the next run keeps them.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gamesFile = join(root, 'site', 'data', 'games.json');

// ---------- options ----------
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : null; };
const DRY = flag('dry-run');
const FRESH = flag('fresh');
const VERBOSE = flag('verbose');
const CACHE = opt('cache');
const TODAY = opt('date') || new Date().toLocaleDateString('en-CA');
const ALL = ['sharpemu', 'kytyps5', 'anyps5'];
const ONLY = (opt('only') || ALL.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
for (const p of ONLY) if (!ALL.includes(p)) { console.error(`Unknown project: ${p}`); process.exit(1); }
if (!/^\d{4}-\d\d-\d\d$/.test(TODAY)) { console.error('--date must be YYYY-MM-DD'); process.exit(1); }
if (FRESH && !DRY) { console.error('--fresh is for dry runs only.'); process.exit(1); }

// ---------- requests: gentle, retried, optionally cached ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (CACHE) mkdirSync(CACHE, { recursive: true });
async function get(url, { delay = 0 } = {}) {
  const cf = CACHE ? join(CACHE, createHash('sha1').update(url).digest('hex')) : null;
  if (cf && existsSync(cf)) return readFileSync(cf, 'utf8');
  let err;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'ps5watcher-list-import (+https://github.com/abhishekpawan/ps5watcher)' } });
      if (res.status === 429 || res.status >= 500) { err = new Error(`HTTP ${res.status}`); await sleep(1500 * (attempt + 1)); continue; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (cf) writeFileSync(cf, text);
      if (delay) await sleep(delay);
      return text;
    } catch (e) { err = e; await sleep(1000 * (attempt + 1)); }
  }
  throw new Error(`${url}: ${err.message}`);
}
// run `fn` over `items` with a few requests at a time
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

// ---------- text helpers ----------
const decode = (s) => String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const stripTags = (s) => decode(s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
// Title cleanup for NEW rows only (existing rows keep their hand-cleaned titles): no trademark signs, straight
// apostrophes, one space, no trailing "(PS5)" tag.
function cleanTitle(s) {
  return decode(s)
    .replace(/[™®©℠]/g, '').replace(/[‘’]/g, "'")
    .replace(/[\s　]+/g, ' ').replace(/ +:/g, ':')
    .replace(/\s*\((?:PS5|PlayStation ?5)\)\s*$/i, '').trim();
}
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const warnings = [];
// A report cannot be dated after today: upstream typos (SharpEmu shows "Dec 9, 2028") are read as this year's date.
function sane(iso, label) {
  if (!iso || iso <= TODAY) return iso;
  const fixed = TODAY.slice(0, 4) + iso.slice(4);
  if (fixed <= TODAY) { warnings.push(`${label}: upstream date ${iso} is in the future; used ${fixed}`); return fixed; }
  warnings.push(`${label}: upstream date ${iso} is in the future; set to null`);
  return null;
}

// ---------- SharpEmu ----------
const SHARP = 'https://sharpemu.app';
const SHARP_LEVEL = { nothing: 0, boots: 2, menus: 2, ingame: 3, playable: 4 };
async function fetchSharpEmu(existing) {
  const html = await get(`${SHARP}/compatibility/`);
  const tested = html.slice(html.indexOf('id="panel-tested"'), html.indexOf('id="panel-all"'));
  const panel = tested.split('data-os-group="compat" data-os-panel="all"')[1];
  if (!panel) throw new Error('SharpEmu: the "all" panel was not found; the page layout changed');
  const cards = panel.split('<div class="grid" data-card ').slice(1);
  if (cards.length < 50) throw new Error(`SharpEmu: only ${cards.length} cards found; the page layout changed`);
  const parsed = [];
  for (const c of cards) {
    const a = c.split('</a></div>')[0];
    const href = /href="([^"]*)"/.exec(a)?.[1];
    const title = /<p class="line-clamp-2[^>]*>(.*?)<\/p>/.exec(a)?.[1];
    const status = /data-status="([^"]*)"/.exec(c)?.[1];
    const date = /<span>([A-Z][a-z]{2}) (\d+), (\d{4})<\/span>/.exec(a);
    if (!href || !title || !(status in SHARP_LEVEL)) throw new Error(`SharpEmu: unreadable card (${href} ${title} ${status})`);
    const os = /[?&]os=(\w+)/.exec(href)?.[1] || 'windows';
    const iso = date ? `${date[3]}-${String(MONTHS[date[1]]).padStart(2, '0')}-${String(date[2]).padStart(2, '0')}` : null;
    parsed.push({ href, os, title: cleanTitle(title), status, level: SHARP_LEVEL[status], date: sane(iso, `SharpEmu ${decode(title)}`), source: SHARP + href });
  }
  const rows = [];
  for (const p of parsed) {
    const old = existing.get(p.source);
    const unchanged = old && old.date === p.date && (old.level === p.level || (p.level === 4 && old.level === 5));
    if (unchanged && !FRESH) { rows.push({ ...old }); continue; }
    // new or changed: first draft of the note from the tester's own words (game page), to be rewritten by hand
    let text = '';
    try {
      const page = await get(SHARP + p.href, { delay: 400 });
      const panel = page.split(`id="report-${p.os}"`)[1] || "";
      const m = /<div class="prose[^>]*>([\s\S]*?)(?:<blockquote>|<\/div>)/.exec(panel);
      text = m ? stripTags(m[1]) : '';
    } catch { /* leave empty: the default note below is used */ }
    const draft = sharpDraft(p, text);
    rows.push({ title: p.title, project: 'sharpemu', level: p.level, fps: null, notes: draft.note, date: p.date, source: p.source, _review: draft.review ? text || '(no tester text)' : null });
  }
  return rows;
}
function sharpDraft(p, text) {
  const mac = p.os === 'macos' ? 'macOS version. ' : p.os === 'linux' ? 'Linux version. ' : '';
  if (p.status === 'playable' && !text) return { note: `${mac}Listed as playable.`, review: false };
  if (!text) {
    const d = { nothing: 'Does not start.', boots: 'Starts, but does not get as far as the menus.', menus: 'Reaches the menus.', ingame: 'Reaches gameplay.', playable: 'Listed as playable.' }[p.status];
    return { note: mac + d, review: p.status !== 'nothing' };
  }
  let s = text.split(/(?<=[.!?])\s+/)[0].trim();
  if (s.length > 140) s = s.slice(0, 137).replace(/\s+\S*$/, '') + '...';
  if (!/[.!?]$/.test(s)) s += '.';
  return { note: mac + s, review: true };
}

// ---------- KytyPS5 ----------
const KYTY_REPO = 'KytyPS5/kytyps5.github.io';
const KYTY_RAW = `https://raw.githubusercontent.com/${KYTY_REPO}/main/`;
const KYTY_LEVEL = { 'doesnt-boot': 0, logo: 2, 'main-menu': 2, 'in-game': 3 };
const KYTY_TEXT = { 'doesnt-boot': "doesn't boot", logo: 'logo', 'main-menu': 'main menu', 'in-game': 'in game' };
const OS_LABEL = { windows: 'Windows', linux: 'Linux', macos: 'macOS' };
const OS_ORDER = ['windows', 'linux', 'macos'];
function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const out = {};
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const k = /^(\w+):\s*(.*)$/.exec(line);
    if (!k) continue;
    let v = k[2].trim();
    if (v.startsWith('"') && v.endsWith('"')) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } }
    out[k[1]] = v;
  }
  return out;
}
async function fetchKytyPS5(existing) {
  const tree = JSON.parse(await get(`https://api.github.com/repos/${KYTY_REPO}/git/trees/main?recursive=1`));
  if (tree.truncated) throw new Error('Kyty: the repo tree listing was truncated');
  const files = tree.tree.filter((x) => x.type === 'blob' && x.path.startsWith('src/content/compat/') && x.path.endsWith('.md')).map((x) => x.path);
  if (files.length < 100) throw new Error(`Kyty: only ${files.length} report files found`);
  const catalog = JSON.parse(await get(KYTY_RAW + 'src/data/games.json'));
  // the site's own grouping: report file name or title id -> the game's main title id (joins a game's separate Windows / Linux files)
  const aliases = JSON.parse(await get(KYTY_RAW + 'src/data/aliases.json'));
  const concept = new Map(); // any title id -> catalogue entry
  for (const g of catalog) for (const id of new Set([g.titleId, ...(g.allTitleIds || [])])) if (!concept.has(id)) concept.set(id, g);
  const reports = await pool(files, 4, async (path) => {
    const fm = frontMatter(await get(KYTY_RAW + path, { delay: 80 }));
    return { path, ...fm };
  });
  const groups = new Map();
  for (const r of reports) {
    if (!r.titleId || !(r.status in KYTY_LEVEL) || !OS_LABEL[r.os]) { warnings.push(`Kyty: skipped unreadable report ${r.path} (${r.titleId} ${r.status} ${r.os})`); continue; }
    const key = aliases[r.path.split('/').pop().replace(/\.md$/, '')] || aliases[r.titleId] || concept.get(r.titleId)?.titleId || r.titleId;
    const cat = concept.get(key) || concept.get(r.titleId);
    if (!groups.has(key)) groups.set(key, { cat, reports: [] });
    else if (!groups.get(key).cat && cat) groups.get(key).cat = cat;
    groups.get(key).reports.push(r);
  }
  const bySource = (path) => existing.get(`https://github.com/${KYTY_REPO}/blob/main/${path}`);
  const rows = [];
  for (const { cat, reports: rs } of groups.values()) {
    // one report per OS: the newest if there are several
    const perOs = new Map();
    for (const r of rs) {
      const cur = perOs.get(r.os);
      if (!cur || (r.testedDate || '') > (cur.testedDate || '') || ((r.testedDate || '') === (cur.testedDate || '') && r.path < cur.path)) perOs.set(r.os, r);
    }
    const list = OS_ORDER.filter((o) => perOs.has(o)).map((o) => perOs.get(o));
    list.sort((a, b) => KYTY_LEVEL[b.status] - KYTY_LEVEL[a.status]); // best first, stable: Windows, Linux, macOS
    const level = KYTY_LEVEL[list[0].status];
    const dates = list.map((r) => r.testedDate).filter(Boolean).sort();
    const date = dates.length ? sane(dates[dates.length - 1], `Kyty ${cat?.name || list[0].title}`) : null;
    const src = list[0].path; // the best report (Windows first on a tie)
    const old = rs.map((r) => bySource(r.path)).find(Boolean) || null; // existing row of this game, via any of its files
    const title = old && !FRESH ? old.title : cleanTitle(cat?.name || list[0].title);
    rows.push({
      title, project: 'kytyps5', level, fps: null,
      notes: list.map((r) => `${OS_LABEL[r.os]}: ${KYTY_TEXT[r.status]}.`).join(' '),
      date, source: `https://github.com/${KYTY_REPO}/blob/main/${src}`,
      _old: old ? old.source : null,
    });
  }
  return rows;
}

// ---------- AnyPS5 ----------
const ANY = 'https://anyps5.gg';
// Homebrew apps whose AnyPS5 page does not (or no longer) carry the "Kind: Homebrew" line but that we left out when
// the rows were first made (PS64 is a Nintendo 64 emulator app with a made-up id). Slugs; keep this list short.
const NOT_GAMES = new Set(['ps64']);
const ANY_LEVEL = [0, 0, 0, 0, 2, 2, 3, 4]; // reach 0..7: Converts Loads Starts First-draw Presents Menus Ingame Playable
const ANY_NOTE = [
  'The game converts, but does not run yet.',
  'The game loads, but does not run yet.',
  'The game code runs, but no picture is shown yet.',
  'The game code runs, but no picture is shown yet.',
  'Shows logos, loading screens or video, no further.',
  'Reaches a menu or title screen.',
  'Reaches gameplay.',
  'Playable from start to finish with minor issues.',
];
async function fetchAnyPS5(existing) {
  const html = await get(`${ANY}/compatibility/`);
  const cards = html.split('<a class="game" ').slice(1).map((p) => p.split('</a>')[0]);
  if (cards.length < 100) throw new Error(`AnyPS5: only ${cards.length} cards found; the page layout changed`);
  const parsed = cards.map((c) => {
    const slug = /href="\/compatibility\/([^"]*)"/.exec(c)?.[1];
    const title = /<h3[^>]*>(.*?)<\/h3>/.exec(c)?.[1];
    const reach = Number(/data-reach="(-?\d+)"/.exec(c)?.[1]);
    const label = /class="bar sm" role="img" aria-label="([^"]*)"/.exec(c)?.[1] || '';
    const sys = [...c.matchAll(/<span data-astro-cid-\w+>([^<]*)<\/span>/g)].map((m) => decode(m[1])).filter(Boolean);
    const sysBlock = /<span class="systems"[^>]*>([\s\S]*?)<\/span><span class="tested"/.exec(c)?.[1] || '';
    const systems = [...sysBlock.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((m) => decode(m[1])).filter((s) => s && s !== 'Not reported');
    const date = /<span class="tested"[^>]*><time datetime="(\d{4}-\d\d-\d\d)/.exec(c)?.[1] || null;
    if (!slug || !title || Number.isNaN(reach)) throw new Error(`AnyPS5: unreadable card ${slug}`);
    void sys;
    return { slug, title, reach, label, systems, date };
  });
  // staged = has a stage (counting open pull requests) or reports "Not converting"; not "Not tested yet"
  const staged = parsed.filter((p) => p.reach >= 0 || /Not converting/.test(p.label));
  const source = (slug) => `${ANY}/compatibility/${slug}`;
  // homebrew check, only for entries we do not already publish
  const todo = staged.filter((p) => !existing.has(source(p.slug)));
  const kinds = new Map();
  await pool(todo, 3, async (p) => {
    const md = await get(`${ANY}/compatibility/${p.slug}.md`, { delay: 200 });
    kinds.set(p.slug, /^- Kind: (.*)$/m.exec(md)?.[1] || null);
  });
  const rows = [];
  let homebrew = 0;
  for (const p of staged) {
    const old = existing.get(source(p.slug));
    if (!old && (kinds.get(p.slug) === 'Homebrew' || NOT_GAMES.has(p.slug))) { homebrew++; continue; }
    const level = p.reach >= 0 ? ANY_LEVEL[p.reach] : 0;
    const base = p.reach >= 0 ? ANY_NOTE[p.reach] : 'The converter fails on this game.';
    rows.push({
      title: old && !FRESH ? old.title : cleanTitle(p.title), project: 'anyps5', level, fps: null,
      notes: base + (p.systems.length ? ` Tested on ${p.systems.join(', ')}.` : ''),
      date: sane(p.date, `AnyPS5 ${p.title}`), source: source(p.slug),
    });
  }
  rows._homebrew = homebrew;
  return rows;
}

// ---------- main ----------
const data = JSON.parse(readFileSync(gamesFile, 'utf8'));
const FIELDS = ['title', 'level', 'fps', 'notes', 'date', 'source'];
const clean = (r) => ({ title: r.title, project: r.project, level: r.level, fps: r.fps ?? null, notes: r.notes, date: r.date ?? null, source: r.source });
const oldByProject = (p) => data.games.filter((g) => g.project === p);
const fetchers = { sharpemu: fetchSharpEmu, kytyps5: fetchKytyPS5, anyps5: fetchAnyPS5 };

// One row per game and project (check-data fails on a duplicate title). When two upstream entries end up with the same
// title (e.g. AnyPS5 lists "Ghost of Tsushima" and its Director's Cut), keep the row we already publish, else the one that got
// furthest, and say so.
function dedupe(rows, existing) {
  const keep = new Map();
  for (const r of rows) {
    const k = r.title;
    const cur = keep.get(k);
    if (!cur) { keep.set(k, r); continue; }
    const score = (x) => (existing.has(x.source) ? 100 : 0) + x.level;
    const [win, lose] = score(r) > score(cur) ? [r, cur] : [cur, r];
    keep.set(k, win);
    warnings.push(`${win.project}: two upstream entries are called "${k}"; kept ${win.source}, left out ${lose.source}`);
  }
  const kept = new Set(keep.values());
  const out = rows.filter((r) => kept.has(r));
  out._homebrew = rows._homebrew;
  return out;
}
const rebuilt = {};
const report = {};
for (const p of ONLY) {
  const olds = oldByProject(p);
  const existing = new Map(olds.map((g) => [g.source, g]));
  const rows = dedupe(await fetchers[p](existing), existing);
  rebuilt[p] = rows;
  // compare with the current rows (matched by source, for Kyty also by the game's other report files)
  const newBySource = new Map(rows.map((r) => [r.source, r]));
  const matchedOld = new Set();
  const added = [], levelChanged = [], otherChanged = [], needNote = [];
  for (const r of rows) {
    const o = existing.get(r.source) || (r._old ? existing.get(r._old) : null);
    if (!o) { added.push(r); if (r._review) needNote.push(r); continue; }
    matchedOld.add(o.source);
    const c = clean(r);
    const diffs = FIELDS.filter((f) => JSON.stringify(c[f] ?? null) !== JSON.stringify(o[f] ?? null));
    if (r._review) needNote.push(r);
    if (!diffs.length) continue;
    if (diffs.includes('level')) levelChanged.push({ o, r, diffs }); else otherChanged.push({ o, r, diffs });
  }
  const removed = olds.filter((o) => !matchedOld.has(o.source) && !newBySource.has(o.source));
  report[p] = { before: olds.length, after: rows.length, added, levelChanged, otherChanged, removed, needNote, homebrew: rows._homebrew };
}

// order exactly as the file has it: title, then SharpEmu, KytyPS5, AnyPS5
const PO = { sharpemu: 0, kytyps5: 1, anyps5: 2 };
const games = [...data.games.filter((g) => !ONLY.includes(g.project)), ...ONLY.flatMap((p) => rebuilt[p].map(clean))];
games.sort((a, b) => a.title.localeCompare(b.title) || PO[a.project] - PO[b.project]);

// ---------- summary ----------
const fmt = (r) => `${r.title} [${r.project}] L${r.level}${r.date ? ' ' + r.date : ''} "${r.notes}"`;
for (const p of ONLY) {
  const r = report[p];
  console.log(`\n${p}: ${r.before} rows -> ${r.after}   added ${r.added.length}, level changed ${r.levelChanged.length}, other fields changed ${r.otherChanged.length}, removed ${r.removed.length}${r.homebrew != null ? `, homebrew skipped ${r.homebrew}` : ''}`);
  if (VERBOSE || r.removed.length) for (const o of r.removed) console.log(`  REMOVED  ${fmt(o)}`);
  for (const x of r.levelChanged) console.log(`  LEVEL    ${x.r.title}: ${x.o.level} -> ${x.r.level}  (${x.diffs.join(', ')})`);
  if (VERBOSE) {
    for (const x of r.added) console.log(`  ADDED    ${fmt(x)}`);
    for (const x of r.otherChanged) console.log(`  CHANGED  ${x.r.title}: ${x.diffs.map((f) => `${f} ${JSON.stringify(x.o[f])} -> ${JSON.stringify(x.r[f])}`).join('; ')}`);
  }
  if (r.needNote.length) {
    console.log(`  NEEDS A NOTE (${r.needNote.length}): first draft taken from the tester's words; rewrite by hand in plain English`);
    for (const x of r.needNote) console.log(`    ${x.title} [L${x.level}] draft: "${x.notes}"`);
  }
}
if (warnings.length) { console.log('\nWARNINGS'); for (const w of warnings) console.log('  ' + w); }

if (DRY) { console.log('\nDry run: nothing written.'); process.exit(0); }
data.games = games;
data.updated = TODAY;
data.source_note = data.source_note.replace(/read on \d{4}-\d\d-\d\d/, `read on ${TODAY}`);
writeFileSync(gamesFile, JSON.stringify(data, null, 2) + '\n');
console.log(`\nWrote ${games.length} rows to site/data/games.json (updated ${TODAY}).`);
