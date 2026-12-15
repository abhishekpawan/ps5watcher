# PS5 Watcher: data contract

The site is static. `site/index.html` loads these JSON files from `site/data/` with `fetch()` and renders everything from them. Two writers fill them:

- **Editorial files** (`projects.json`, `games.json`, `firmware.json`, `news.json`): written by hand/research. Every fact carries a `source` URL. Plain English, written for people who are not programmers.
- **Bot file** (`github.json`): written only by `scout/scout.mjs` from GitHub's public API.

All dates are ISO `YYYY-MM-DD` (or full ISO timestamps where noted). Missing values are `null`, never omitted. UTF-8, 2-space indent.

## Where the page loads data from

The site is hosted on Netlify, the code is a public GitHub repo. So that bot updates go live without a Netlify redeploy, `app.js` loads every data file first from `site.json` → `data_live_base` + file name (raw GitHub URL of `site/data/` on `main`), and falls back to the local `data/<file>` if that fails or `data_live_base` is `null`. `site.json` itself is always loaded locally.

## `site/data/site.json` (site settings, hand-edited)

```json
{
  "site_name": "PS5 Watcher",
  "site_url": null,
  "data_live_base": "https://raw.githubusercontent.com/abhishekpawan/ps5watcher/main/site/data/",
  "repo_url": "https://github.com/abhishekpawan/ps5watcher",
  "creator": {
    "name": "Abhishek",
    "role": "Built by",
    "github": "https://github.com/abhishekpawan",
    "studio_name": "Novarex Studios",
    "studio_url": "https://novarexstudios.com"
  },
  "license_code": "MIT",
  "license_data": "CC BY 4.0"
}
```

## The ladder (shared scale, levels 0 to 5)

Defined once in `projects.json` → `ladder`, used by projects and games:

| level | name | plain meaning |
|---|---|---|
| 0 | Started | Code exists; nothing runs yet. |
| 1 | Boots | The PS5 system software or menus start. No games. |
| 2 | Starts games | Games reach a logo or title screen. |
| 3 | In-game | You can move around in a game, with bad glitches or very low speed. |
| 4 | Playable | Games can be played through, with some issues. |
| 5 | Smooth | Plays well at 60 fps on a normal gaming PC. |

## `site/data/projects.json`

```json
{
  "updated": "2026-12-13",
  "headline": {
    "question": "Can you play PS5 games on a PC yet?",
    "answer": "Barely.",
    "detail": "One or two sentences, plain English, why.",
    "overall_progress": 12,
    "progress_explainer": "100% means most PS5 games play well on a mid-range gaming PC. How we got this number, one sentence."
  },
  "ladder": [ { "level": 0, "name": "Started", "plain": "..." } ],
  "projects": [
    {
      "id": "sharpemu",
      "name": "SharpEmu",
      "kind": "emulator",
      "tagline": "One plain line.",
      "how_it_works": "2-3 plain sentences.",
      "repo": "owner/name",
      "official_links": [ { "label": "GitHub", "url": "https://..." } ],
      "level": 4,
      "status_text": "One plain sentence on where it is now.",
      "platforms": ["Windows", "Linux"],
      "license": "GPL-2.0",
      "started": "2025",
      "stats": { "tested": 55, "in_game": 12, "playable": 7, "smooth": 6, "as_of": "2026-09-25", "source": "https://..." },
      "milestones": [ { "date": "2026-07-15", "text": "Plain sentence.", "source": "https://..." } ],
      "watch_out": "Optional plain warning (e.g. fake copies spreading malware), or null.",
      "tech": [
        { "label": "GPU shader instructions translated", "value": 512, "total": 512, "unit": null, "plain": "How much of the PS5 graphics chip's instruction set it understands.", "as_of": "2026-10-10", "source": "https://..." }
      ],
      "active": true
    }
  ]
}
```

- `kind`: `"emulator"` (pretends to be a PS5) or `"port-tool"` (converts the game itself to run on PC).
- `repo`: `"owner/name"` of the **official** GitHub repo, or `null` if none is confirmed. The scout reads this list.
- `stats` fields may be `null`; `stats` itself may be `null`.
- `milestones`: newest first.
- `tech` (added 2026-12-13): technical progress figures the project itself publishes (README, official site, official compatibility/progress pages), for technical readers. `value` a number or a short string (e.g. `"Vulkan"`); `total` a number or `null` (with a total the page shows a meter); `unit` e.g. `"%"` or `null`; `plain` one plain sentence on what it means; `as_of` and `source` required. Only figures the project states; never estimates of our own. Empty array `[]` when there are none.

## `site/data/games.json`

```json
{
  "updated": "2026-12-13",
  "source_note": "Where the compatibility data comes from, one plain sentence.",
  "games": [
    { "title": "Demon's Souls", "project": "sharpemu", "level": 3, "fps": null, "notes": "Reaches character creation.", "date": "2026-08-20", "source": "https://..." }
  ],
  "art": {
    "Hollow Knight: Voidheart Edition": { "steam_appid": 367520, "source": "https://store.steampowered.com/app/367520/" }
  }
}
```

One row per game × project. `project` is a `projects[].id`. `fps` is a string like `"60"` or `"~30"`, or `null`.

- `art` (added 2026-12-13): optional cover art per game, keyed by the exact `title`. `steam_appid` is the game's own Steam store app id (a number), verified on its store page (`source`), only for games actually sold on Steam. Titles without an entry get a plain initials tile on the page. The page loads the official Steam header image from Steam's CDN; we never copy game art into the repo.
- `art[title].image` (added 2026-12-14, optional): Steam's own header image URL for that app, copied from the store API's `header_image` (`https://store.steampowered.com/api/appdetails?appids=<id>`) without its `?t=` query. Must start with `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/<steam_appid>/`. Set it only when the old address `https://cdn.cloudflare.steamstatic.com/steam/apps/<steam_appid>/header.jpg` does not load (newer Steam apps keep their art under a hashed folder); the page and the build use `image` when present, else the old address.
- **IGDB covers** (added 2026-12-14) for games not sold on Steam. An `art` entry is either a Steam entry (above) or an IGDB entry, never both:
  `"Ghost of Yōtei": { "igdb_image_id": "co9abc", "igdb_game_id": 123456, "source": "https://www.igdb.com/games/<igdb slug>" }`
  - `igdb_image_id`: the game's cover `image_id` from the IGDB API (lowercase letters and digits only). The page and the build load `https://images.igdb.com/igdb/image/upload/t_cover_big/<igdb_image_id>.jpg` (264×374, portrait; `t_cover_big_2x` for sharp screens).
  - `igdb_game_id`: the IGDB game id (positive integer). `source`: that game's IGDB page (`https://www.igdb.com/games/<slug>`), so every cover has a path back to its source.
  - Only for an exact match: the game is on PS5 in IGDB, and its name (or one of its IGDB alternative names) is the same title after the page's `norm()`. Steam stays first: never add an IGDB entry for a title that has a Steam one.
  - Written by `tools/igdb-covers.mjs` (needs `IGDB_CLIENT_ID` / `IGDB_CLIENT_SECRET` in the gitignored `.env`). Rerun it in the weekly content pass: IGDB removes replaced images after 30 days.
  - Licence: IGDB ids and every cover image belong to IGDB and the games' publishers. They are **not** part of this repo's CC BY 4.0 data licence. The page credits "Cover art: Steam and IGDB.com" in the footer (IGDB asks for a visible credit in a fixed place).

- `aliases` (added 2026-12-15): optional top-level object, keyed by the exact `title` of a game, listing other names people type for it, for search only: `"aliases": { "Grand Theft Auto V": ["GTA 5", "GTAV"] }`. Short names and spellings (GTA, FF7, RE4, Spiderman), never invented ones. Every key must be an existing `title`. The page matches aliases like titles; the build writes them on the game's page. Not facts, no `source` needed. The page also folds Roman numerals to digits (V = 5, VII = 7; I, V and X only after the first word) and ignores the word "and", so "Ratchet and Clank" and "Hades 2" match without aliases.

## `site/data/firmware.json` (jailbreak watch)

```json
{
  "updated": "2026-12-13",
  "explainer": "Plain: what a jailbreak is, why it matters for PC play (games must be copied off a hacked PS5).",
  "latest_firmware": { "version": "14.40", "date": "2026-12-03", "source": "https://..." },
  "summary": "One or two plain sentences on the state today.",
  "entries": [
    { "firmware": "up to 12.00", "status": "full", "exploit": "Name", "date": "2026-09-10", "plain": "Plain sentence.", "confirmed": true, "source": "https://..." }
  ]
}
```

- `status`: `"full"` (backups can run), `"partial"` (some access, no backups), `"none"` (nothing public), `"claimed"` (announced, not proven or released).
- `confirmed`: `false` when only one outlet reports it.
- `entries`: newest firmware first.

## `site/data/news.json`

```json
{
  "updated": "2026-12-13",
  "items": [
    { "date": "2026-12-05", "title": "Plain headline", "summary": "1-2 plain sentences.", "project": "sharpemu", "tag": "milestone", "source_name": "Tom's Hardware", "source_url": "https://..." }
  ]
}
```

- `tag`: `"milestone"`, `"release"`, `"jailbreak"`, `"warning"`, `"industry"`.
- `project`: a `projects[].id` or `null`. Newest first.

## `site/data/github.json` (bot only)

```json
{
  "generated_at": "2026-12-13T10:00:00Z",
  "repos": {
    "owner/name": {
      "ok": true,
      "error": null,
      "url": "https://github.com/owner/name",
      "stars": 15000,
      "forks": 600,
      "open_issues": 120,
      "pushed_at": "2026-12-12T21:14:00Z",
      "last_commit": { "date": "2026-12-12T21:14:00Z", "message": "first line only", "url": "https://github.com/..." },
      "commits_7d": 34,
      "commits_30d": 140,
      "weekly_commits": [0, 3, 12, 8, 20, 15, 9, 30, 22, 18, 25, 34],
      "avatar_url": "https://avatars.githubusercontent.com/u/123456?v=4",
      "latest_release": { "tag": "v0.1.1", "name": "...", "date": "2026-10-01T00:00:00Z", "url": "https://..." }
    }
  }
}
```

- `weekly_commits`: the last 12 weeks, oldest first, from GitHub's own weekly totals (`/stats/participation`, default branch); the final entry is the most recent week. `commits_7d` = the final entry; `commits_30d` = the sum of the last 4 entries (shown as "last 4 weeks"). If GitHub is still computing the totals (HTTP 202), the scout keeps the previous run's values for these three fields.
- On failure for one repo: `"ok": false`, `"error": "short text"`, other fields `null`; the other repos still write.
- `latest_release` may be `null`.
- `avatar_url` (added 2026-12-13): the repo owner's GitHub avatar (`owner.avatar_url`), shown as the project's logo; `null` on failure.
