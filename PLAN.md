# PS5 Watcher: plan

## The idea in one line

"Can you play PS5 games on a PC yet?" answered honestly, kept fresh automatically, and explained so anyone gets it. Every project in one place, not just one repo.

## Success looks like

- A first-time visitor understands within 10 seconds where PS5-on-PC stands.
- The numbers update by themselves (GitHub activity every few hours); news and status are reviewed by hand at least weekly.
- People share it when news breaks (Reddit, X, Discord), which brings visitors to Abhishek's GitHub and Novarex Studios.
- It is never wrong in a way that embarrasses him: every claim sourced, nothing pirated linked.

## Pages and sections (v1 = one long page)

1. **Hero:** the question, a one-word answer ("Barely."), one plain sentence, overall progress bar with what 100% means, three counters (games that start / playable / smooth at 60 fps), "last updated".
2. **The race:** one card per project: name, emulator or port tool, its spot on the ladder (Started → Boots → Starts games → In-game → Playable → Smooth), a plain status line, GitHub stars and a 12-week activity sparkline, last commit ("3 hours ago"), latest release, official links only.
3. **The ladder explained:** what each step means, in one line each.
4. **Game list:** search a game and see how far each project gets with it.
5. **Jailbreak watch:** which PS5 firmware is hacked, partly hacked, claimed or safe; why it matters (games must be dumped from a hacked console); latest firmware.
6. **What changed:** plain-English news, newest first, each linking to the original article.
7. **Stay safe:** official links only; the fake-repo malware warning; no game or firmware downloads anywhere.
8. **FAQ / explainers:** what emulation is, why it takes years, emulator vs port tool, is it legal, "will GTA 6 run?", "will it run on my PC?".
9. **Footer:** built by Abhishek (GitHub) · Novarex Studios · open source (repo link) · data licence · disclaimer · data file links.

Later pages: per-project pages, per-game pages (good for search traffic), an FPS estimator, alerts (email/Telegram/RSS), weekly "what changed" written from commits by Abhishek's local Qwen (D:\TheGrid\AI-POCs) and reviewed before publishing.

## Being found: SEO, AI answers (AIO/GEO) (owner request 2026-12-13)

Goal: rank and be cited for "can you play PS5 games on PC", "PS5 emulator (progress/compatibility)", "PS5 PC port", "AnyPS5 / SharpEmu / KytyPS5 / RPCSX", "PS5 jailbreak <firmware>", "<game> PS5 emulator". Realistic: a project's own name will stay led by its repo/site and big outlets; the questions and comparisons are winnable, and the space is full of fake "download PS5 emulator" sites a credible, sourced page can beat.

1. **On-page (v1, page agent):** keyword-aware title, description, H1/H2s; intro, FAQ, "In short" dated summary and "About this tracker" written into the HTML (not only JS); JSON-LD (WebSite, Person + Organization, FAQPage, Dataset with CC BY licence, dateModified); Open Graph/Twitter tags + 1200×630 share image (made at publish with the marketing studio's `thumbnail` skill); stable anchors per project; robots.txt (AI crawlers allowed by name), sitemap.xml, `llms.txt`; fast and no layout shift.
2. **Pre-rendered pages (v1.1, right after v1):** most AI crawlers and link previews do not run JavaScript, so a dependency-free script (`tools/build-pages.mjs`, no framework, nothing to install) writes the current numbers into the home page and generates one page per project (`/anyps5/`, `/sharpemu/`, ...) and per notable game (`/games/<slug>/`, PS5 games people search for, level ≥2), plus `sitemap.xml` and an `llms-full.txt` with today's state. Netlify runs it at each deploy (replaces "no build step"); live numbers still refresh by JS. A daily rebuild (scheduled GitHub Action calling a Netlify build hook, secret in the repo) keeps the pre-rendered numbers fresh; `netlify.toml` then skips builds for commits touching only `github.json`.
3. **At launch:** own domain preferred for ranking (but a domain containing "PS5" uses Sony's trademark: small takedown risk, decide with Abhishek); Google Search Console + Bing Webmaster Tools (DNS verification is IT work, recorded in TheGridServers), submit the sitemap, IndexNow for Bing/Copilot; backlinks from the repo README, novarexstudios.com and the launch posts.
4. **Measure (at publish, each account/DNS step after Abhishek's yes):** Google Search Console (domain property, verified by a DNS TXT record in Cloudflare; submit the sitemap; shows queries, clicks, position, indexing) and Bing Webmaster Tools (import from Search Console; also feeds Copilot/ChatGPT search). Visitors: **Cloudflare Web Analytics** (free, no cookies so no consent banner, one small script; add its host to the CSP; shows visitors, referrers such as Reddit/X/Google, countries, devices, page speed). Not Google Analytics (cookies + banner, heavy, sends visitor data to Google). In-page events (which project people open, searches) later only if needed, via PostHog in cookieless mode.
5. **Keep it up:** weekly content pass keeps the dated summary, FAQ and news fresh (freshness matters for AI answers); watch Search Console queries to add game pages people search for.

## Phases

1. **v1 build** — DONE 2026-12-13 (agents in parallel, contract already fixed in `DATA-CONTRACT.md`):
   - Research agent (Sonnet, web): fills `projects.json`, `games.json`, `firmware.json`, `news.json` from primary sources and reputable outlets, starting from `docs/RESEARCH.md`. Verifies official repo names.
   - Scout agent (Sonnet): `scout/scout.mjs` + `.github/workflows/scout.yml` (cron every 3 h, GitHub-hosted, commits `github.json` only when it changed). Optional `GITHUB_TOKEN`.
   - Page agent (Sonnet): `site/index.html`, `site/assets/css/site.css`, `site/assets/js/app.js`, built against sample data that matches the contract. Own visual identity (dark "mission control" mood is a starting idea, not decided), mobile first, accessible, fast, no framework.
2. **Review and polish** — DONE 2026-12-13, in the main session: read diffs, run the scout once, open the page locally (desktop and phone width), check every link, fact-check a sample of claims.
3. **Publish** — DONE 2026-12-13 (live at https://ps5watcher.com; daily rebuild hook still open): v1.1 pre-rendered pages (see "Being found"), create the public repo, push, connect Netlify, set the domain, add the README (with credits), LICENSE files, `netlify.toml` (build command `node tools/build-pages.mjs`, cache headers; skip builds that only touch `site/data/github.json`), Search Console + Bing Webmaster Tools + Cloudflare Web Analytics, share image.
4. **Launch** (next): marketing studio round (Reddit r/emulation / r/PS5, X, LinkedIn, Show HN), timed with the next big emulator or jailbreak headline.
5. **Keep it alive:** weekly news/status pass; later features above.

## Decisions taken (2026-12-13)

- Name: **PS5 Watcher** (not "AnyPS5 Watcher": that would read as AnyPS5's official site, and the scope is every project).
- Scope: all PS5-on-PC routes + jailbreak watch, not one repo.
- Hosting Netlify; public open-source repo on `abhishekpawan`; MIT code, CC BY 4.0 data.
- Static site, no build step; data loaded live from GitHub raw with local fallback.
- **Address: `ps5watcher.com`** (bought 2026-12-13 at Cloudflare Registrar, at cost, auto-renew). Chosen over a novarexstudios.com subdomain or path (long, little borrowed authority) and over .xyz/.site (spam reputation hurts trust). Accepted risk: "PS5" is Sony's mark; use is descriptive, non-commercial, with the disclaimer. Novarex credit stays in the footer, About and structured data.
- **Look:** "console shell + dark core" (light hero with soft curves, dark data core, violet accent), approved 2026-12-13 after two rejected first looks.

## Decisions still open (ask Abhishek)

- **Creator display:** name as shown on the site ("Abhishek" for now in `site.json`), photo or not, links (GitHub, X, LinkedIn?).
- **Money:** none in v1 (no ads, no affiliate). Revisit later (GitHub Sponsors / Ko-fi link is the light option).

## Costs (checked 2026-12-13)

Only recurring cost: the ps5watcher.com renewal (Cloudflare Registrar, about $10-11/yr). Netlify (Legacy Free, no card), GitHub Actions (public repo), Cloudflare DNS and Web Analytics, Search Console and Bing are free. Keep it that way: no payment card on the Netlify team unless upgrading on purpose; the scout's `github.json` commits skip Netlify builds.

