# PS5 Watcher: log

## Open items

1. **Ask Abhishek, then publish:** create the public repo `abhishekpawan/ps5watcher` (README with credits, LICENSE MIT + data CC BY 4.0), first commit and push; Netlify site + `netlify.toml`; point `ps5watcher.com` at Netlify (DNS in TheGridServers) + SPF `-all`/DMARC reject (domain sends no mail).
2. **v1.1 pre-rendered pages** (`tools/build-pages.mjs`): home numbers in the HTML, one page per project and per notable game, sitemap, `llms-full.txt`; Netlify build command; daily rebuild hook. See PLAN.md "Being found".
3. **At publish:** Search Console + Bing Webmaster Tools + Cloudflare Web Analytics (CSP host), 1200×630 share image `site/assets/img/og.png` (marketing studio `thumbnail` skill), keyboard tab-through and `prefers-reduced-motion` pass, a Core Web Vitals run on the live URL.
4. Confirm auto-renew is on for ps5watcher.com in Cloudflare (not visible from RDAP).
5. FAQ edits must change both the visible FAQ and its FAQPage JSON-LD in `site/index.html` (same strings).
6. Weekly content pass: news, firmware, the dated "In short" sentence in `index.html`, game lists (refreshed by hand for now; automating the three official list imports is a later option).
7. Launch round through the marketing studio (`marketing-onboard` first).

## 2026-12-13

- Idea started from https://portwatch-vi.xyz/ (GTA VI PC-port tracker): same format for PS5-on-PC. Session held in `D:\TheGrid\AI-POCs`, then moved here as its own project.
- Decided: name **PS5 Watcher**; scope = every PS5-on-PC project (SharpEmu, KytyPS5, AnyPS5, RPCSX, ...) + jailbreak watch; Netlify; public open-source repo on `abhishekpawan`; static site, no build step; data loaded live from GitHub raw so bot updates need no redeploy. Purpose: get Abhishek, his GitHub and Novarex Studios in front of the public.
- Quick search found no existing plain-English tracker across all projects (SharpEmu has its own compatibility list only).
- Created: `CLAUDE.md`, `PLAN.md`, `DATA-CONTRACT.md`, `docs/RESEARCH.md`, `site/data/site.json`, `.gitignore`; `git init` (branch `main`, nothing committed, no remote yet).
- **v1 built (phase 1), same day.** Orchestrated three Sonnet agents (research, scout, page) in parallel on disjoint files; every diff reviewed.
  - **Data:** `projects.json` 4 projects (SharpEmu L4, AnyPS5 L4, KytyPS5 L3, RPCSX L1, inactive; Prosperismo left out: no credible source). Official repos verified: `sharpemu/sharpemu`, `boykopovar/AnyPS5`, `KytyPS5/KytyPS5` (same repo id as the `Nmzik/KytyPS5` Tom's Hardware linked), `RPCSX/rpcsx`. `games.json` 1,020 rows from the three official lists (SharpEmu 145, KytyPS5 542, AnyPS5 333 after dropping ~150 homebrew apps), Steam art for 522 titles; `firmware.json` 6 entries (full up to 13.60; 14.20-14.40 claims unconfirmed); `news.json` 16 items; per-project `tech` figures from the projects' own pages. Overall progress 2% (79 playable of half of 9,648 PS5 games). `tools/check-data.mjs` validates the contract: 0 errors, 7 known warnings.
  - **Contract changes:** `games.art` (Steam app ids), `projects[].tech`, github `avatar_url`; weekly counts now from GitHub's `/stats/participation` (owner: listing commits was overkill; AnyPS5 merges 3,000+ commits a week), `contributors_30d` dropped.
  - **Scout:** 4 requests per repo, 15 tests pass, workflow every 3 h on GitHub-hosted runners, commits only `github.json`. Ran for real once (token from gh): SharpEmu 6,765★, KytyPS5 13,121★, AnyPS5 63,915★, RPCSX 2,048★.
  - **Page:** two first looks rejected by Abhishek ("watch station", then "calmer"); approved third: console-inspired white shell + dark core, violet accent, structure taken from portwatch's glanceable layout (not its style). Expandable projects with every game (step bar, filters, search, covers), technical-details fold, global game search, jailbreak timeline, news, stay safe, FAQ, About; light one-off animations. On-page SEO and AI-search: titles, JSON-LD (WebSite, Person, Organization, Dataset, FAQPage), `robots.txt` (AI crawlers allowed), `sitemap.xml`, `llms.txt`. CSS+JS 82 KB.
  - **Checks:** desktop and 375 px with real data, no overflow, no console errors; 1,607 links checked: one broken source fixed (Transport Fever 2), the rest fail only for `ps5watcher.com` (no DNS yet) and KytyPS5's list (JS app, 404 to scripts). Facts spot-checked at source: Relapse up to 13.60, 14.20 foothold, 14.22 dump claim, 14.40 release date, Sony ending disc production, the malware article (fake repos posing as AnyPS5 and KytyPS5), GTA V Playable on SharpEmu (45-60 fps, one report), AnyPS5 20,634/40,086 functions. Not verifiable from here: the Yahoo/GamesRadar 14.40 jailbreak article (403; entry already unconfirmed).
  - **Decisions:** domain **ps5watcher.com** bought by Abhishek at Cloudflare Registrar (recorded in TheGridServers); SEO/AIO/GEO plan and pre-rendering instead of Next.js (same HTML for crawlers, no framework); measurement = Search Console + Bing + Cloudflare Web Analytics, not Google Analytics.
  - Nothing committed in this repo yet (no remote); nothing deployed.

