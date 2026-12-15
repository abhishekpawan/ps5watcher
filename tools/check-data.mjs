#!/usr/bin/env node
// PS5 Watcher data checker. No dependencies. Run from the repo root: node tools/check-data.mjs
// Validates site/data/{projects,games,firmware,news}.json (and github.json if present)
// against DATA-CONTRACT.md. Exit 1 on errors, 0 on warnings only.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'site', 'data');
const errors = [];
const warnings = [];
const err = (f, p, m) => errors.push(`${f} ${p}: ${m}`);
const warn = (f, p, m) => warnings.push(`${f} ${p}: ${m}`);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const REPO = /^[\w.-]+\/[\w.-]+$/;
const KINDS = ['emulator', 'port-tool'];
const TAGS = ['milestone', 'release', 'jailbreak', 'warning', 'industry'];
const STATUSES = ['full', 'partial', 'none', 'claimed'];
const FORBIDDEN = [/pkg/i, /dump/i, /firmware[-_/ ]?download/i, /bios/i, /\bkeys?\b/i, /payload/i, /jailbreak[-_]?(tool|download)/i, /\.(zip|rar|7z|pup|iso|exe)(\?|$)/i];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const validDate = (v) => {
  if (typeof v !== 'string' || !DATE.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

function load(name) {
  const p = join(dataDir, name);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    err(name, '', 'invalid JSON: ' + e.message);
    return undefined;
  }
}

function checkKeys(f, path, obj, required, optional = []) {
  if (!isObj(obj)) {
    err(f, path, 'must be an object');
    return false;
  }
  for (const k of required) if (!(k in obj)) err(f, path, `missing field "${k}" (use null if unknown)`);
  for (const k of Object.keys(obj)) if (!required.includes(k) && !optional.includes(k)) warn(f, path, `unexpected field "${k}"`);
  return true;
}

function checkUrl(f, path, url, { nullable = false } = {}) {
  if (url === null && nullable) return;
  if (typeof url !== 'string' || !url.startsWith('https://')) {
    err(f, path, `URL must start with https:// (got ${JSON.stringify(url)})`);
    return;
  }
  let u;
  try {
    u = new URL(url);
  } catch {
    err(f, path, 'URL does not parse: ' + url);
    return;
  }
  const hay = decodeURIComponent(u.pathname + u.search);
  for (const re of FORBIDDEN) {
    if (re.test(hay)) {
      warn(f, path, `URL path contains a flagged word (${re}); a human should check: ${url}`);
      break;
    }
  }
}

function checkDate(f, path, v, { nullable = false } = {}) {
  if (v === null && nullable) return;
  if (!validDate(v)) err(f, path, `must be an ISO date YYYY-MM-DD (got ${JSON.stringify(v)})`);
}

function checkLevel(f, path, v) {
  if (!Number.isInteger(v) || v < 0 || v > 5) err(f, path, `level must be an integer 0-5 (got ${JSON.stringify(v)})`);
}

function checkNewestFirst(f, path, dates) {
  for (let i = 1; i < dates.length; i++) {
    if (validDate(dates[i - 1]) && validDate(dates[i]) && dates[i] > dates[i - 1]) {
      err(f, path, `not newest first: ${dates[i - 1]} is followed by newer ${dates[i]} (item ${i})`);
    }
  }
}

function checkNoDup(f, path, keys) {
  const seen = new Set();
  for (const k of keys) {
    if (seen.has(k)) err(f, path, `duplicate: ${k}`);
    seen.add(k);
  }
}

const counts = {};

// ---------- projects.json ----------
const projects = load('projects.json');
const projectIds = new Set();
if (projects === null) err('projects.json', '', 'file is missing');
else if (projects) {
  const f = 'projects.json';
  if (checkKeys(f, '$', projects, ['updated', 'headline', 'ladder', 'projects'])) {
    checkDate(f, '$.updated', projects.updated);
    const h = projects.headline;
    if (checkKeys(f, '$.headline', h, ['question', 'answer', 'detail', 'overall_progress', 'progress_explainer'])) {
      for (const k of ['question', 'answer', 'detail', 'progress_explainer']) if (!isStr(h[k])) err(f, `$.headline.${k}`, 'must be a non-empty string');
      if (typeof h.overall_progress !== 'number' || h.overall_progress < 0 || h.overall_progress > 100) err(f, '$.headline.overall_progress', 'must be a number 0-100');
      if (isStr(h.progress_explainer) && h.progress_explainer.split(/\s+/).length > 30) warn(f, '$.headline.progress_explainer', 'longer than ~30 words; keep it to one short sentence');
    }
    if (!Array.isArray(projects.ladder) || projects.ladder.length !== 6) err(f, '$.ladder', 'must have exactly 6 steps (levels 0-5)');
    else {
      const names = ['Started', 'Boots', 'Starts games', 'In-game', 'Playable', 'Smooth'];
      projects.ladder.forEach((s, i) => {
        checkKeys(f, `$.ladder[${i}]`, s, ['level', 'name', 'plain']);
        if (s.level !== i) err(f, `$.ladder[${i}].level`, `expected ${i}`);
        if (s.name !== names[i]) err(f, `$.ladder[${i}].name`, `expected "${names[i]}"`);
        if (!isStr(s.plain)) err(f, `$.ladder[${i}].plain`, 'must be a non-empty string');
      });
    }
    if (!Array.isArray(projects.projects) || projects.projects.length === 0) err(f, '$.projects', 'must be a non-empty array');
    else {
      counts.projects = projects.projects.length;
      const req = ['id', 'name', 'kind', 'tagline', 'how_it_works', 'repo', 'official_links', 'level', 'status_text', 'platforms', 'license', 'started', 'stats', 'milestones', 'watch_out', 'tech', 'active'];
      projects.projects.forEach((p, i) => {
        const pp = `$.projects[${i}]`;
        if (!checkKeys(f, pp, p, req)) return;
        if (!isStr(p.id) || !/^[a-z0-9-]+$/.test(p.id)) err(f, pp + '.id', 'must be a lowercase slug');
        else {
          if (projectIds.has(p.id)) err(f, pp + '.id', 'duplicate id ' + p.id);
          projectIds.add(p.id);
        }
        for (const k of ['name', 'tagline', 'how_it_works', 'status_text', 'license']) if (!isStr(p[k])) err(f, `${pp}.${k}`, 'must be a non-empty string');
        if (!KINDS.includes(p.kind)) err(f, pp + '.kind', `must be one of ${KINDS.join(', ')}`);
        if (p.repo !== null && !(typeof p.repo === 'string' && REPO.test(p.repo))) err(f, pp + '.repo', 'must match owner/name or be null');
        if (!Array.isArray(p.official_links)) err(f, pp + '.official_links', 'must be an array');
        else p.official_links.forEach((l, j) => {
          checkKeys(f, `${pp}.official_links[${j}]`, l, ['label', 'url']);
          if (!isStr(l.label)) err(f, `${pp}.official_links[${j}].label`, 'must be a non-empty string');
          checkUrl(f, `${pp}.official_links[${j}].url`, l.url);
        });
        checkLevel(f, pp + '.level', p.level);
        if (!Array.isArray(p.platforms) || !p.platforms.every(isStr)) err(f, pp + '.platforms', 'must be an array of strings');
        if (typeof p.started !== 'string' || !(/^\d{4}$/.test(p.started) || validDate(p.started))) err(f, pp + '.started', 'must be "YYYY" or an ISO date');
        if (p.stats !== null) {
          if (checkKeys(f, pp + '.stats', p.stats, ['tested', 'in_game', 'playable', 'smooth', 'as_of', 'source'])) {
            for (const k of ['tested', 'in_game', 'playable', 'smooth']) if (p.stats[k] !== null && !Number.isInteger(p.stats[k])) err(f, `${pp}.stats.${k}`, 'must be an integer or null');
            checkDate(f, pp + '.stats.as_of', p.stats.as_of);
            checkUrl(f, pp + '.stats.source', p.stats.source);
            const s = p.stats;
            if (Number.isInteger(s.tested) && Number.isInteger(s.in_game) && s.in_game > s.tested) err(f, pp + '.stats', 'in_game is larger than tested');
            if (Number.isInteger(s.in_game) && Number.isInteger(s.playable) && s.playable > s.in_game) err(f, pp + '.stats', 'playable is larger than in_game (in_game counts "in game or better")');
          }
        }
        if (!Array.isArray(p.milestones)) err(f, pp + '.milestones', 'must be an array');
        else {
          if (p.milestones.length < 2 && p.id) warn(f, pp + '.milestones', `only ${p.milestones.length} milestone(s); brief asks for 2-6`);
          if (p.milestones.length > 6) warn(f, pp + '.milestones', `${p.milestones.length} milestones; brief asks for 2-6`);
          p.milestones.forEach((m, j) => {
            checkKeys(f, `${pp}.milestones[${j}]`, m, ['date', 'text', 'source']);
            checkDate(f, `${pp}.milestones[${j}].date`, m.date);
            if (!isStr(m.text)) err(f, `${pp}.milestones[${j}].text`, 'must be a non-empty string');
            checkUrl(f, `${pp}.milestones[${j}].source`, m.source);
          });
          checkNewestFirst(f, pp + '.milestones', p.milestones.map((m) => m.date));
        }
        if (p.watch_out !== null && !isStr(p.watch_out)) err(f, pp + '.watch_out', 'must be a string or null');
        if (!Array.isArray(p.tech)) err(f, pp + '.tech', 'must be an array (use [] when there are no figures)');
        else {
          if (p.tech.length > 8) warn(f, pp + '.tech', `${p.tech.length} items; brief asks for 3-8`);
          p.tech.forEach((t, j) => {
            const tp = `${pp}.tech[${j}]`;
            if (!checkKeys(f, tp, t, ['label', 'value', 'total', 'unit', 'plain', 'as_of', 'source'])) return;
            if (!isStr(t.label)) err(f, tp + '.label', 'must be a non-empty string');
            if (!(typeof t.value === 'number' && Number.isFinite(t.value)) && !isStr(t.value)) err(f, tp + '.value', 'must be a number or a non-empty string');
            if (t.total !== null && !(typeof t.total === 'number' && Number.isFinite(t.total))) err(f, tp + '.total', 'must be a number or null');
            if (t.total !== null && typeof t.value !== 'number') err(f, tp + '.total', 'a total needs a numeric value');
            if (typeof t.value === 'number' && typeof t.total === 'number' && t.value > t.total) err(f, tp, `value ${t.value} is larger than total ${t.total}`);
            if (t.unit !== null && !isStr(t.unit)) err(f, tp + '.unit', 'must be a string or null');
            if (!isStr(t.plain)) err(f, tp + '.plain', 'must be a non-empty string');
            else if (/\n/.test(t.plain) || (t.plain.match(/[.!?](\s|$)/g) || []).length > 2) warn(f, tp + '.plain', 'should be one plain sentence');
            checkDate(f, tp + '.as_of', t.as_of);
            checkUrl(f, tp + '.source', t.source);
          });
        }
        if (typeof p.active !== 'boolean') err(f, pp + '.active', 'must be true or false');
        if (p.repo === null && p.kind) warn(f, pp + '.repo', 'repo is null: the scout bot will not track this project');
      });
      checkNoDup(f, '$.projects', projects.projects.map((p) => p.repo).filter(Boolean));
    }
  }
}

// ---------- games.json ----------
const games = load('games.json');
if (games === null) err('games.json', '', 'file is missing');
else if (games) {
  const f = 'games.json';
  if (checkKeys(f, '$', games, ['updated', 'source_note', 'games'], ['art', 'aliases'])) {
    checkDate(f, '$.updated', games.updated);
    if (!isStr(games.source_note)) err(f, '$.source_note', 'must be a non-empty string');
    if (!Array.isArray(games.games)) err(f, '$.games', 'must be an array');
    else {
      counts.games = games.games.length;
      const keys = [];
      let undated = 0;
      const perProject = {};
      games.games.forEach((g, i) => {
        const gp = `$.games[${i}]`;
        if (!checkKeys(f, gp, g, ['title', 'project', 'level', 'fps', 'notes', 'date', 'source'])) return;
        if (!isStr(g.title)) err(f, gp + '.title', 'must be a non-empty string');
        else {
          if (g.title !== g.title.trim() || /\s{2,}/.test(g.title)) err(f, gp + '.title', 'stray whitespace in title');
          if (/[™®]/.test(g.title)) err(f, gp + '.title', 'title contains a trademark sign; use the plain official title');
          if (/[’‘]/.test(g.title)) err(f, gp + '.title', 'title has a curly apostrophe; the page groups by exact title');
        }
        if (projects && !projectIds.has(g.project)) err(f, gp + '.project', `unknown project id ${JSON.stringify(g.project)}`);
        checkLevel(f, gp + '.level', g.level);
        if (g.fps !== null && !(typeof g.fps === 'string' && g.fps.trim())) err(f, gp + '.fps', 'must be a string like "60" or "~30", or null');
        if (g.notes !== null && !isStr(g.notes)) err(f, gp + '.notes', 'must be a string or null');
        checkDate(f, gp + '.date', g.date, { nullable: true });
        if (g.date === null) undated++;
        checkUrl(f, gp + '.source', g.source);
        keys.push(`${g.title}|${g.project}`);
        const pc = (perProject[g.project] ??= { rows: 0, inGame: 0, playable: 0, smooth: 0 });
        pc.rows++;
        if (g.level >= 3) pc.inGame++;
        if (g.level >= 4) pc.playable++;
        if (g.level >= 5) pc.smooth++;
      });
      if (undated) warn(f, '$.games', `${undated} row(s) have date null (the list gives no date)`);
      checkNoDup(f, '$.games', keys);
      // Same title spelled differently (case or punctuation) is almost certainly a grouping bug.
      const norm = new Map();
      for (const g of games.games) {
        if (!isStr(g.title)) continue;
        const n = g.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
        if (norm.has(n) && norm.get(n) !== g.title) err(f, '$.games', `titles differ only in spelling/punctuation: "${norm.get(n)}" vs "${g.title}"`);
        else norm.set(n, g.title);
      }
      // stats in projects.json must equal what games.json holds
      if (projects && Array.isArray(projects.projects)) {
        for (const p of projects.projects) {
          const pc = perProject[p.id];
          if (p.stats && pc) {
            const s = p.stats;
            const same = (a, b, name) => { if (a !== null && a !== b) err('projects.json', `${p.id}.stats.${name}`, `${a} does not match games.json (${b})`); };
            same(s.tested, pc.rows, 'tested');
            same(s.in_game, pc.inGame, 'in_game');
            same(s.playable, pc.playable, 'playable');
            same(s.smooth, pc.smooth, 'smooth');
          }
        }
      }
      // art: optional map title -> Steam entry { steam_appid, source, image? } or IGDB entry { igdb_image_id, igdb_game_id, source }
      if ('art' in games) {
        if (!isObj(games.art)) err(f, '$.art', 'must be an object keyed by game title');
        else {
          counts.art = Object.keys(games.art).length;
          const titles = new Set(games.games.map((g) => g.title));
          const appids = new Map();
          const igdbIds = new Map();
          for (const [title, a] of Object.entries(games.art)) {
            const ap = `$.art[${JSON.stringify(title)}]`;
            if (!titles.has(title)) err(f, ap, 'key is not a title in games');
            if (!isObj(a)) { err(f, ap, 'must be an object'); continue; }
            const isSteam = 'steam_appid' in a, isIgdb = 'igdb_image_id' in a || 'igdb_game_id' in a;
            if (isSteam && isIgdb) { err(f, ap, 'has both a Steam and an IGDB entry; use one'); continue; }
            if (!isSteam && !isIgdb) { err(f, ap, 'has neither steam_appid nor igdb_image_id/igdb_game_id'); continue; }
            if (isIgdb) {
              if (!checkKeys(f, ap, a, ['igdb_image_id', 'igdb_game_id', 'source'])) continue;
              if (typeof a.igdb_image_id !== 'string' || !/^[a-z0-9]+$/.test(a.igdb_image_id)) err(f, ap + '.igdb_image_id', 'must be lowercase letters and digits only');
              if (!Number.isInteger(a.igdb_game_id) || a.igdb_game_id <= 0) err(f, ap + '.igdb_game_id', 'must be a positive integer');
              else {
                if (igdbIds.has(a.igdb_game_id)) warn(f, ap, `same IGDB game ${a.igdb_game_id} as "${igdbIds.get(a.igdb_game_id)}"`);
                igdbIds.set(a.igdb_game_id, title);
              }
              if (typeof a.source !== 'string' || !a.source.startsWith('https://www.igdb.com/games/') || a.source.length <= 'https://www.igdb.com/games/'.length || /["'<>\s?#]/.test(a.source)) err(f, ap + '.source', 'must be https://www.igdb.com/games/<slug>');
              else checkUrl(f, ap + '.source', a.source);
              continue;
            }
            if (!checkKeys(f, ap, a, ['steam_appid', 'source'], ['image'])) continue;
            if (!Number.isInteger(a.steam_appid) || a.steam_appid <= 0) err(f, ap + '.steam_appid', 'must be a positive integer');
            else {
              if (appids.has(a.steam_appid)) warn(f, ap, `same Steam app ${a.steam_appid} as "${appids.get(a.steam_appid)}"`);
              appids.set(a.steam_appid, title);
              if (a.source !== `https://store.steampowered.com/app/${a.steam_appid}/`) warn(f, ap + '.source', 'source is not https://store.steampowered.com/app/<id>/');
            }
            checkUrl(f, ap + '.source', a.source);
            if ('image' in a && !(typeof a.image === 'string' && a.image.startsWith(`https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${a.steam_appid}/`) && !/["'<>\s?#]/.test(a.image))) err(f, ap + '.image', 'must be https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/<steam_appid>/... with no query');
          }
        }
      }
      // aliases: optional map title -> other names people type (search only)
      if ('aliases' in games) {
        if (!isObj(games.aliases)) err(f, '$.aliases', 'must be an object keyed by game title');
        else {
          const titles = new Set(games.games.map((g) => g.title));
          const seen = new Map();
          for (const [title, list] of Object.entries(games.aliases)) {
            const ap = `$.aliases[${JSON.stringify(title)}]`;
            if (!titles.has(title)) err(f, ap, 'key is not a title in games');
            if (!Array.isArray(list) || !list.length) { err(f, ap, 'must be a non-empty array of strings'); continue; }
            list.forEach((a, i) => {
              if (typeof a !== 'string' || !a.trim() || a !== a.trim() || a.length > 40 || /[<>"]|https?:/i.test(a)) { err(f, ap + `[${i}]`, 'must be a short plain name (no web addresses, no markup, max 40 characters)'); return; }
              const k = a.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
              if (seen.has(k) && seen.get(k) !== title) warn(f, ap + `[${i}]`, `alias "${a}" is also an alias of "${seen.get(k)}"`);
              seen.set(k, title);
            });
          }
          counts.aliases = Object.keys(games.aliases).length;
        }
      }
    }
  }
}

// ---------- firmware.json ----------
const firmware = load('firmware.json');
if (firmware === null) err('firmware.json', '', 'file is missing');
else if (firmware) {
  const f = 'firmware.json';
  if (checkKeys(f, '$', firmware, ['updated', 'explainer', 'latest_firmware', 'summary', 'entries'])) {
    checkDate(f, '$.updated', firmware.updated);
    for (const k of ['explainer', 'summary']) if (!isStr(firmware[k])) err(f, `$.${k}`, 'must be a non-empty string');
    const lf = firmware.latest_firmware;
    if (checkKeys(f, '$.latest_firmware', lf, ['version', 'date', 'source'])) {
      if (!isStr(lf.version)) err(f, '$.latest_firmware.version', 'must be a non-empty string');
      checkDate(f, '$.latest_firmware.date', lf.date);
      checkUrl(f, '$.latest_firmware.source', lf.source);
    }
    if (!Array.isArray(firmware.entries)) err(f, '$.entries', 'must be an array');
    else {
      counts.firmware = firmware.entries.length;
      const versions = [];
      firmware.entries.forEach((e, i) => {
        const ep = `$.entries[${i}]`;
        if (!checkKeys(f, ep, e, ['firmware', 'status', 'exploit', 'date', 'plain', 'confirmed', 'source'])) return;
        if (!isStr(e.firmware)) err(f, ep + '.firmware', 'must be a non-empty string');
        else {
          const m = e.firmware.match(/(\d+)\.(\d+)/g);
          versions.push(m ? Math.max(...m.map(Number)) : NaN);
        }
        if (!STATUSES.includes(e.status)) err(f, ep + '.status', `must be one of ${STATUSES.join(', ')}`);
        if (e.exploit !== null && !isStr(e.exploit)) err(f, ep + '.exploit', 'must be a string or null');
        checkDate(f, ep + '.date', e.date);
        if (!isStr(e.plain)) err(f, ep + '.plain', 'must be a non-empty string');
        if (typeof e.confirmed !== 'boolean') err(f, ep + '.confirmed', 'must be true or false');
        if (e.status === 'claimed' && e.confirmed === true) warn(f, ep + '.confirmed', 'a "claimed" entry is marked confirmed: check this is intended');
        checkUrl(f, ep + '.source', e.source);
      });
      for (let i = 1; i < versions.length; i++) if (versions[i] > versions[i - 1]) err(f, '$.entries', `not newest firmware first: entry ${i} (${firmware.entries[i].firmware}) is newer than entry ${i - 1}`);
      if (isObj(lf) && isStr(lf.version) && firmware.entries.length) {
        const top = firmware.entries[0].firmware;
        if (!String(top).includes(lf.version)) warn(f, '$.entries[0]', `first entry "${top}" does not mention latest firmware ${lf.version}`);
      }
    }
  }
}

// ---------- news.json ----------
const news = load('news.json');
if (news === null) err('news.json', '', 'file is missing');
else if (news) {
  const f = 'news.json';
  if (checkKeys(f, '$', news, ['updated', 'items'])) {
    checkDate(f, '$.updated', news.updated);
    if (!Array.isArray(news.items)) err(f, '$.items', 'must be an array');
    else {
      counts.news = news.items.length;
      if (news.items.length < 10 || news.items.length > 20) warn(f, '$.items', `${news.items.length} items; brief asks for 10-20`);
      news.items.forEach((n, i) => {
        const np = `$.items[${i}]`;
        if (!checkKeys(f, np, n, ['date', 'title', 'summary', 'project', 'tag', 'source_name', 'source_url'])) return;
        checkDate(f, np + '.date', n.date);
        for (const k of ['title', 'summary', 'source_name']) if (!isStr(n[k])) err(f, `${np}.${k}`, 'must be a non-empty string');
        if (n.project !== null && projects && !projectIds.has(n.project)) err(f, np + '.project', `unknown project id ${JSON.stringify(n.project)}`);
        if (!TAGS.includes(n.tag)) err(f, np + '.tag', `must be one of ${TAGS.join(', ')}`);
        checkUrl(f, np + '.source_url', n.source_url);
      });
      checkNewestFirst(f, '$.items', news.items.map((n) => n.date));
      if (!news.items.some((n) => n.tag === 'warning')) warn(f, '$.items', 'no item tagged "warning" (the fake-repo malware warning should be present)');
    }
  }
}

// ---------- github.json (bot file, optional) ----------
const gh = load('github.json');
if (gh === undefined) {
  // invalid JSON already reported
} else if (gh === null) {
  warn('github.json', '', 'file not present yet (written by the scout bot)');
} else {
  const f = 'github.json';
  if (checkKeys(f, '$', gh, ['generated_at', 'repos'])) {
    if (typeof gh.generated_at !== 'string' || !TS.test(gh.generated_at)) err(f, '$.generated_at', 'must be an ISO timestamp');
    if (!isObj(gh.repos)) err(f, '$.repos', 'must be an object keyed by owner/name');
    else {
      counts.github = Object.keys(gh.repos).length;
      const listed = new Set(((projects && projects.projects) || []).map((p) => p.repo).filter(Boolean));
      for (const [key, r] of Object.entries(gh.repos)) {
        const rp = `$.repos["${key}"]`;
        if (!REPO.test(key)) err(f, rp, 'key must be owner/name');
        if (listed.size && !listed.has(key)) warn(f, rp, 'repo is not listed in projects.json');
        const need = ['ok', 'error', 'url', 'stars', 'forks', 'open_issues', 'pushed_at', 'last_commit', 'commits_7d', 'commits_30d', 'weekly_commits', 'avatar_url', 'latest_release'];
        if (!checkKeys(f, rp, r, need)) continue;
        if (typeof r.ok !== 'boolean') err(f, rp + '.ok', 'must be true or false');
        if (r.ok) {
          if (r.error !== null) err(f, rp + '.error', 'must be null when ok');
          checkUrl(f, rp + '.url', r.url);
          checkUrl(f, rp + '.avatar_url', r.avatar_url, { nullable: true });
          for (const k of ['stars', 'forks', 'open_issues', 'commits_7d', 'commits_30d']) if (!Number.isInteger(r[k])) err(f, `${rp}.${k}`, 'must be an integer when ok');
          if (typeof r.pushed_at !== 'string' || !TS.test(r.pushed_at)) err(f, rp + '.pushed_at', 'must be an ISO timestamp');
          if (!Array.isArray(r.weekly_commits) || r.weekly_commits.length !== 12 || !r.weekly_commits.every(Number.isInteger)) err(f, rp + '.weekly_commits', 'must be 12 integers');
          if (r.last_commit !== null && checkKeys(f, rp + '.last_commit', r.last_commit, ['date', 'message', 'url'])) {
            if (!TS.test(String(r.last_commit.date))) err(f, rp + '.last_commit.date', 'must be an ISO timestamp');
            checkUrl(f, rp + '.last_commit.url', r.last_commit.url);
          }
          if (r.latest_release !== null && checkKeys(f, rp + '.latest_release', r.latest_release, ['tag', 'name', 'date', 'url'])) {
            if (!TS.test(String(r.latest_release.date))) err(f, rp + '.latest_release.date', 'must be an ISO timestamp');
            checkUrl(f, rp + '.latest_release.url', r.latest_release.url);
          }
        } else {
          if (!isStr(r.error)) err(f, rp + '.error', 'must be a short text when ok is false');
          checkUrl(f, rp + '.avatar_url', r.avatar_url, { nullable: true });
        }
      }
    }
  }
}

// ---------- cross checks ----------
if (projects && games && Array.isArray(projects.projects) && Array.isArray(games.games)) {
  for (const p of projects.projects) {
    const n = games.games.filter((g) => g.project === p.id).length;
    if (n === 0 && p.level >= 2) warn('games.json', '$.games', `no game rows for project "${p.id}" although its level is ${p.level}`);
  }
}

// ---------- report ----------
const summary = Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(', ');
console.log(`PS5 Watcher data check (${summary || 'nothing loaded'})`);
if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):`);
  for (const w of warnings) console.log('  WARN  ' + w);
}
if (errors.length) {
  console.log(`\n${errors.length} error(s):`);
  for (const e of errors) console.log('  ERROR ' + e);
  console.log('\nFAILED');
  process.exit(1);
}
console.log(`\nOK: no errors${warnings.length ? ' (warnings need a human look)' : ''}`);
process.exit(0);
