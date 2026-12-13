import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sliceParticipation,
  pickRelease,
  toLastCommit,
  errorEntry,
  deepEqual,
  collectRepos,
  sortRepos,
  createClient,
  scoutRepo,
} from './scout.mjs';

const noSleep = async () => {};
const quiet = () => {};

test('sliceParticipation: last 12 weeks, last week, sum of last 4', () => {
  const all = Array.from({ length: 52 }, (_, i) => i); // 0..51
  const s = sliceParticipation({ all, owner: [] });
  assert.deepEqual(s.weekly_commits, [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51]);
  assert.equal(s.commits_7d, 51);
  assert.equal(s.commits_30d, 48 + 49 + 50 + 51);
});

test('sliceParticipation: short history is left-padded, unusable bodies give null', () => {
  const s = sliceParticipation({ all: [1, 2, 3, 4, 5] });
  assert.deepEqual(s.weekly_commits, [0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5]);
  assert.equal(s.commits_30d, 2 + 3 + 4 + 5);
  assert.equal(sliceParticipation(null), null);
  assert.equal(sliceParticipation({}), null);
  assert.equal(sliceParticipation({ all: [] }), null);
});

test('pickRelease: skips drafts, keeps prereleases', () => {
  const rel = pickRelease([
    { draft: true, tag_name: 'v9', html_url: 'u9', published_at: null },
    { draft: false, prerelease: true, tag_name: 'nightly-1', name: '', published_at: '2026-12-01T00:00:00Z', html_url: 'u1' },
    { draft: false, tag_name: 'v1', name: 'One', published_at: '2026-11-01T00:00:00Z', html_url: 'u0' },
  ]);
  assert.deepEqual(rel, { tag: 'nightly-1', name: 'nightly-1', date: '2026-12-01T00:00:00Z', url: 'u1' });
  assert.equal(pickRelease([]), null);
  assert.equal(pickRelease([{ draft: true }]), null);
  assert.equal(pickRelease(undefined), null);
});

test('toLastCommit: committer date, first line only, null when empty', () => {
  const c = { html_url: 'cu', commit: { message: 'subject\n\nbody', committer: { date: '2026-12-12T21:14:00Z' }, author: { date: '1999-01-01T00:00:00Z' } } };
  assert.deepEqual(toLastCommit([c]), { date: '2026-12-12T21:14:00Z', message: 'subject', url: 'cu' });
  assert.equal(toLastCommit([]), null);
  assert.equal(toLastCommit(null), null);
});

test('errorEntry has the contract shape with nulls and no contributors field', () => {
  const e = errorEntry('repo not found (404)');
  assert.equal(e.ok, false);
  assert.equal(e.error, 'repo not found (404)');
  for (const k of ['url', 'stars', 'forks', 'open_issues', 'pushed_at', 'last_commit', 'commits_7d', 'commits_30d', 'weekly_commits', 'avatar_url', 'latest_release']) {
    assert.equal(e[k], null, k);
  }
  assert.equal(Object.keys(e).length, 13);
  assert.ok(!('contributors_30d' in e));
});

test('deepEqual: "no change" detection ignores key order', () => {
  const a = { 'o/r': { ok: true, weekly_commits: [1, 2], last_commit: { date: 'd' }, latest_release: null } };
  const b = { 'o/r': { latest_release: null, last_commit: { date: 'd' }, weekly_commits: [1, 2], ok: true } };
  assert.ok(deepEqual(a, b));
  assert.ok(!deepEqual(a, { 'o/r': { ...b['o/r'], weekly_commits: [1, 3] } }));
  assert.ok(!deepEqual(a, {}));
  assert.ok(!deepEqual(a, { 'o/r': { ...b['o/r'], extra: 1 } }));
  assert.ok(!deepEqual([1], { 0: 1 }));
  assert.ok(!deepEqual(null, {}));
});

test('collectRepos: non-null strings, deduped, exact casing kept', () => {
  const repos = collectRepos({ projects: [{ repo: 'RPCSX/rpcsx' }, { repo: null }, { repo: 'RPCSX/rpcsx' }, {}, { repo: 'a/B' }] });
  assert.deepEqual(repos, ['RPCSX/rpcsx', 'a/B']);
  assert.deepEqual(collectRepos({}), []);
});

test('sortRepos orders keys', () => {
  assert.deepEqual(Object.keys(sortRepos({ b: 1, a: 2, c: 3 })), ['a', 'b', 'c']);
});

// ---- scoutRepo with a fake fetch (no network) ----

const REPO = {
  html_url: 'https://github.com/o/r',
  stargazers_count: 5,
  forks_count: 2,
  open_issues_count: 3,
  pushed_at: 'p',
  default_branch: 'dev',
  owner: { avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
};
const COMMIT = { html_url: 'cu', commit: { message: 'first\nsecond', committer: { date: '2026-12-12T00:00:00Z' } } };
const RELEASE = { draft: false, tag_name: 'v1', name: 'V1', published_at: '2026-12-01T00:00:00Z', html_url: 'ru' };

/** routes: [pathPart, status, body, headers?]; the first whose pathPart is in the URL answers. A route may be a function returning one. */
function fakeFetch(routes) {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    const path = url.replace('https://api.github.com', '');
    const hit = routes.find(([match]) => path.includes(match));
    const h = { 'x-ratelimit-remaining': '50', 'x-ratelimit-limit': '60' };
    if (!hit) return new Response('{}', { status: 404, headers: h });
    let [, status, body, headers] = hit;
    if (typeof body === 'function') body = body();
    return new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { ...h, ...headers } });
  };
  return { impl, calls };
}

const standardRoutes = (participation) => [
  ['/stats/participation', ...participation],
  ['/commits', 200, [COMMIT]],
  ['/releases', 200, [RELEASE]],
  ['/repos/o/r', 200, REPO],
];

test('scoutRepo: fills the contract in 4 requests, including avatar_url', async () => {
  const all = Array.from({ length: 52 }, (_, i) => i);
  const { impl, calls } = fakeFetch(standardRoutes([200, { all, owner: [] }]));
  const client = createClient({ fetchImpl: impl });
  const e = await scoutRepo(client, 'o/r', { sleep: noSleep, log: quiet });
  assert.deepEqual(e, {
    ok: true,
    error: null,
    url: 'https://github.com/o/r',
    stars: 5,
    forks: 2,
    open_issues: 3,
    pushed_at: 'p',
    last_commit: { date: '2026-12-12T00:00:00Z', message: 'first', url: 'cu' },
    commits_7d: 51,
    commits_30d: 198,
    weekly_commits: all.slice(-12),
    avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
    latest_release: { tag: 'v1', name: 'V1', date: '2026-12-01T00:00:00Z', url: 'ru' },
  });
  assert.equal(calls.length, 4);
  assert.ok(calls.some((u) => u.includes('/commits?sha=dev&per_page=1')));
  assert.equal(client.state.requests, 4);
});

test('scoutRepo: 202 then ready on the retry uses the retried numbers', async () => {
  const all = new Array(52).fill(2);
  const f = fakeFetch(standardRoutes([200, { all }]));
  let first = true;
  const wrapped = async (url, init) => {
    if (url.includes('/stats/participation') && first) {
      first = false;
      return new Response('', { status: 202 }); // still computing, empty body
    }
    return f.impl(url, init);
  };
  let slept = 0;
  const e = await scoutRepo(createClient({ fetchImpl: wrapped }), 'o/r', { sleep: async () => { slept++; }, log: quiet });
  assert.equal(slept, 1);
  assert.equal(e.commits_7d, 2);
  assert.equal(e.commits_30d, 8);
  assert.deepEqual(e.weekly_commits, new Array(12).fill(2));
});

test('scoutRepo: 202 twice reuses the previous entry values and logs a note, ok stays true', async () => {
  const { impl, calls } = fakeFetch(standardRoutes([202, {}]));
  const notes = [];
  const previous = { weekly_commits: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], commits_7d: 12, commits_30d: 42 };
  let slept = 0;
  const e = await scoutRepo(createClient({ fetchImpl: impl }), 'o/r', { previous, sleep: async () => { slept++; }, log: (m) => notes.push(m) });
  assert.equal(e.ok, true);
  assert.deepEqual(e.weekly_commits, previous.weekly_commits);
  assert.equal(e.commits_7d, 12);
  assert.equal(e.commits_30d, 42);
  assert.equal(e.stars, 5, 'the rest of the entry is fresh');
  assert.equal(slept, 1, 'waits once, retries once');
  assert.equal(calls.filter((u) => u.includes('participation')).length, 2);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /kept the previous values/);
});

test('scoutRepo: 202 twice without a previous entry gives nulls', async () => {
  const { impl } = fakeFetch(standardRoutes([202, {}]));
  const e = await scoutRepo(createClient({ fetchImpl: impl }), 'o/r', { previous: { weekly_commits: null }, sleep: noSleep, log: quiet });
  assert.equal(e.ok, true);
  assert.equal(e.weekly_commits, null);
  assert.equal(e.commits_7d, null);
  assert.equal(e.commits_30d, null);
});

test('scoutRepo: empty repository (409 on commits) gives last_commit null', async () => {
  const { impl } = fakeFetch([
    ['/stats/participation', 200, { all: new Array(52).fill(0) }],
    ['/commits', 409, { message: 'Git Repository is empty.' }],
    ['/releases', 200, []],
    ['/repos/o/r', 200, REPO],
  ]);
  const e = await scoutRepo(createClient({ fetchImpl: impl }), 'o/r', { sleep: noSleep, log: quiet });
  assert.equal(e.last_commit, null);
  assert.equal(e.latest_release, null);
  assert.equal(e.commits_30d, 0);
});

test('client: 404 gives a short error; rate limit is flagged', async () => {
  const c404 = createClient({ fetchImpl: fakeFetch([]).impl });
  await assert.rejects(() => scoutRepo(c404, 'x/y', { log: quiet }), (e) => e.message === 'repo not found (404)' && !e.rateLimited);

  const limited = fakeFetch([['/repos', 403, { message: 'rate limit' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }]]);
  await assert.rejects(() => scoutRepo(createClient({ fetchImpl: limited.impl }), 'x/y', { log: quiet }), (e) => e.rateLimited && /rate limit/.test(e.message));

  const retry = fakeFetch([['/repos', 429, {}, { 'retry-after': '60' }]]);
  await assert.rejects(() => scoutRepo(createClient({ fetchImpl: retry.impl }), 'x/y', { log: quiet }), (e) => e.rateLimited);
});

test('client: sends token and standard headers', async () => {
  let seen;
  const impl = async (url, init) => {
    seen = init.headers;
    return new Response('{}', { status: 200 });
  };
  await createClient({ token: 'tok', fetchImpl: impl }).get('/repos/o/r');
  assert.equal(seen.Authorization, 'Bearer tok');
  assert.equal(seen.Accept, 'application/vnd.github+json');
  assert.equal(seen['X-GitHub-Api-Version'], '2022-11-28');
  assert.equal(seen['User-Agent'], 'ps5watcher-scout');
  await createClient({ fetchImpl: impl }).get('/repos/o/r');
  assert.equal(seen.Authorization, undefined);
});
