# PS5 Watcher: notes for Claude

A free, public, open-source website that tracks **every way of playing PS5 games on a PC** (emulators like SharpEmu, KytyPS5, RPCSX; the AnyPS5 port tool; the jailbreak scene that makes game dumps possible) and explains it **in plain English for normal people**. Inspired by https://portwatch-vi.xyz/ (GTA VI PC-port tracker).

**Why it exists:** a clear, honest answer while interest in PS5 emulation is high, and a public showcase for its creator (GitHub `abhishekpawan`) and Novarex Studios. Credit and links to him are part of the product, not an afterthought.

## Read first, in this order

1. `PLAN.md`: scope, pages, phases, decisions taken and decisions still open.
2. `ops/log.md`: what was done and decided, by date. **"Open items" at its top is the to-do list.**
3. `DATA-CONTRACT.md`: the JSON files the page renders from. **The contract between every part: change it first, then the code.**
4. `docs/RESEARCH.md`: what we know about each project and the jailbreak state as of 2026-12-13, with sources.

## How we work here (Abhishek's usual pattern; global rules in `~/.claude/CLAUDE.md`)

- **The main session is the orchestrator.** It owns the plan, `DATA-CONTRACT.md`, every brief, the review of every diff, the checks, and every outward step (creating the GitHub repo, pushes, Netlify and DNS settings, anything with money). It asks Abhishek about judgement calls.
- **Sonnet 5.5 subagents write the code, the data research and the copy** from self-contained briefs; **Haiku 5.5 only runs scripted or read-only work** (running the scout, link checks, searches). Always pass `model` explicitly.
- **Parallel agents own disjoint files**, named in each brief. Natural split: (a) research → `site/data/{projects,games,firmware,news}.json`; (b) the bot → `scout/` + `.github/workflows/`; (c) the page → `site/index.html`, `site/assets/`.
- Small jobs (a few edits, one command) stay inline.
- Agents never commit, push, deploy or change settings; they report decisions they made alone.

## Content rules (the site's credibility is the product)

- **Every fact has a source URL** in the data. A claim from one outlet only is marked unconfirmed (`confirmed: false`) and shown that way.
- **Plain English.** Explain any technical word the first time, or don't use it. Short sentences. The reader is a gamer, not a programmer.
- **Never link or host** firmware, BIOS, keys, game files or dumps, or any "download the PS5 emulator" site. Link only to official repos (`docs/RESEARCH.md` lists them). Fake AnyPS5/KytyPS5 repos have spread password-stealing malware: the site warns about this.
- **No Sony or PlayStation logos, fonts or look.** Name "PS5" only as a description. Footer: fan-made, not affiliated with or endorsed by Sony Interactive Entertainment or any project listed.
- No hype we can't back: "boots" is not "playable".

## Tech (decided 2026-12-13)

- **Static site, no framework:** plain HTML, CSS and JavaScript in `site/` (deploy root). Fast, free, easy for anyone to contribute to. For search and AI crawlers (most don't run JS), a dependency-free `tools/build-pages.mjs` pre-renders pages from the data at each Netlify deploy (decided 2026-12-13, see PLAN.md "Being found").
- **Hosting: Netlify** (Abhishek's choice). **Code: public GitHub repo** `abhishekpawan/ps5watcher` (public since 2026-12-13). Licence: code MIT, data CC BY 4.0.
- **Data loads live from the repo** (`site.json` → `data_live_base`, raw GitHub URL) with a local fallback, so bot updates appear without a Netlify redeploy (Netlify's free plan limits deploys; check its current allowance before relying on it).
- **The scout** (`scout/scout.mjs`, Node, no dependencies) reads GitHub's public API for each repo in `projects.json` and writes `site/data/github.json`. It runs as a scheduled GitHub Action on **GitHub-hosted runners** (free for public repos). Never self-hosted runners.
- Node 26 is installed on this PC. `gh` is signed in as `abhishekpawan`.

## Where things are decided elsewhere

- **DNS, domains, Cloudflare** (`ps5watcher.com`, Cloudflare Registrar and DNS) are IT work: do and record them in the owner's private IT workspace (`D:\TheGrid\TheGridServers`, read its `CLAUDE.md`).
- **Launch posts** (Reddit, X, LinkedIn, Hacker News): the marketing studio `D:\TheGrid\MarketingStudio` (`marketing-writer`, `community-post`, `linkedin-post`, `thumbnail`). Connect this product with `marketing-onboard` when it is close to launch.

## End of every session

One dated entry in `ops/log.md` (what changed, decisions, numbers) and update "Open items". Update `PLAN.md` if scope or a decision changed. Commit and push once the GitHub repo exists.
