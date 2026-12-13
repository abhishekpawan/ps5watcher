# Scout

The bot behind `site/data/github.json`. It reads every non-null `repo` in `site/data/projects.json`, asks GitHub's public API about it, and writes stars, forks, open issues, the owner's avatar, the last commit, weekly commit totals for the last 12 weeks and the latest release. The format is defined in `DATA-CONTRACT.md`.

No dependencies. Needs Node 20 or newer.

## Run

```
node scout/scout.mjs                      # reads site/data/projects.json, writes site/data/github.json
node scout/scout.mjs --dry-run            # print the JSON, write nothing
node scout/scout.mjs --projects <file> --out <file>   # use other paths
node --test scout/scout.test.mjs           # unit tests (no network)
```

Set `GITHUB_TOKEN` to send an authenticated request (the Action does this automatically).

## What it does and does not do

- Per repo, 4 requests: the repo itself (stars, forks, issues, avatar, default branch), `/stats/participation` (GitHub's own weekly commit totals), the newest commit on the default branch, and the latest releases. It never lists commits, so busy repos cost the same as quiet ones.
- `weekly_commits` are the last 12 weekly totals, oldest first. `commits_7d` is the final entry, `commits_30d` the sum of the last 4 entries (the site calls it "last 4 weeks"). GitHub weeks start on Sunday, so the final entry is the current, partly finished week.
- GitHub sometimes answers 202 ("still computing") for the weekly totals. The scout waits 3 seconds and asks once more. If it is still not ready, it keeps the previous run's three values for that repo (or null if there are none) and prints a note. That is not an error.
- Repos are keyed exactly as written in `projects.json`; only repos listed there are written.
- One repo failing (renamed, deleted, network) gives `ok: false` with an `error` text and null fields. The others still write.
- If every repo fails (for example the rate limit is hit), the existing file is left alone and the exit code is 1.
- If nothing changed compared with the existing file, it prints `no change` and does not touch the file (so `generated_at` stays and no commit happens).

## Rate limits

About 4 requests per repo, so a dozen repos is roughly 50 requests. GitHub allows 60 per hour without a token and 1,000 per hour inside an Action with `GITHUB_TOKEN`. When the limit is hit, the run says so and shows when it resets.

## Schedule

`.github/workflows/scout.yml` runs the tests and the bot every 3 hours on GitHub-hosted runners, then commits `site/data/github.json` only if it changed. It can also be started by hand from the Actions tab. Never point it at self-hosted runners.
