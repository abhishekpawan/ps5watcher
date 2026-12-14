#!/usr/bin/env node
// PS5 Watcher: adds IGDB cover art entries to site/data/games.json (art object) for games not sold on Steam.
// No dependencies. Node 20+. Run from anywhere: node tools/igdb-covers.mjs [--dry-run] [--refresh]
//   --dry-run  print what would change, write nothing
//   --refresh  also re-fetch existing IGDB entries (by igdb_game_id) and update a changed igdb_image_id
// Needs IGDB_CLIENT_ID and IGDB_CLIENT_SECRET (a Twitch developer app) in the gitignored .env at the repo root,
// or as real environment variables. Neither value, nor the access token, is ever printed.
// Contract: DATA-CONTRACT.md, `games.json` -> `art` ("IGDB covers").
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gamesFile = join(root, 'site', 'data', 'games.json');
const DRY = process.argv.includes('--dry-run');
const REFRESH = process.argv.includes('--refresh');

// Same as site/assets/js/app.js and tools/build-pages.mjs.
const norm = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[™®©'’`]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ---------- secrets (never printed) ----------
function readEnv() {
  const out = {};
  const f = join(root, '.env');
  if (existsSync(f)) {
    for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m || m[1].startsWith('#')) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      out[m[1]] = v;
    }
  }
  return out;
}
const env = readEnv();
const CLIENT_ID = process.env.IGDB_CLIENT_ID || env.IGDB_CLIENT_ID;
const CLIENT_SECRET = process.env.IGDB_CLIENT_SECRET || env.IGDB_CLIENT_SECRET;
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error('Missing IGDB_CLIENT_ID / IGDB_CLIENT_SECRET (put them in the gitignored .env at the repo root).');
  process.exit(1);
}

// ---------- requests: one at a time, at most 4 a second, retry on 429 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastStart = 0;
async function throttle() {
  const wait = lastStart + 260 - Date.now();
  if (wait > 0) await sleep(wait);
  lastStart = Date.now();
}
async function request(label, url, init) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await throttle();
    let res;
    try { res = await fetch(url, init); } catch { throw new Error(`${label}: network error`); }
    if (res.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
    return res.json();
  }
  throw new Error(`${label}: still rate limited after 3 retries`);
}

let token = '';
async function getToken() {
  const u = `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(CLIENT_ID)}&client_secret=${encodeURIComponent(CLIENT_SECRET)}&grant_type=client_credentials`;
  const j = await request('token request', u, { method: 'POST' });
  if (!j || typeof j.access_token !== 'string') throw new Error('token request: no access token in the answer');
  token = j.access_token;
}
const igdb = (endpoint, body) => request(`IGDB ${endpoint}`, `https://api.igdb.com/v4/${endpoint}`, {
  method: 'POST',
  headers: { 'Client-ID': CLIENT_ID, Authorization: `Bearer ${token}`, Accept: 'application/json' },
  body,
});
const q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

// ---------- helpers ----------
// Trailing edition noise, removed for the search term only: " PS4 & PS5", " (PS4)", " - Console Edition".
function stripNoise(title) {
  let t = title;
  for (let i = 0; i < 4; i++) {
    const before = t;
    t = t
      .replace(/\s*[(\[][^)\]]*\b(?:PS4|PS5|PlayStation\s*[45]?|Console(?:\s+Edition)?)\b[^)\]]*[)\]]\s*$/i, '')
      .replace(/\s*[-:–—]\s*(?:Console|PS4|PS5|PlayStation\s*[45]?)(?:\s+Edition)?\s*$/i, '')
      .replace(/\s+(?:PS4\s*(?:&|and|\/|\+)\s*PS5|PS5\s*(?:&|and|\/|\+)\s*PS4|PS4|PS5)\s*(?:Edition|Version)?\s*$/i, '')
      .trim();
    if (t === before) break;
  }
  return t;
}
const hasLatin = (s) => /\p{Script=Latin}/u.test(s);
const hasCover = (r) => r && r.cover && typeof r.cover.image_id === 'string' && /^[a-z0-9]+$/.test(r.cover.image_id);
const slugOk = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(s);

// Returns { status: 'ok'|'none'|'ambiguous', entry? }
async function lookup(searchTerm, target, ps5) {
  const rows = await igdb('games', `search ${q(searchTerm)}; fields id,name,slug,cover.image_id,platforms,alternative_names.name; where platforms = (${ps5}); limit 10;`);
  const want = norm(target);
  if (!want) return { status: 'none' };
  const exact = (Array.isArray(rows) ? rows : []).filter((r) => hasCover(r) && slugOk(r.slug) && Number.isInteger(r.id)
    && (norm(r.name) === want || (Array.isArray(r.alternative_names) && r.alternative_names.some((a) => norm(a.name) === want))));
  let pick = null;
  if (exact.length === 1) pick = exact[0];
  else if (exact.length > 1) {
    const byName = exact.filter((r) => norm(r.name) === want);
    if (byName.length === 1) pick = byName[0];
    else return { status: 'ambiguous' };
  }
  if (!pick) return { status: 'none' };
  return { status: 'ok', entry: { igdb_image_id: pick.cover.image_id, igdb_game_id: pick.id, source: `https://www.igdb.com/games/${pick.slug}` } };
}

// ---------- main ----------
const raw = readFileSync(gamesFile, 'utf8');
const data = JSON.parse(raw);
if (JSON.stringify(data, null, 2) + '\n' !== raw) { console.error('games.json does not round-trip with JSON.stringify(data, null, 2); refusing to rewrite it.'); process.exit(1); }
data.art = data.art || {};
const titles = [...new Set(data.games.map((g) => g.title))];

await getToken();
const plat = await igdb('platforms', 'fields id,name,slug; where slug = "ps5"; limit 5;');
const ps5 = Array.isArray(plat) && plat.find((p) => p.slug === 'ps5');
if (!ps5 || !Number.isInteger(ps5.id)) { console.error('Could not find the PS5 platform in IGDB.'); process.exit(1); }
console.log(`PS5 platform found in IGDB (id ${ps5.id}).${DRY ? ' DRY RUN: nothing will be written.' : ''}`);

const before = Object.keys(data.art).length;
const matched = [], stripped = [], ambiguous = [], none = [], skipped = [], errors = [];
const isIgdb = (a) => a && typeof a === 'object' && 'igdb_image_id' in a;

for (const title of titles) {
  if (data.art[title]) continue; // Steam first, and existing IGDB entries are only touched by --refresh
  if (!hasLatin(title)) { skipped.push(title); continue; }
  try {
    let r = await lookup(title, title, ps5.id);
    let viaStrip = false;
    if (r.status === 'none') {
      const s = stripNoise(title);
      if (s && s !== title && hasLatin(s)) { r = await lookup(s, s, ps5.id); viaStrip = r.status === 'ok'; }
    }
    if (r.status === 'ok') { data.art[title] = r.entry; (viaStrip ? stripped : matched).push(title); }
    else if (r.status === 'ambiguous') ambiguous.push(title);
    else none.push(title);
  } catch (e) { errors.push(`${title}: ${e.message}`); }
}

const changed = [], gone = [];
if (REFRESH) {
  const entries = Object.entries(data.art).filter(([, a]) => isIgdb(a));
  for (let i = 0; i < entries.length; i += 50) {
    const chunk = entries.slice(i, i + 50);
    try {
      const rows = await igdb('games', `fields id,slug,cover.image_id; where id = (${chunk.map(([, a]) => a.igdb_game_id).join(',')}); limit 50;`);
      const byId = new Map((Array.isArray(rows) ? rows : []).map((r) => [r.id, r]));
      for (const [title, a] of chunk) {
        const r = byId.get(a.igdb_game_id);
        if (!hasCover(r)) { gone.push(title); continue; }
        if (r.cover.image_id !== a.igdb_image_id) { a.igdb_image_id = r.cover.image_id; changed.push(title); }
      }
    } catch (e) { errors.push(`refresh batch ${i / 50 + 1}: ${e.message}`); }
  }
}

// Keep art keys sorted the way the file has them (localeCompare of titles).
const sorted = {};
for (const k of Object.keys(data.art).sort((a, b) => a.localeCompare(b))) sorted[k] = data.art[k];
data.art = sorted;

const added = matched.length + stripped.length;
if (!DRY && (added || changed.length)) writeFileSync(gamesFile, JSON.stringify(data, null, 2) + '\n');

const list = (name, arr) => { console.log(`\n${name} (${arr.length})`); for (const t of arr) console.log('  ' + t); };
console.log(`\nDistinct titles: ${titles.length}. With art before: ${before}. With art after: ${Object.keys(data.art).length}${DRY ? ' (would be)' : ''}.`);
console.log(`Matched: ${matched.length}. Matched after stripping: ${stripped.length}. Ambiguous: ${ambiguous.length}. No match: ${none.length}. Skipped (no Latin letters): ${skipped.length}. Errors: ${errors.length}.`);
if (DRY) list('Would add', matched);
list('Matched after stripping (review)', stripped);
list('Ambiguous (skipped)', ambiguous);
list('No match', none);
if (skipped.length) list('Skipped, no Latin letters', skipped);
if (REFRESH) { list('Refresh: cover image changed', changed); list('Refresh: no cover any more (kept as is)', gone); }
if (errors.length) list('Errors', errors);
if (DRY) console.log('\nDry run: games.json not written.');
if (errors.length) process.exitCode = 1;
