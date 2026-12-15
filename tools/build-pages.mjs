#!/usr/bin/env node
// PS5 Watcher: build the pre-rendered pages (v1.1). No dependencies, Node 20+.
//
//   node tools/build-pages.mjs [--out build]
//
// Copies site/ into the output folder (default build/, deleted first, so a run is idempotent) and writes
// into it: /games/<slug>/, /games/, /projects/<id>/, sitemap.xml, llms-full.txt, and a build/index.html with
// the numbers and lists filled in (the script on the page still redraws them). site/ is never changed and
// still works unbuilt. The output depends only on the data files, never on the clock or on github.json, so the
// same data gives identical files.
//
// Netlify: build command `node tools/build-pages.mjs`, publish directory `build`.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';

const T0 = Date.now();
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'site');

function fail(msg) {
  console.error('\nBUILD FAILED: ' + msg);
  process.exit(1);
}

// ---------- arguments ----------
const argv = process.argv.slice(2);
let outArg = 'build';
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--out') outArg = argv[++i];
  else if (argv[i].startsWith('--out=')) outArg = argv[i].slice(6);
  else if (argv[i] === '--help' || argv[i] === '-h') {
    console.log('Usage: node tools/build-pages.mjs [--out <dir>]   (default: build)');
    process.exit(0);
  } else fail('Unknown argument: ' + argv[i]);
}
if (!outArg) fail('--out needs a folder name');
const OUT = resolve(ROOT, outArg);

// Never delete a folder that holds the sources (the output folder, its parents, the repo root, or anything inside site/).
{
  const within = (parent, child) => { const r = relative(parent, child); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
  if (within(OUT, SRC) || within(OUT, ROOT) || within(SRC, OUT)) fail(`Refusing to use "${OUT}" as the output folder (it contains, or lies inside, the sources).`);
}

// ---------- 1. data check first: a bad data push must never deploy ----------
{
  const r = spawnSync(process.execPath, [join(ROOT, 'tools', 'check-data.mjs')], { encoding: 'utf8' });
  if (r.status !== 0) {
    process.stdout.write(r.stdout || '');
    process.stderr.write(r.stderr || '');
    fail('tools/check-data.mjs found errors in site/data/. Fix the data, then build again. Nothing was written.');
  }
  const last = (r.stdout || '').trim().split('\n').filter(Boolean).pop();
  console.log('Data check: ' + last);
}

// ---------- load ----------
const readJson = (name) => {
  try { return JSON.parse(readFileSync(join(SRC, 'data', name), 'utf8')); }
  catch (e) { return fail(`site/data/${name}: ${e.message}`); }
};
const site = readJson('site.json');
const projectsData = readJson('projects.json');
const gamesData = readJson('games.json');
const firmware = readJson('firmware.json');
const news = readJson('news.json');
const BASE = String(site.site_url || 'https://ps5watcher.com').replace(/\/+$/, '');
const SITE_NAME = site.site_name || 'PS5 Watcher';

const LADDER = projectsData.ladder.slice().sort((a, b) => a.level - b.level);
const clamp = (n) => (typeof n === 'number' ? Math.min(5, Math.max(0, Math.round(n))) : 0);
const levelName = (l) => (LADDER.find((s) => s.level === l) || {}).name || 'Step ' + (l + 1);
const gameStep = (l) => (l === 0 ? 'Nothing yet' : levelName(l));
const warnings = [];
const warn = (m) => warnings.push(m);

// ---------- small helpers ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const unent = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const stripTags = (s) => unent(s.replace(/<[^>]*>/g, ''));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dateParts = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
};
const longDate = (iso) => { const p = dateParts(iso); return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : ''; };            // 13 December 2026
const shortDate = (iso) => { const p = dateParts(iso); return p ? `${p.d} ${MONTHS[p.m - 1].slice(0, 3)} ${p.y}` : ''; };  // 13 Dec 2026
const usDate = (iso) => { const p = dateParts(iso); return p ? `${MONTHS[p.m - 1].slice(0, 3)} ${p.d}, ${p.y}` : ''; };    // Dec 13, 2026 (what app.js shows)
const isoDay = (s) => (dateParts(s) ? String(s).slice(0, 10) : null);
const maxDate = (list) => list.filter(Boolean).map(isoDay).filter(Boolean).sort().pop() || null;
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'source'; } };
const isHttps = (u) => typeof u === 'string' && u.startsWith('https://');
const trim = (s, n) => {
  s = String(s).replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const sp = cut.lastIndexOf(' ');
  return cut.slice(0, sp > n * 0.6 ? sp : cut.length).replace(/[,;:.\s]+$/, '') + '…';
};
const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? '' : 's'}`;
const joinNames = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

// Same as app.js: norm(), slugOf().
const norm = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[™®©'’`]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const slugOf = (t) => { const s = norm(t).replace(/ /g, '-'); return s || encodeURIComponent(t); };
const cmpTitle = (a, b) => { const x = norm(a), y = norm(b); return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0; };

// JSON for <script type="application/ld+json">: nothing in it can close the tag.
const ld = (obj) => JSON.stringify(obj, null, 2).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const ldScript = (obj) => `<script type="application/ld+json">\n${ld(obj)}\n</script>`;

// Replace everything inside the element with id="id" (matching nested same-name tags). Returns null if missing.
function replaceInner(html, id, inner) {
  const open = new RegExp(`<([a-zA-Z0-9]+)\\b[^>]*\\sid="${id}"[^>]*>`).exec(html);
  if (!open) return null;
  const tag = open[1];
  const start = open.index + open[0].length;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g');
  re.lastIndex = start;
  let depth = 1, m;
  while ((m = re.exec(html))) {
    if (m[1]) { if (--depth === 0) return html.slice(0, start) + inner + html.slice(m.index); } else depth++;
  }
  return null;
}

// ---------- derived data ----------
const projects = projectsData.projects;
const pById = new Map(projects.map((p) => [p.id, p]));
const plays = (p) => (p.stats && typeof p.stats.playable === 'number' ? p.stats.playable : 0);
// Same order as the page's race (step, playable games, name); GitHub stars are left out so output never depends on github.json.
const ranked = projects.slice().sort((a, b) => (clamp(b.level) - clamp(a.level)) || (plays(b) - plays(a)) || String(a.name).localeCompare(String(b.name)));
const rankOf = new Map(ranked.map((p, i) => [p.id, i]));
const pName = (id) => (pById.get(id) || { name: id }).name;
const officialGithub = (p) => { const l = ((p && p.official_links) || []).find((x) => x && /github/i.test(x.label || '') && isHttps(x.url)); return l ? l.url : null; };
const art = gamesData.art || {};

// titles in order of first appearance (same as the page), rows in file order
const byTitle = new Map();
const rowsByProject = new Map();
for (const r of gamesData.games) {
  if (!r || typeof r.title !== 'string' || typeof r.level !== 'number') continue;
  let t = byTitle.get(r.title);
  if (!t) { t = { title: r.title, rows: [], best: 0 }; byTitle.set(r.title, t); }
  t.rows.push(r);
  if (r.level > t.best) t.best = r.level;
  if (!rowsByProject.has(r.project)) rowsByProject.set(r.project, []);
  rowsByProject.get(r.project).push(r);
}
const titles = [...byTitle.values()];
// site/assets/js/app.js (ix) mirrors this rule, the Latin-slug check and "first wins" below to decide where to link. Change both together.
const wantsPage = (t) => t.best >= 2 || t.rows.some((r) => r.level >= 3);
const pageBySlug = new Map(); // slug -> title record (first title wins, like the page's #game= link)
for (const t of titles) {
  t.slug = slugOf(t.title);
  t.hasPage = false;
  if (!wantsPage(t)) continue;
  // Titles with no Latin letters would need percent-encoded folder names; list them on /games/ only.
  if (!/^[a-z0-9-]+$/.test(t.slug)) continue;
  if (pageBySlug.has(t.slug)) { warn(`two titles give the same page address "${t.slug}": "${pageBySlug.get(t.slug).title}" and "${t.title}". Only the first gets a page.`); continue; }
  t.hasPage = true;
  pageBySlug.set(t.slug, t);
}
const gamePages = [...pageBySlug.values()].sort((a, b) => cmpTitle(a.title, b.title));

const dataUpdated = maxDate([projectsData.updated, gamesData.updated, firmware.updated, news.updated]) || '1970-01-01';
const gamesUpdated = isoDay(gamesData.updated) || dataUpdated;
const counters = {
  total: titles.length,
  start: titles.filter((t) => t.best >= 2).length,
  play: titles.filter((t) => t.best >= 4).length,
  smooth: titles.filter((t) => t.best === 5).length
};
const firmFull = (firmware.entries || []).find((e) => e.status === 'full') || null;

// ---------- the page chrome, reused from site/index.html ----------
const indexHtml = readFileSync(join(SRC, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const headMatch = /<head>\n([\s\S]*?)<\/head>/.exec(indexHtml);
const headerMatch = /<header class="top" id="site-top">[\s\S]*?<\/header>/.exec(indexHtml);
const footerMatch = /<footer class="foot" id="footer">[\s\S]*?<\/footer>/.exec(indexHtml);
if (!headMatch || !headerMatch || !footerMatch) fail('site/index.html no longer has its <head>, header#site-top or footer#footer; the build reuses them.');

function sub(html, re, to, what) {
  if (!re.test(html)) fail(`site/index.html: could not find ${what} in <head>.`);
  return html.replace(re, () => to);
}

const FOOT_PAGES = `<p class="foot-line" id="foot-pages">Pages: <a href="/games/">All games, A to Z</a>${projects.map((p) => `<span class="dot">·</span><a href="/projects/${esc(p.id)}/">${esc(p.name)}</a>`).join('')}</p>\n    `;

function footerHtml() {
  let f = footerMatch[0];
  const c = site.creator || {};
  const a = (label, url) => (isHttps(url) ? `<a href="${esc(url)}" rel="noopener noreferrer">${esc(label)}</a>` : null);
  const me = a(c.name || 'the author', c.github);
  const parts = [me ? `<span>${esc(c.role || 'Built by')} ${me}</span>` : null, a(c.studio_name || 'Studio', c.studio_url), a('Open source on GitHub', site.repo_url)].filter(Boolean);
  const credit = parts.join('<span class="dot">·</span>');
  const data = 'Raw data: ' + ['projects', 'games', 'firmware', 'news', 'github'].map((n) => `<a href="/data/${n}.json">${n}.json</a>`).join('<span class="dot">·</span>');
  f = replaceInner(f, 'foot-credit', credit);
  f = f && replaceInner(f, 'foot-license', esc(`Code: ${site.license_code || 'MIT'} · Data: ${site.license_data || 'CC BY 4.0'}`));
  f = f && replaceInner(f, 'foot-data', data);
  if (!f || !f.includes('<p class="disclaimer">')) fail('site/index.html footer no longer has foot-credit, foot-license, foot-data and the disclaimer.');
  return f.replace('<p class="disclaimer">', () => FOOT_PAGES + '<p class="disclaimer">');
}
const FOOTER = footerHtml();

function headerHtml() {
  let h = headerMatch[0];
  h = h.replace('<header class="top" id="site-top">', '<header class="top compact" id="site-top">');
  h = h.replace('<a class="brand" href="#top" aria-label="PS5 Watcher, back to top">', '<a class="brand" href="/" aria-label="PS5 Watcher, home page">');
  h = h.replace(/href="#(race|games|jailbreak|news|safe|faq)"/g, 'href="/#$1"');
  const upd = replaceInner(h, 'updated', `Updated <time datetime="${dataUpdated}">${longDate(dataUpdated)}</time>`);
  if (!upd || !upd.includes('href="/"') || !upd.includes('href="/#race"')) fail('site/index.html header changed shape; update tools/build-pages.mjs.');
  return upd;
}
const HEADER = headerHtml();

function headHtml({ title, description, canonical, ogTitle, ldBlocks }) {
  let h = headMatch[1];
  h = sub(h, /<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`, '<title>');
  h = sub(h, /<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(description)}">`, 'meta description');
  h = sub(h, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${esc(canonical)}">`, 'canonical');
  h = sub(h, /<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(ogTitle || title)}">`, 'og:title');
  h = sub(h, /<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(description)}">`, 'og:description');
  h = sub(h, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${esc(canonical)}">`, 'og:url');
  h = sub(h, /<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${esc(ogTitle || title)}">`, 'twitter:title');
  h = sub(h, /<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${esc(description)}">`, 'twitter:description');
  h = sub(h, /<link rel="icon" href="favicon\.svg"/, '<link rel="icon" href="/favicon.svg"', 'icon link');
  h = sub(h, /<link rel="manifest" href="site\.webmanifest">/, '<link rel="manifest" href="/site.webmanifest">', 'manifest link');
  h = sub(h, /<link rel="stylesheet" href="assets\/css\/site\.css">/, '<link rel="stylesheet" href="/assets/css/site.css">', 'stylesheet link');
  h = sub(h, /<script src="assets\/js\/app\.js" defer><\/script>\n?/, '', 'app.js script');
  h = h.replace(/<!--[\s\S]*?-->\n?/g, '').replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\n?/g, '');
  return h.trimEnd() + '\n' + ldBlocks.map(ldScript).join('\n') + '\n';
}

function pageHtml({ title, description, canonical, ogTitle, ldBlocks, body }) {
  return `<!doctype html>\n<html lang="en">\n<head>\n${headHtml({ title, description, canonical, ogTitle, ldBlocks })}</head>\n<body>\n<a class="skip" href="#main">Skip to the content</a>\n\n${HEADER}\n\n<main id="main" class="gp">\n<div class="wrap gp-in">\n${body}\n</div>\n</main>\n\n${FOOTER}\n\n</body>\n</html>\n`;
}

// ---------- shared page pieces ----------
const url = (path) => BASE + path;
const crumbs = (items) => `<nav class="crumbs" aria-label="Breadcrumb"><ol>${items.map(([label, href], i) => (i === items.length - 1 ? `<li aria-current="page">${esc(label)}</li>` : `<li><a href="${esc(href)}">${esc(label)}</a></li>`)).join('')}</ol></nav>`;
const crumbLd = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([label, href], i) => ({ '@type': 'ListItem', position: i + 1, name: label, item: url(href) })) });
const chip = (level, text) => `<span class="sp" data-l="${level}">${esc(text || gameStep(level))}</span>`;
const ext = (href, text) => `<a href="${esc(href)}" rel="noopener noreferrer">${text}</a>`;
const srOnly = (t) => `<span class="sr"> ${esc(t)}</span>`;
const timeEl = (iso) => (isoDay(iso) ? `<time datetime="${isoDay(iso)}">${shortDate(iso)}</time>` : 'Date not given');

function ladderList(currentLevel) {
  return `<ol class="gp-steps">${LADDER.map((s) => `<li${s.level === currentLevel ? ' class="here"' : ''}><strong>Step ${s.level + 1} of 6: ${esc(s.name)}.</strong> ${esc(s.plain)}${s.level === currentLevel ? ' <span class="gp-sub-inline">This is the best step reached.</span>' : ''}</li>`).join('')}</ol>`;
}

// ---------- game pages ----------
// The same sentences as the "Can I play it on PC?" card on the home page.
function verdictFor(lv, rows) {
  const names = (want) => joinNames(rows.filter((r) => clamp(r.level) === want).map((r) => pName(r.project)));
  if (lv >= 5) return `Yes. It runs smoothly on ${names(5)}.`;
  if (lv === 4) return `Yes, with some issues. Playable on ${names(4)}.`;
  if (lv === 3) return `Not really yet. It reaches gameplay on ${names(3)}, but runs slowly or breaks.`;
  if (lv === 2) return 'Not yet. It only reaches the title screen or menus.';
  return 'Not yet. It doesn’t start.';
}

function orderedRows(rows) {
  return rows.map((r, i) => [r, i]).sort((a, b) => (clamp(b[0].level) - clamp(a[0].level)) || ((rankOf.get(a[0].project) ?? 99) - (rankOf.get(b[0].project) ?? 99)) || (a[1] - b[1])).map((x) => x[0]);
}

function testedOn(rows) {
  return 'Tested on: ' + orderedRows(rows).map((r) => `${pName(r.project)} (${gameStep(clamp(r.level)).toLowerCase()}${r.fps ? `, ${r.fps} fps` : ''})`).join('; ') + '.';
}

function steamBlock(title, strong) {
  const a = art[title];
  if (!a || !isHttps(a.source) || !Number.isInteger(a.steam_appid)) return '';
  const img = Number.isInteger(a.steam_appid) && a.steam_appid > 0
    ? `<img class="gp-cover" src="${esc(a.image || `https://cdn.cloudflare.steamstatic.com/steam/apps/${a.steam_appid}/header.jpg`)}" alt="" width="460" height="215" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : '';
  return `<div class="steam gp-steam${strong ? ' strong' : ''}">${img}<div><p>A PC version of this game is sold on Steam. That is the easiest and safest way to play it on PC.</p><p><a class="steam-link" href="${esc(a.source)}" rel="noopener noreferrer">See ${esc(title)} on Steam</a></p></div></div>`;
}

// IGDB cover (games not sold on Steam): the portrait cover shown whole, with a link back to its IGDB page.
function igdbBlock(title) {
  const a = art[title];
  if (!a || !/^[a-z0-9]+$/.test(a.igdb_image_id || '') || typeof a.source !== 'string' || !a.source.startsWith('https://www.igdb.com/games/')) return '';
  const u = (t) => `https://images.igdb.com/igdb/image/upload/${t}/${a.igdb_image_id}.jpg`;
  return `<figure class="gp-igdb"><img class="gp-cover-p" src="${esc(u('t_cover_big'))}" srcset="${esc(u('t_cover_big'))} 1x, ${esc(u('t_cover_big_2x'))} 2x" alt="" width="264" height="374" loading="lazy" decoding="async" referrerpolicy="no-referrer"><figcaption>Cover art: <a href="${esc(a.source)}" rel="noopener noreferrer">IGDB.com</a></figcaption></figure>`;
}

function beforeList(bestProject) {
  const x = firmFull && String(firmFull.firmware).replace(/^\s*up to\s+/i, '').trim();
  const fw = x ? (/^[\d.]+$/.test(x) ? x + ' or older' : x) : 'that can be jailbroken';
  const gh = officialGithub(bestProject);
  return `<ul class="gp-list">
<li>You need your own copy of the game, copied from your own PS5. Today that is only possible on consoles with system software ${esc(fw)}. <a href="/#jailbreak">See the jailbreak watch</a></li>
<li>${bestProject && gh ? `Download ${esc(bestProject.name)} only from its official GitHub page: ${ext(gh, 'official GitHub page')}` : 'Use only the official links listed in <a href="/#safe">Stay safe</a>.'}</li>
<li>Avoid sites or videos offering a “PS5 emulator download” or game files, and never turn off your antivirus for one. Fake copies of AnyPS5 and KytyPS5 have spread password-stealing malware. <a href="/#safe">Read how to stay safe</a></li>
</ul>`;
}

// "Also searched as GTA 5, GTAV": the other names people type for a game (games.json "aliases"), written on its page.
function aliasLine(title) {
  const al = gamesData.aliases && Array.isArray(gamesData.aliases[title]) ? gamesData.aliases[title].filter((a) => typeof a === 'string') : [];
  return al.length ? `<p class="gp-sub-block">Also searched as ${al.map(esc).join(', ')}.</p>` : '';
}

function gamePage(t) {
  const rows = t.rows;
  const lv = clamp(t.best);
  const verdict = verdictFor(lv, rows);
  const sum = testedOn(rows);
  const ord = orderedRows(rows);
  const best = rows.slice().sort((a, b) => b.level - a.level)[0];
  const bestP = pById.get(best.project) || ranked[0] || null;
  const path = `/games/${t.slug}/`;
  const canonical = url(path);
  const name = t.title;
  let title = `Can you play ${name} on PC? PS5 emulator status | ${SITE_NAME}`;
  if (title.length > 70) title = `Can you play ${name} on PC? | ${SITE_NAME}`;
  const description = `${verdict} Sourced from each project's own compatibility list.`;
  const sb = steamBlock(name, lv <= 3);
  const ib = igdbBlock(name);
  const crumbItems = [[SITE_NAME, '/'], ['Games', '/games/'], [name, path]];

  const tr = ord.map((r) => {
    const p = pById.get(r.project);
    const pn = pName(r.project);
    const gh = officialGithub(p);
    const l = clamp(r.level);
    return `<tr>
<th scope="row">${p ? `<a href="/projects/${esc(p.id)}/">${esc(pn)}</a>` : esc(pn)}${gh ? `<span class="gp-sub">${ext(gh, `Official GitHub${srOnly('page of ' + pn)}`)}</span>` : ''}</th>
<td>${chip(l)}${r.fps ? `<span class="gp-sub mono">${esc(r.fps)} fps</span>` : ''}</td>
<td>${r.notes ? esc(r.notes) : '<span class="muted">No note</span>'}</td>
<td>${timeEl(r.date)}${isHttps(r.source) ? `<span class="gp-sub">${ext(r.source, `Source${srOnly('for the ' + pn + ' result')}`)}</span>` : ''}</td>
</tr>`;
  }).join('\n');

  const projLinks = [...new Set(ord.map((r) => r.project))].filter((id) => pById.has(id));
  const body = `${crumbs(crumbItems)}
<h1>Can you play ${esc(name)} on PC?</h1>
<p class="gp-date">As of <time datetime="${gamesUpdated}">${longDate(gamesUpdated)}</time>. Based on each project's own public compatibility list.</p>
<div class="verdict gp-verdict" data-vl="${lv}"><p class="v-main">${esc(verdict)}</p></div>
<p class="gp-sum">${esc(sum)}</p>
${aliasLine(name)}
${ib}
${lv <= 3 ? sb : ''}
<h2>Where it runs</h2>
<div class="tbl" role="region" aria-label="Where ${esc(name)} runs, by project" tabindex="0">
<table class="gp-table">
<caption class="sr">How ${esc(name)} runs on each PS5 emulator or port tool that has tested it</caption>
<thead><tr><th scope="col">Project</th><th scope="col">Step and speed</th><th scope="col">Notes</th><th scope="col">Reported</th></tr></thead>
<tbody>
${tr}
</tbody>
</table>
</div>
${lv > 3 ? sb : ''}
<h2>Before you try anything</h2>
${beforeList(bestP)}
<h2>What the steps mean</h2>
<p class="gp-intro">Every project and game gets one of six steps. “Boots” does not mean “playable”.</p>
${ladderList(lv)}
<h2>More</h2>
<ul class="gp-pills">
<li><a href="/#game=${esc(t.slug)}">See this answer live</a></li>
${projLinks.map((id) => `<li><a href="/projects/${esc(id)}/">${esc(pName(id))}: status and game list</a></li>`).join('\n')}
<li><a href="/games/">All games, A to Z</a></li>
</ul>`;

  const ldBlocks = [{
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', '@id': canonical + '#webpage', url: canonical, name: `Can you play ${name} on PC?`, inLanguage: 'en', dateModified: gamesUpdated, isPartOf: { '@id': url('/') + '#website' }, breadcrumb: { '@id': canonical + '#breadcrumb' } },
      { '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: `Can you play ${name} on PC?`, acceptedAnswer: { '@type': 'Answer', text: `${verdict} ${sum}` } }] },
      { ...crumbLd(crumbItems), '@id': canonical + '#breadcrumb' }
    ]
  }];
  return { path, html: pageHtml({ title, description, canonical, ogTitle: `Can you play ${name} on PC?`, ldBlocks, body }), lastmod: maxDate(rows.map((r) => r.date)) || gamesUpdated };
}

// ---------- /games/ ----------
function gamesIndexPage() {
  const path = '/games/';
  const canonical = url(path);
  const sorted = titles.slice().sort((a, b) => cmpTitle(a.title, b.title));
  const groupOf = (t) => { const c = norm(t.title)[0] || ''; return /[a-z]/.test(c) ? c.toUpperCase() : /[0-9]/.test(c) ? '0-9' : '#'; };
  const groups = new Map();
  for (const t of sorted) { const g = groupOf(t); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
  const order = [...groups.keys()].sort((a, b) => (a === b ? 0 : a === '0-9' ? -1 : b === '0-9' ? 1 : a === '#' ? 1 : b === '#' ? -1 : a < b ? -1 : 1));
  const gid = (g) => 'g-' + (g === '#' ? 'other' : g.toLowerCase());
  const label = (g) => (g === '#' ? 'Other' : g);
  const item = (t) => `<li>${t.hasPage ? `<a href="/games/${esc(t.slug)}/">${esc(t.title)}</a>` : `<span>${esc(t.title)}</span>`} ${chip(clamp(t.best))}</li>`;
  const crumbItems = [[SITE_NAME, '/'], ['Games', path]];
  const body = `${crumbs(crumbItems)}
<h1>PS5 games on PC: which ones run?</h1>
<p class="gp-date">As of <time datetime="${gamesUpdated}">${longDate(gamesUpdated)}</time>. ${fmt(titles.length)} games from the projects' own public compatibility lists.</p>
<p class="gp-intro">Each name shows the best step any project reaches with it. ${fmt(gamePages.length)} games have their own page with the full answer: open one to see where it runs and what to know before you try. Games that start nowhere are listed without a page. Ratings are reports from testers, not lab tests. To search by name, use the <a href="/#top">search box on the home page</a>.</p>
<nav aria-label="Jump to a letter"><ul class="az">${order.map((g) => `<li><a href="#${gid(g)}">${esc(label(g))}</a></li>`).join('')}</ul></nav>
${order.map((g) => `<h2 id="${gid(g)}">${esc(label(g))}</h2>\n<ul class="glinks">\n${groups.get(g).map(item).join('\n')}\n</ul>`).join('\n')}
<h2>More</h2>
<ul class="gp-pills">
${projects.map((p) => `<li><a href="/projects/${esc(p.id)}/">${esc(p.name)}: status and game list</a></li>`).join('\n')}
<li><a href="/">PS5 Watcher home page</a></li>
</ul>`;
  const description = `${fmt(titles.length)} PS5 games from the emulators' and port tool's own compatibility lists, A to Z: which start, which are playable, which run smoothly on PC. Updated ${longDate(gamesUpdated)}.`;
  const ldBlocks = [{
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'CollectionPage', '@id': canonical + '#webpage', url: canonical, name: 'PS5 games on PC: which ones run?', inLanguage: 'en', dateModified: gamesUpdated, isPartOf: { '@id': url('/') + '#website' }, breadcrumb: { '@id': canonical + '#breadcrumb' } },
      { ...crumbLd(crumbItems), '@id': canonical + '#breadcrumb' }
    ]
  }];
  return { path, html: pageHtml({ title: `PS5 games on PC: which ones run? A to Z list | ${SITE_NAME}`, description, canonical, ogTitle: 'PS5 games on PC: which ones run?', ldBlocks, body }), lastmod: gamesUpdated };
}

// ---------- project pages ----------
function techValue(it) {
  const u = it.unit ? (it.unit === '%' ? '%' : ' ' + it.unit) : '';
  if (typeof it.value === 'number') return typeof it.total === 'number' ? `${fmt(it.value)} of ${fmt(it.total)}${u}` : fmt(it.value) + u;
  return String(it.value) + (typeof it.total === 'number' ? ` of ${fmt(it.total)}` : '') + u;
}

function projectPage(p) {
  const path = `/projects/${p.id}/`;
  const canonical = url(path);
  const kindWord = p.kind === 'port-tool' ? 'port tool' : 'emulator';
  const lv = clamp(p.level);
  const gh = officialGithub(p);
  const rows = rowsByProject.get(p.id) || [];
  const h1 = `${p.name}: PS5 ${kindWord} status and game list`;
  const title = `${h1} | ${SITE_NAME}`;
  const description = trim(`${p.name} is a PS5 ${kindWord} for PC at step ${lv + 1} of 6 (${levelName(lv)}). ${p.status_text || p.tagline || ''}`, 300);
  const crumbItems = [[SITE_NAME, '/'], [p.name, path]];
  const st = p.stats;

  const statTiles = st ? [['tested', 'games tested'], ['in_game', 'reach in-game'], ['playable', 'playable'], ['smooth', 'smooth (60 fps)']].filter(([k]) => typeof st[k] === 'number')
    .map(([k, l]) => `<li class="tile"><span class="tile-num mono">${fmt(st[k])}</span><span class="tile-label">${esc(l)}</span></li>`).join('\n') : '';

  const groups = new Map();
  for (const r of rows) { const l = clamp(r.level); if (!groups.has(l)) groups.set(l, []); groups.get(l).push(r); }
  const gameList = [...groups.keys()].sort((a, b) => b - a).map((l) => {
    const list = groups.get(l).slice().sort((a, b) => cmpTitle(a.title, b.title));
    const items = list.map((r) => {
      const t = byTitle.get(r.title);
      const head = t && t.hasPage ? `<a href="/games/${esc(t.slug)}/">${esc(r.title)}</a>` : `<span>${esc(r.title)}</span>`;
      return `<li>${head}${r.fps ? ` <span class="gp-sub-inline mono">${esc(r.fps)} fps</span>` : ''}</li>`;
    }).join('\n');
    const lead = l === 0 ? 'Nothing yet: these do not start' : levelName(l);
    return `<h3>${esc(lead)} <span class="gp-sub-inline">(${plural(list.length, 'game')})</span></h3>\n<ul class="glinks">\n${items}\n</ul>`;
  }).join('\n');
  const compat = (p.official_links || []).find((l) => /compatib/i.test(l.label || '') && isHttps(l.url));
  const facts = [p.platforms && p.platforms.length ? `Runs on: ${esc(p.platforms.join(', '))}` : '', p.license ? `Licence: ${esc(p.license)}` : '', p.started ? `Started: ${esc(p.started)}` : ''].filter(Boolean).join(' · ');

  const body = `${crumbs(crumbItems)}
<h1>${esc(h1)}</h1>
<p class="gp-intro">${esc(p.tagline)}</p>
<p class="gp-date">Facts as of <time datetime="${dataUpdated}">${longDate(dataUpdated)}</time>. For GitHub activity, stars and the newest code change, see <a href="/#${esc(p.id)}">${esc(p.name)} live on the home page</a>.</p>
<h2>Where it is now</h2>
<div class="verdict gp-verdict" data-vl="${lv}"><p class="v-main">Step ${lv + 1} of 6: ${esc(levelName(lv))}</p></div>
<p>${esc(p.status_text)}</p>
<p class="gp-sub-block">${esc((LADDER.find((s) => s.level === lv) || {}).plain || '')}</p>
${p.watch_out ? `<div class="safe-card"><h3>Watch out</h3><p>${esc(p.watch_out)}</p></div>` : ''}
<h2>How it works</h2>
<p>${esc(p.how_it_works)}</p>
${facts ? `<p class="gp-sub-block">${facts}</p>` : ''}
${st ? `<h2>Games tested</h2>
<ul class="gp-stats">
${statTiles}
</ul>
<p class="gp-sub-block">As of ${timeEl(st.as_of)}${isHttps(st.source) ? `. ${ext(st.source, `Source: ${esc(host(st.source))}`)}` : ''}</p>` : ''}
<h2>Official links</h2>
<ul class="gp-pills">
${(p.official_links || []).filter((l) => isHttps(l.url)).map((l) => `<li>${ext(l.url, `${esc(l.label)}${srOnly('for ' + p.name)}`)}</li>`).join('\n')}
</ul>
${(p.milestones || []).length ? `<h2>Milestones</h2>
<ul class="gp-timeline">
${p.milestones.map((m) => `<li>${timeEl(m.date)} ${esc(m.text)}${isHttps(m.source) ? ` ${ext(m.source, `Source: ${esc(host(m.source))}`)}` : ''}</li>`).join('\n')}
</ul>` : ''}
${(p.tech || []).length ? `<h2>Technical details</h2>
<p class="gp-intro">Figures the project itself publishes, not our estimates.</p>
<dl class="gp-tech">
${p.tech.map((it) => `<div><dt>${esc(it.label)}</dt><dd><strong>${esc(techValue(it))}</strong> ${esc(it.plain)} <span class="gp-sub-inline">As of ${shortDate(it.as_of)}.${isHttps(it.source) ? ' ' + ext(it.source, `Source: ${esc(host(it.source))}`) : ''}</span></dd></div>`).join('\n')}
</dl>` : ''}
<h2>Games on its list</h2>
${rows.length ? `<p class="gp-intro">${plural(rows.length, 'game')} from ${esc(p.name)}'s own public compatibility list${compat ? ` (${ext(compat.url, `${esc(compat.label)}${srOnly('for ' + p.name)}`)})` : ''}, best step first. Names with a link have their own page. Ratings are reports from testers.</p>
${gameList}` : `<p class="gp-intro">${esc(p.name)} has no games on any public compatibility list yet.</p>`}
<h2>Before you try anything</h2>
${beforeList(p)}
<h2>More</h2>
<ul class="gp-pills">
${ranked.filter((x) => x.id !== p.id).map((x) => `<li><a href="/projects/${esc(x.id)}/">${esc(x.name)}: status and game list</a></li>`).join('\n')}
<li><a href="/games/">All games, A to Z</a></li>
<li><a href="/">PS5 Watcher home page</a></li>
</ul>`;

  const app = { '@type': 'SoftwareApplication', name: p.name, description: p.tagline, applicationCategory: p.kind === 'port-tool' ? 'DeveloperApplication' : 'Emulator', operatingSystem: (p.platforms || []).join(', ') || undefined, url: gh || undefined, sameAs: (p.official_links || []).filter((l) => isHttps(l.url)).map((l) => l.url) };
  const ldBlocks = [{
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', '@id': canonical + '#webpage', url: canonical, name: h1, inLanguage: 'en', dateModified: dataUpdated, isPartOf: { '@id': url('/') + '#website' }, breadcrumb: { '@id': canonical + '#breadcrumb' }, mainEntity: { '@id': canonical + '#app' } },
      { ...app, '@id': canonical + '#app' },
      { ...crumbLd(crumbItems), '@id': canonical + '#breadcrumb' }
    ]
  }];
  const lastmod = maxDate([st && st.as_of, ...(p.milestones || []).map((m) => m.date), ...(p.tech || []).map((x) => x.as_of), ...rows.map((r) => r.date)]) || dataUpdated;
  return { path, html: pageHtml({ title, description, canonical, ogTitle: h1, ldBlocks, body }), lastmod };
}

// ---------- the home page, pre-filled ----------
function homePage() {
  let html = indexHtml;
  const missing = [];
  const fill = (id, inner) => { const r = replaceInner(html, id, inner); if (r == null) missing.push(id); else html = r; };
  const hl = projectsData.headline;
  const lead = ranked[0];

  // build-time stamps in the structured data
  html = html.replace(/"dateModified": "\d{4}-\d{2}-\d{2}"/g, `"dateModified": "${dataUpdated}"`);

  fill('updated', `Updated ${longDate(dataUpdated)}`);
  fill('hero-q', esc(hl.question || 'Can you play PS5 games on a PC yet?'));
  fill('hero-a', esc(hl.answer || ''));
  fill('hero-detail', esc(hl.detail || ''));
  const pct = typeof hl.overall_progress === 'number' ? Math.min(100, Math.max(0, hl.overall_progress)) : null;
  if (pct !== null) {
    fill('progress-num', String(pct));
    html = html.replace('id="progress" role="progressbar"', `id="progress" role="progressbar" aria-valuenow="${pct}" aria-valuetext="${pct} percent"`);
  }
  fill('progress-expl', esc(hl.progress_explainer || ''));
  fill('cnt-start', fmt(counters.start));
  fill('cnt-play', fmt(counters.play));
  fill('cnt-smooth', fmt(counters.smooth));
  fill('counter-total', esc(`Out of ${fmt(counters.total)} games we track. A game counts once, at the best step any project reaches with it.`));
  fill('short-date', longDate(projectsData.updated));
  fill('how-count-extra', esc(gamesData.source_note || ''));

  // "Right now" box (same text the page writes; its cover and logo images come with the script)
  const fact = (main, subText, accent) => esc(main) + (accent ? ` · <span class="accent">${esc(accent)}</span>` : '') + (subText ? `<span class="sub">${esc(subText)}</span>` : '');
  if (lead) fill('now-lead', fact(lead.name, `Step ${clamp(lead.level) + 1} of 6`, levelName(clamp(lead.level))));
  let bestRow = null;
  const score = (g) => g.level * 4 + (art[g.title] ? 2 : 0) + (g.fps ? 1 : 0);
  for (const t of titles) for (const g of t.rows) if (!bestRow || score(g) > score(bestRow)) bestRow = g;
  if (bestRow) fill('now-game', fact(bestRow.title, `${gameStep(clamp(bestRow.level))} on ${pName(bestRow.project)}${bestRow.fps ? ', about ' + bestRow.fps + ' fps' : ''}`));
  const newest = firmware.latest_firmware && firmware.latest_firmware.version ? 'Newest PS5 software: ' + firmware.latest_firmware.version : '';
  fill('now-jb', firmFull ? fact('Fully hacked: ' + firmFull.firmware, newest) : fact('No full hack is public', newest));

  // the race: a plain list for readers without scripts (the script swaps it for the full rows)
  fill('race-body', `<ol class="plist" aria-label="Projects, furthest first">\n${ranked.map((p) => {
    const l = clamp(p.level);
    return `<li class="pitem"><h3><a href="/projects/${esc(p.id)}/">${esc(p.name)}</a></h3><p class="pmeta">${chip(l, levelName(l))} <span class="muted">Step ${l + 1} of 6 · ${p.kind === 'port-tool' ? 'port tool' : 'emulator'}</span></p><p>${esc(p.status_text)}</p><p><a href="/projects/${esc(p.id)}/">${esc(p.name)}: status and full game list</a></p></li>`;
  }).join('\n')}\n</ol>`);

  // the six steps (same markup as the script)
  fill('ladder-body', LADDER.map((s) => {
    const here = projects.filter((x) => clamp(x.level) === s.level).map((x) => x.name);
    return `<li class="rung" data-level="${s.level}"><span class="rung-bar" aria-hidden="true"></span><div class="rung-num">Step ${s.level + 1} of 6</div><div class="rung-name">${esc(s.name)}</div><p class="rung-plain">${esc(s.plain)}</p>${here.length ? `<p class="rung-here">Right now: ${esc(here.join(', '))}</p>` : ''}</li>`;
  }).join(''));

  // most promising games, linking to their pages
  const promising = titles.filter((t) => t.hasPage).sort((a, b) => (b.best - a.best) || ((art[b.title] ? 1 : 0) - (art[a.title] ? 1 : 0)) || (b.rows.length - a.rows.length) || cmpTitle(a.title, b.title)).slice(0, 12);
  fill('games-body', `<h3 class="gh">Most promising games</h3>\n<p class="pnl-count">Searching across ${fmt(counters.total)} games from every project. Here are the ones that get furthest today.</p>\n<ul class="glinks">\n${promising.map((t) => `<li><a href="/games/${esc(t.slug)}/">${esc(t.title)}</a> ${chip(clamp(t.best))}</li>`).join('\n')}\n</ul>\n<p><a href="/games/">See every game, A to Z</a></p>`);

  // jailbreak watch (same markup as the script)
  const JB = { full: ['Full', 'Game backups can run'], partial: ['Partial', 'Some access, no backups'], none: ['Nothing public', 'No public hack'], claimed: ['Claimed', 'Announced, not proven or released'] };
  const lf = firmware.latest_firmware;
  let lfMeta = '';
  if (lf && lf.version) {
    const rel = lf.date ? 'Released ' + usDate(lf.date) : '';
    const src = isHttps(lf.source) ? ext(lf.source, 'source') : '';
    lfMeta = esc(rel) + (rel && src ? ' · ' : '') + src;
  }
  fill('jb-body', `<div class="jb-top"><p class="jb-explain">${esc(firmware.explainer || '')}</p>${lf && lf.version ? `<div class="jb-latest"><span class="label">Newest PS5 software</span><strong class="jb-ver mono">${esc(lf.version)}</strong><span class="small">${lfMeta}</span></div>` : ''}</div>${firmware.summary ? `<p class="jb-summary">${esc(firmware.summary)}</p>` : ''}<ol class="timeline" aria-label="PS5 software versions, newest first">${firmware.entries.map((e) => {
    const key = JB[e.status] ? e.status : 'none';
    const s = JB[key];
    const bits = [e.exploit ? 'Exploit: ' + e.exploit : '', e.date ? usDate(e.date) : ''].filter(Boolean);
    const meta = esc(bits.join(' · ')) + (isHttps(e.source) ? (bits.length ? ' · ' : '') + ext(e.source, 'source') : '');
    return `<li class="tl-item" data-st="${key}"><div class="tl-card"><div class="tl-head"><h3 class="tl-fw mono">${esc(e.firmware)}</h3><span class="badge" title="${esc(s[1])}">${esc(s[0])}</span>${e.confirmed === false ? '<span class="badge unc">Unconfirmed</span>' : ''}</div><p class="tl-state">${esc(s[1])}</p>${e.plain ? `<p class="tl-plain">${esc(e.plain)}</p>` : ''}${meta ? `<p class="tl-meta">${meta}</p>` : ''}</div></li>`;
  }).join('')}</ol>`);

  // news: the six newest (the script adds its "show all" button)
  const TAGS = { milestone: 'Milestone', release: 'New release', jailbreak: 'Jailbreak', warning: 'Warning', industry: 'Industry' };
  const items = news.items.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6);
  fill('news-body', `<ul class="ncards">${items.map((it) => {
    const p = it.project ? pById.get(it.project) : null;
    return `<li class="ncard"><div class="n-top"><span class="tag" data-tag="${esc(it.tag || '')}">${esc(TAGS[it.tag] || 'News')}</span>${p ? `<span class="pchip2"><span>${esc(p.name)}</span></span>` : ''}${it.date ? `<span class="n-date">${usDate(it.date)}</span>` : ''}</div><h3>${esc(it.title)}</h3>${it.summary ? `<p class="n-sum">${esc(it.summary)}</p>` : ''}${isHttps(it.source_url) ? `<a class="n-read" href="${esc(it.source_url)}" rel="noopener noreferrer">Read at ${esc(it.source_name || 'the source')}</a>` : ''}</li>`;
  }).join('')}</ul>`);

  // footer (the script writes the same thing, plus the page links below stay)
  html = html.replace(footerMatch[0], () => FOOTER);

  if (missing.length) warn(`site/index.html has no element with id: ${missing.join(', ')}. Those spots were not pre-filled.`);
  return html;
}

// ---------- sitemap and llms-full.txt ----------
function sitemap(entries) {
  const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map((e) => `  <url>\n    <loc>${x(url(e.path))}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n  </url>`).join('\n')}\n</urlset>\n`;
}

function llmsFull() {
  const hl = projectsData.headline;
  const shortM = /<p class="about-short"><strong>In short:<\/strong>\s*([\s\S]*?)<\/p>/.exec(indexHtml);
  const inShort = shortM ? stripTags(shortM[1].replace(/<span id="short-date">[^<]*<\/span>/, longDate(projectsData.updated))).replace(/\s+/g, ' ').trim() : `${hl.answer} ${hl.detail}`;
  const L = [];
  const push = (...a) => L.push(...a);
  const cr = site.creator || {};
  push(`# ${SITE_NAME}: full status, ${longDate(dataUpdated)}`, '',
    `> ${SITE_NAME} (${BASE}/) is a free, fan-made, open-source tracker of every way to play PS5 games on a PC, in plain English. Every fact has a source link. It is not affiliated with Sony Interactive Entertainment or any project listed, and it never hosts or links game files, firmware, keys or emulator download sites. The short version is ${BASE}/llms.txt. This file is the long one, rebuilt from the data files at each update.`, '',
    '## In short', '', inShort, '',
    '## The answer today', '',
    `- Question: ${hl.question}`,
    `- Answer: ${hl.answer} ${hl.detail}`,
    `- Overall progress: ${hl.overall_progress}%. ${hl.progress_explainer}`,
    `- Games we track: ${fmt(counters.total)} (each game counts once, at the best step any project reaches). Reach a title screen or further: ${fmt(counters.start)}. Playable or better: ${fmt(counters.play)}. Smooth (60 fps): ${fmt(counters.smooth)}.`,
    `- Where the game ratings come from: ${gamesData.source_note}`, '',
    '## The six steps', '',
    ...LADDER.map((s) => `- Step ${s.level + 1} of 6, ${s.name}: ${s.plain}`), '',
    '## Projects', '');
  for (const p of ranked) {
    const l = clamp(p.level);
    push(`### ${p.name} (${p.kind === 'port-tool' ? 'port tool' : 'emulator'})`, '',
      `- Step: ${l + 1} of 6, ${levelName(l)}`,
      `- Status: ${p.status_text}`,
      `- About: ${p.tagline}`,
      `- How it works: ${p.how_it_works}`);
    if (p.platforms && p.platforms.length) push(`- Runs on: ${p.platforms.join(', ')}`);
    if (p.license || p.started) push(`- Licence: ${p.license || 'unknown'}. Started: ${p.started || 'unknown'}.`);
    if (p.stats) {
      const s = p.stats;
      push(`- Games tested: ${[['tested', 'tested'], ['in_game', 'reach in-game'], ['playable', 'playable'], ['smooth', 'smooth']].filter(([k]) => typeof s[k] === 'number').map(([k, w]) => `${fmt(s[k])} ${w}`).join(', ')} (as of ${longDate(s.as_of)}; source: ${s.source})`);
    } else push('- Games tested: no public compatibility list yet.');
    push(`- Official links: ${(p.official_links || []).filter((x) => isHttps(x.url)).map((x) => `${x.label}: ${x.url}`).join('; ') || 'none confirmed'}`);
    if (p.watch_out) push(`- Warning: ${p.watch_out}`);
    for (const m of (p.milestones || []).slice(0, 3)) push(`- ${longDate(m.date)}: ${m.text} (${m.source})`);
    push(`- Page with the full game list: ${url('/projects/' + p.id + '/')}`, '');
  }
  push('## PS5 jailbreak status by firmware', '', firmware.explainer, '',
    `Summary: ${firmware.summary}`);
  if (firmware.latest_firmware) push(`Newest PS5 system software: ${firmware.latest_firmware.version}${firmware.latest_firmware.date ? ' (' + longDate(firmware.latest_firmware.date) + ')' : ''}. Source: ${firmware.latest_firmware.source}`);
  push('');
  for (const e of firmware.entries) {
    push(`- Firmware ${e.firmware}: ${e.status || 'none'}${e.confirmed === false ? ', unconfirmed' : ''}. ${e.plain} (${longDate(e.date)}; source: ${e.source})`);
  }
  push('', '## Latest news', '');
  for (const it of news.items.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 20)) {
    push(`- ${longDate(it.date)}: ${it.title.replace(/[.!?]+$/, '')}. ${it.summary || ''} (${it.source_name || 'source'}: ${it.source_url})`);
  }
  push('', '## Pages and data', '',
    `- Every game, A to Z, one page per notable game: ${url('/games/')}`,
    `- Home page with live GitHub numbers: ${url('/')}`,
    ...ranked.map((p) => `- ${p.name}: ${url('/projects/' + p.id + '/')}`),
    `- Data files (CC BY 4.0): ${['projects', 'games', 'firmware', 'news', 'github'].map((n) => `${BASE}/data/${n}.json`).join(', ')}`,
    `- Source code and data: ${site.repo_url}`,
    `- Built by ${cr.name || 'the author'} (${cr.github || ''}) at ${cr.studio_name || ''} (${cr.studio_url || ''}).`, '');
  return L.join('\n').replace(/\n{3,}/g, '\n\n');
}

// ---------- write everything ----------
rmSync(OUT, { recursive: true, force: true });
cpSync(SRC, OUT, { recursive: true });

let written = 0;
const write = (rel, text) => {
  const file = join(OUT, ...rel.split('/').filter(Boolean));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  written++;
};
// URL path (percent-encoded slug) to the folder name on disk (decoded: the web server decodes the address before it looks)
const diskPath = (p) => p.split('/').map((s) => { try { return decodeURIComponent(s); } catch { return s; } }).join('/');
const writePage = (page) => write(diskPath(page.path) + 'index.html', page.html);

const sitemapEntries = [];
write('index.html', homePage());
sitemapEntries.push({ path: '/', lastmod: dataUpdated });

const gi = gamesIndexPage();
writePage(gi);
sitemapEntries.push({ path: gi.path, lastmod: gi.lastmod });
for (const p of projects) {
  const pg = projectPage(p);
  writePage(pg);
  sitemapEntries.push({ path: pg.path, lastmod: pg.lastmod });
}
for (const t of gamePages) {
  const pg = gamePage(t);
  writePage(pg);
  sitemapEntries.push({ path: pg.path, lastmod: pg.lastmod });
}
write('sitemap.xml', sitemap(sitemapEntries));
write('llms-full.txt', llmsFull());

// ---------- 404 page (Netlify serves /404.html for any unknown path) ----------
write('404.html', pageHtml({
  title: 'Page not found | PS5 Watcher',
  description: 'This page does not exist on PS5 Watcher. Search a game or browse every PS5 game we track.',
  canonical: url('/'),
  ldBlocks: [],
  body: `<h1>That page isn’t here</h1>
<p class="gp-lead">It may have moved, or the link has a typo.</p>
<ul class="gp-list">
<li><a href="/">Go to the home page</a> and use “Can I play it on PC?” to search a game</li>
<li><a href="/games/">Browse every PS5 game we track, A to Z</a></li>
<li>Projects: <a href="/projects/sharpemu/">SharpEmu</a>, <a href="/projects/kytyps5/">KytyPS5</a>, <a href="/projects/anyps5/">AnyPS5</a>, <a href="/projects/rpcsx/">RPCSX</a></li>
</ul>
<p>Looking for a download? We never link game files, firmware or emulator downloads, only each project’s official pages. <a href="/#safe">How to stay safe</a>.</p>`,
}).replace(/<meta name="robots" content="[^"]*">/, '<meta name="robots" content="noindex">').replace(/<link rel="canonical"[^>]*>\n?/, ''));

// ---------- cache busting ----------
// Stamp the stylesheet and script links in every built page with a hash of the file, so a deploy
// never pairs new HTML with a browser's cached old CSS/JS (asset names are not hashed).
{
  const stamp = {};
  for (const f of ['assets/css/site.css', 'assets/js/app.js']) {
    stamp[f] = createHash('sha256').update(readFileSync(join(OUT, f))).digest('hex').slice(0, 10);
  }
  const re = /(["'])(\/?)(assets\/css\/site\.css|assets\/js\/app\.js)\1/g;
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const f = join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.html')) {
        const html = readFileSync(f, 'utf8');
        const out = html.replace(re, (m, q, slash, a) => `${q}${slash}${a}?v=${stamp[a]}${q}`);
        if (out !== html) writeFileSync(f, out);
      }
    }
  };
  walk(OUT);
}

// ---------- report ----------
const secs = ((Date.now() - T0) / 1000).toFixed(2);
console.log(`Built ${relative(ROOT, OUT) || OUT}${sep}: ${gamePages.length} game pages, ${projects.length} project pages, /games/ index, home page pre-filled, ${sitemapEntries.length} sitemap URLs, llms-full.txt (${written} files written) in ${secs}s`);
if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):`);
  for (const w of warnings) console.log('  WARN  ' + w);
}
