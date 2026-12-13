#!/usr/bin/env node
// PS5 Watcher scout: reads each repo listed in site/data/projects.json from
// GitHub's public API and writes site/data/github.json (see DATA-CONTRACT.md).
// No dependencies; needs Node 20+ (built-in fetch).
//
// Usage: node scout/scout.mjs [--projects <path>] [--out <path>] [--dry-run]
// Env:   GITHUB_TOKEN (optional) raises the rate limit from 60 to 1000+/hour.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const API = 'https://api.github.com';
const WEEKS = 12; // weekly_commits length
const RETRY_WAIT_MS = 3000; // wait before re-asking GitHub for stats it was still computing

// ---------- pure helpers (exported for tests) ----------

/**
 * Commit numbers from GitHub's /stats/participation answer (`all` = 52 weekly totals, oldest first).
 * Returns null if the answer has no usable `all` array (GitHub still computing, empty repo).
 */
export function sliceParticipation(body) {
  const all = body?.all;
  if (!Array.isArray(all) || all.length < 4) return null;
  const weekly = all.slice(-WEEKS);
  while (weekly.length < WEEKS) weekly.unshift(0); // repo younger than 12 weeks
  return {
    commits_7d: weekly[WEEKS - 1],
    commits_30d: weekly.slice(-4).reduce((a, b) => a + b, 0), // last 4 weeks
    weekly_commits: weekly,
  };
}

/** First non-draft release (prereleases count) in the API's order, shaped for the contract; else null. */
export function pickRelease(releases) {
  const r = (releases || []).find((x) => x && !x.draft);
  if (!r) return null;
  return { tag: r.tag_name ?? null, name: r.name || r.tag_name || null, date: r.published_at || r.created_at || null, url: r.html_url ?? null };
}

/** The newest commit (first of a per_page=1 list) as the contract's last_commit, or null. */
export function toLastCommit(commits) {
  const c = commits?.[0];
  if (!c) return null;
  return {
    date: c.commit?.committer?.date ?? null,
    message: (c.commit?.message || '').split('\n')[0].trim(),
    url: c.html_url ?? null,
  };
}

/** The entry for a repo that could not be read. */
export function errorEntry(message) {
  return {
    ok: false,
    error: String(message).slice(0, 200),
    url: null,
    stars: null,
    forks: null,
    open_issues: null,
    pushed_at: null,
    last_commit: null,
    commits_7d: null,
    commits_30d: null,
    weekly_commits: null,
    avatar_url: null,
    latest_release: null,
  };
}

/** Structural equality for JSON values (key order does not matter). */
export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
}

/** Unique non-null repo strings from a parsed projects.json, in order of appearance. */
export function collectRepos(projectsJson) {
  const out = [];
  for (const p of projectsJson?.projects ?? []) {
    if (typeof p?.repo === 'string' && p.repo.trim() && !out.includes(p.repo)) out.push(p.repo);
  }
  return out;
}

/** Copy of a repos object with keys sorted, so file diffs stay small. */
export function sortRepos(repos) {
  return Object.fromEntries(Object.keys(repos).sort().map((k) => [k, repos[k]]));
}

// ---------- GitHub access ----------

/** Error carrying a flag for rate limiting, so the caller can stop early and say so. */
export class GitHubError extends Error {
  constructor(message, { rateLimited = false } = {}) {
    super(message);
    this.rateLimited = rateLimited;
  }
}

/** Makes a `get(urlOrPath)` that sends the standard headers and tracks request count and rate limit. Resolves to `{ status, json }`. */
export function createClient({ token, fetchImpl = fetch } = {}) {
  const state = { requests: 0, remaining: null, limit: null, reset: null };
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'ps5watcher-scout',
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  async function get(urlOrPath) {
    const url = urlOrPath.startsWith('http') ? urlOrPath : API + urlOrPath;
    state.requests++;
    let res;
    try {
      res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(20000) });
    } catch (e) {
      throw new GitHubError(e?.name === 'TimeoutError' ? 'request timed out' : `network error: ${e?.message ?? e}`);
    }
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining !== null) {
      state.remaining = Number(remaining);
      state.limit = Number(res.headers.get('x-ratelimit-limit'));
      state.reset = Number(res.headers.get('x-ratelimit-reset'));
    }
    if (!res.ok) {
      const limited = (res.status === 403 || res.status === 429) && (remaining === '0' || res.headers.has('retry-after'));
      if (limited) {
        const when = state.reset ? ` (resets ${new Date(state.reset * 1000).toISOString()})` : '';
        throw new GitHubError(`GitHub rate limit reached${when}`, { rateLimited: true });
      }
      const text = res.status === 404 ? 'repo not found (404)' : `GitHub answered ${res.status}`;
      const err = new GitHubError(text);
      err.status = res.status;
      throw err;
    }
    // 202 ("still computing") and some empty answers have no JSON body.
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, json };
  }

  return { get, state };
}

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Weekly commit totals from /stats/participation. GitHub answers 202 while it computes them:
 * retry once after a short wait, then fall back to `previous` (the last run's entry for this repo)
 * or nulls. Not an error.
 */
async function fetchParticipation(client, slug, { previous, sleep, log }) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await client.get(`/repos/${slug}/stats/participation`);
    const stats = res.status === 200 ? sliceParticipation(res.json) : null;
    if (stats) return stats;
    if (attempt === 0) await sleep(RETRY_WAIT_MS);
  }
  const old = Array.isArray(previous?.weekly_commits) ? previous : null;
  log(`  note: ${slug} weekly totals not ready (GitHub still computing); ${old ? 'kept the previous values' : 'left empty'}`);
  return {
    commits_7d: old?.commits_7d ?? null,
    commits_30d: old?.commits_30d ?? null,
    weekly_commits: old?.weekly_commits ?? null,
  };
}

/**
 * Read one repo (4 requests) and return its full contract entry; throws GitHubError on failure.
 * opts: previous (this repo's entry from the existing file), sleep, log (injectable for tests).
 */
export async function scoutRepo(client, slug, opts = {}) {
  const { previous = null, sleep = sleepMs, log = console.log } = opts;
  const { json: repo } = await client.get(`/repos/${slug}`);
  const branch = encodeURIComponent(repo.default_branch);

  const stats = await fetchParticipation(client, slug, { previous, sleep, log });

  let newest = null;
  try {
    newest = (await client.get(`/repos/${slug}/commits?sha=${branch}&per_page=1`)).json;
  } catch (e) {
    if (e.status !== 409) throw e; // 409 = empty repository
  }

  const { json: releases } = await client.get(`/repos/${slug}/releases?per_page=5`);

  return {
    ok: true,
    error: null,
    url: repo.html_url,
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    open_issues: repo.open_issues_count,
    pushed_at: repo.pushed_at,
    last_commit: toLastCommit(newest),
    ...stats,
    avatar_url: repo.owner?.avatar_url ?? null,
    latest_release: pickRelease(releases),
  };
}

// ---------- CLI ----------

function parseArgs(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const args = {
    projects: resolve(root, 'site/data/projects.json'),
    out: resolve(root, 'site/data/github.json'),
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--projects' || a === '--out') {
      if (!argv[i + 1]) throw new Error(`${a} needs a path`);
      args[a.slice(2)] = resolve(argv[++i]);
    } else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

async function readJsonIfExists(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return null; // missing or unreadable: treat as no previous data
  }
}

function age(dateStr, now) {
  const h = (now.getTime() - new Date(dateStr).getTime()) / 3600000;
  return h < 48 ? `${Math.round(h)}h ago` : `${Math.round(h / 24)}d ago`;
}

function summaryLine(slug, e, now) {
  if (!e.ok) return `  ${slug}: FAILED - ${e.error}`;
  const last = e.last_commit ? age(e.last_commit.date, now) : 'none';
  const rel = e.latest_release ? e.latest_release.tag : 'none';
  return `  ${slug}: ${e.stars} stars, ${e.commits_7d ?? '?'} commits/7d, ${e.commits_30d ?? '?'}/4wk, last commit ${last}, release ${rel}`;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const projects = await readJsonIfExists(args.projects);
  if (!projects) {
    console.error(`Cannot read projects file: ${args.projects}`);
    return 1;
  }
  const slugs = collectRepos(projects);
  const client = createClient({ token: process.env.GITHUB_TOKEN });
  const now = new Date();
  const existing = await readJsonIfExists(args.out); // for "no change" and for stats GitHub is still computing
  const repos = {};
  let rateLimited = false;

  console.log(`Scouting ${slugs.length} repo(s)${process.env.GITHUB_TOKEN ? ' (authenticated)' : ' (unauthenticated)'}`);
  for (const slug of slugs) {
    if (rateLimited) {
      repos[slug] = errorEntry('skipped: GitHub rate limit reached');
    } else {
      try {
        repos[slug] = await scoutRepo(client, slug, { previous: existing?.repos?.[slug] });
      } catch (e) {
        if (e.rateLimited) rateLimited = true;
        repos[slug] = errorEntry(e.message);
      }
    }
    console.log(summaryLine(slug, repos[slug], now));
  }
  const { remaining, limit, requests } = client.state;
  console.log(`Requests used: ${requests}. Rate limit remaining: ${remaining ?? 'unknown'}${limit ? ` of ${limit}` : ''}.`);

  const okCount = Object.values(repos).filter((r) => r.ok).length;
  if (slugs.length > 0 && okCount === 0) {
    console.error(rateLimited ? 'Every repo failed: GitHub rate limit reached. Existing file left untouched.' : 'Every repo failed. Existing file left untouched.');
    return 1;
  }

  const sorted = sortRepos(repos);
  if (existing && deepEqual(existing.repos, sorted)) {
    console.log('no change');
    return 0;
  }
  const output = { generated_at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'), repos: sorted };
  const text = JSON.stringify(output, null, 2) + '\n';
  if (args.dryRun) {
    process.stdout.write(text);
    return 0;
  }
  await mkdir(dirname(args.out), { recursive: true });
  await writeFile(args.out, text);
  console.log(`Wrote ${args.out}`);
  return 0;
}

// Run only when executed directly, not when imported by the tests.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => {
      process.exitCode = code; // not process.exit(), so piped stdout is flushed
    },
    (e) => {
      console.error(e?.message ?? e);
      process.exitCode = 1;
    },
  );
}
