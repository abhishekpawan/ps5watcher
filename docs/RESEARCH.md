# Research notes (verified 2026-12-13)

First pass (2026-12-13, quick web search) was rechecked the same day against primary sources: GitHub API (`gh api`), each project's own README, website and compatibility list, and outlet articles that were actually opened. **Numbers move fast: re-read the lists before quoting any count.** The data files in `site/data/` carry the sourced result; this file records how it was checked and what is still open.

## Reference site: portwatch-vi.xyz (what works there)

Not re-checked (design reference only).

- One plain question + one-word answer as the hero ("Does GTA VI run on PC yet? Not yet.").
- Progress bar with named steps and one benchmark anyone understands.
- A bot ("scout") refreshes `data/tracker.json` every 3 hours; the page renders client-side from it.
- Leaderboard of builds with filters; news rewritten in plain words linking to originals; methodology; FPS estimator; community test reports.
- Footer: fan-made disclaimer, "no leaked files hosted or linked", creator credit, public GitHub repo.

## Projects (verified)

| Project | Official repo | Evidence it is official | State on 2026-12-13 |
|---|---|---|---|
| **SharpEmu** | `sharpemu/sharpemu` (created 2026-03-11, GPL-2.0, ~6.8k stars) | Repo homepage field is `sharpemu.app`; README says "only sharpemu.app and the links in this repository are official"; Tom's Hardware (15 Jul) links it. **`par274/sharpemu` is NOT a fork: it redirects to `sharpemu/sharpemu`** (par274 is the top contributor, 480 commits; the repo moved into the org). `Zektopic/sharpemu` and `GACWR/sharpemu` are real forks (0 stars). | Own list (sharpemu.app/compatibility, no "last updated" date shown): 145 tested reports (142 Windows, 3 macOS, 0 Linux): 9 Nothing, 13 Boots, 6 Menus, 43 In-game, 74 Playable; 9,648 games tracked. Latest release v0.0.9-violet (4 Dec). Playable = "completable with minor or no issues" (project's own definition). Mostly small 2D/indie plus some bigger names (GTA V, Persona 5 Royal, Subnautica). Demon's Souls, Astro Bot, Ghost of Tsushima reach gameplay only at very low fps. |
| **KytyPS5** | `KytyPS5/KytyPS5` (created 2026-06-09, GPL-2.0, ~13.1k stars) | Same repo ID as `Nmzik/KytyPS5` (Tom's Hardware's July articles link `Nmzik/KytyPS5`, later ones link `KytyPS5/KytyPS5`); Nmzik is its top contributor (1,861 commits) and, per Tom's Hardware, the developer who revived Kyty; the org's website repo `kytyps5.github.io` is described as the official site; README links its Discord. Based on the old `InoriRus/Kyty` (created 2021-11, last push 2024-05, MIT). Forks (chenxiao07, nikosszzz, BryanKAdams, Supermedo, Coder787-source/KytyPlus and others) are not official. `kytywinps5/kytyps5-emulator` does not exist (404). | Own list: 543 games with reports; 347 "in game" on at least one OS, 73 main menu, 66 logo, 57 doesn't boot. Its scale tops out at "in game" (no "playable" tier). Windows and Linux supported, macOS experimental. Newest build 2026-12-04. |
| **AnyPS5** | `boykopovar/AnyPS5` (created 2026-08-03, GPL-2.0, ~63.9k stars) | Tom's Hardware (26 Sep and 10 Oct) links exactly this repo as the official page; repo homepage field is `anyps5.gg`, which carries the compatibility list; README links its Discord. **`AnyPS5/AnyPS5` returns 404 now** (the fake page, per Tom's Hardware's malware article). | Own list (anyps5.gg/compatibility): 560 listed, 487 tested, 10 Playable ("start to finish with minor issues"), 216 In-game, 80 Menus, 134 Presents, 40 Starts. Latest v0.1.6 (12 Dec). Version 0.1.0/0.1.1 went public 28 Sep. |
| **RPCSX** | `RPCSX/rpcsx` (created 2023-06-22, GPL-2.0, ~2k stars) | Org owns the RPCS3-derived code; website `rpcsx.github.io` and README Discord. | README: "experimental PlayStation 4 and PlayStation 5 emulator for Linux". Its USAGE doc starts the system software in Safe Mode and says normal mode is "not expected to produce graphics yet". Its wiki FAQ (`RPCSX/wiki`, faq.md, edited 2024-11-23) says: "booting VSH on PS4 and PS5 firmware work, Safemodes for both work. Booting games from VSH is a work in progress", which is the evidence for level 1 on a PS5 tracker. Last commit to `master` 2026-06-06; no release since 2023-11. |
| **Prosperismo** | not found | The only repo found (`medfa12/prosperismo-public`, "mirror", 4 stars) is not an official source; no reputable outlet opened describes it. | **Left out.** |

Safety: Tom's Hardware (29 Oct, via NordVPN's research) reports fake GitHub repos posing as AnyPS5 and KytyPS5 serving a ZIP with a password-stealing loader. TechPowerUp (30 Oct) says the same. Many look-alike "official" sites exist (names with `anyps5`, `kytyps5`, `sharpemu` on other domains): none is linked from the projects' own pages that we checked, so none is used.

## Full compatibility lists (second pass, 2026-12-13)

`games.json` now holds every entry of each project's own list, built once with a throwaway script (kept outside the repo) from: SharpEmu's rendered list page (145 reports), KytyPS5's published data feed `kytyps5.github.io/data/compat-index.json` (543 games), and AnyPS5's rendered list page `anyps5.gg/compatibility/` (560 entries). One row per game x project.

**Level mapping (same rule everywhere).** 0 = nothing runs or no picture yet; 2 = a logo, intro, loading screen or menu; 3 = reaches gameplay; 4 = marked playable by the list; 5 = only when a note says it runs at 60 fps with no issues listed (one game, Hollow Knight, on SharpEmu).
- SharpEmu: Nothing 0, Boots 2, Menus 2, Ingame 3, Playable 4 (Boots = "shows splash or intro output, no further").
- KytyPS5: Doesn't boot 0, Logo 2, Main menu 2, In game 3. Its scale has no playable step, so its best level is 3. Row = best result over Windows, Linux and macOS (ties go to Windows); `notes` lists each system's result. `date` = the latest report date in the feed; `source` = the report file in the site's repo (`kytyps5.github.io`).
- AnyPS5: Playable 4, Ingame 3, Menus 2, Presents (logos, loading screens or video) 2, Starts / First draw / Converts 0 (code runs but no picture yet). `source` = the game's page on anyps5.gg. The list's "Untested" and "Not converting" entries are not rows.
- Titles: trademark signs and curly apostrophes removed, " (PlayStation 5)" suffixes dropped, one spelling per game (SharpEmu's wins, else the mixed-case one), regional title IDs matched to the SharpEmu title. fps only where a note states it (SharpEmu notes; the other lists give none). Earlier hand-written text overrides on KytyPS5 rows (a tester calling a game "playable") were dropped so the level follows the list's own status.

**What differs from the lists' own totals**
- SharpEmu: matches (145 rows: 9 / 13 Boots / 6 Menus / 43 In-game / 74 Playable).
- KytyPS5: 542 rows, not 543: "GH5 Recomp", a community-made app (title ID PPSA99305, not a retail PS5 game), was left out. In-game: 347, same as the list.
- AnyPS5: 333 rows, not 487 tested. The list holds about 150 community-made apps and ports (media players, emulator ports, game-install and payload-loader tools, fan ports of other consoles' games), recognisable by title IDs of PPSA40000 and above, against PPSA00001 to about PPSA38510 for real PS5 retail releases. They are not PS5 games, some are tools we must not reference, so all were left out (rule: no payload, package or jailbreak tooling anywhere in the data). Also two titles share a name across two IDs (Ghost of Tsushima, Cult of the Lamb) and are merged into the better result; four real PS4 retail games stay, marked "(PS4)". Counts in `games.json`: 10 Playable (all retail; the official 10 are unchanged), 199 In-game (list: 216), 103 level-2, 21 level-0.
- Official totals as read: AnyPS5 560 listed / 487 tested / 226 in game or better; KytyPS5 543 games, 347 in game; SharpEmu 145 reports, 74 Playable. `projects.json` `stats` equals what is in `games.json`; `tech` quotes the projects' own totals.

## Technical figures (`projects[].tech`)

Only numbers a project publishes itself, read 2026-12-13:
- AnyPS5: `boykopovar.github.io/AnyPS5/progress.html` and its `progress.json` (generated 2026-12-13): 20,634 of 40,086 system-library functions implemented (51.47%, counting only functions the project has already declared); 1,460 of 1,460 RDNA 2 reference instruction forms decoded and translated; 1,484 of 1,560 for the gfx1013 reference; 133 "unsupported" throw sites. The page itself warns these are counted from code, not from playing games.
- SharpEmu: README (Vulkan output, Windows x64 and Linux x64, Vulkan-capable GPU required, macOS edition separate) and the list totals. The project publishes no function or shader coverage figures that we found.
- KytyPS5: README system requirements (Windows 10 1803+, current Linux, macOS on Apple Silicon; 64-bit x86 CPU; Vulkan 1.3 GPU) and the list totals. No coverage figures found.
- RPCSX: no coverage figures published; one item (Linux only, Windows through WSL) from its wiki FAQ.

## Cover art (`games.json` `art`)

Steam app ids were found with Steam's public store search, then verified with its store API (`appdetails`: type "game" and a name equal to our title after dropping trademark signs and edition words such as "Remastered" or "Director's Cut"), paced at about one request a second. `source` = `https://store.steampowered.com/app/<id>/`. Only games sold on Steam; no DLC, soundtracks or demos; titles with no clean match have no entry. Result: 522 titles have art (of 677 titles that reach step 2 or more on some project; 383 of the 499 that reach step 3). 800 titles were searched automatically (509 matched); 17 more were added by hand after checking the store API (`type` game, same game under a different edition or spelling, e.g. Hollow Knight: Voidheart Edition = Hollow Knight, DOOM + DOOM II). Not used: anything the API types as DLC (The Binding of Isaac: Repentance, Poppy Playtime chapters 2 to 5), soundtracks, demos, and ambiguous editions (Skyrim, Sonic Origins Plus, Devil May Cry 5 Special Edition, Worms Armageddon: Anniversary Edition). Community-made apps from AnyPS5's list were never searched.

## Corrections to the first pass

- SharpEmu `par274/sharpemu` is the same project, not a fork (see above).
- AnyPS5 star count (~15k) and "only verified game: Dreaming Sarah" were old: now ~63.9k stars and 10 games Playable on its own list.
- SharpEmu "55 tested, 12 in-game, 6/7 playable" was the 25 Sep figure (Notebookcheck, TechPowerUp says 17 and 8 a few days later); today's list is 145 tested, 74 Playable. "Demon's Souls reaches character creation" is out of date: the list now says it reaches gameplay slowly (report 5 Oct).
- KytyPS5 "started 2021, abandoned 2022": the Kyty original was by InoriRus (2021-11, last push 2024-05); KytyPS5 is a 2026 revival by Nmzik. "XIII / GTA V playable ~30 fps": XIII ~30 fps with glitches (Tom's Hardware, 31 Jul, a tester's post of 29 Jul); GTA V reaches gameplay (own list, 20 Nov) but crashes in some cutscenes.
- Jailbreak: Relapse was reported (Kotaku, 29 Sep) as working on every firmware except 14.00; **later reporting (Notebookcheck 21 Oct, 16 Nov; SavePoint 4 Dec) says it works up to 13.60, and 14.00 and 14.10 blocked it**. Prolapse is not "stuck on 14.20/14.22": its own author found it does not work on PS5 (Notebookcheck, 4 Nov). The 14.22 item is a claimed game dump by Gezine (Notebookcheck, 16 Nov), single outlet.
- The 14.40 claim is **not GameGPU-only**: GamesRadar+ (carried by Yahoo Tech, 10 Dec) also reports it, but both rest on the developer's own post (Mansour, 9 Dec) and a short video. Still unverified and unreleased, so marked `confirmed: false`. GameGPU adds a planned release by 1 Jan 2027.
- Firmware 14.40 (26.08-14.40.00) released 2026-12-03: confirmed (SavePoint 4 Dec; Sony's own patch-notes page lists it as latest, with no date).
- "GTA 6 needs firmware 14.10": Notebookcheck (Oct) said 14.10, later (Nov) said 14.22 is needed; reported by datamines, not by Sony. GTA VI release date 19 Nov 2026 (Notebookcheck). Not used in the data files.

## Could not verify / not used

- **PCMag's fake-repo article**: blocked (HTTP 403) for our fetch. The warning is sourced to Tom's Hardware and TechPowerUp instead.
- TweakTown, TechSpot, Wccftech, VideoCardz, Android Authority, Emulation General Wiki (gametechwiki), Notebookcheck's `notebookcheck.net` bare domain: blocked or challenged. Nothing in the data depends on them.
- "SharpEmu on Steam Deck 0.6 fps" (tech-insider.org only, a content site): not verified, not used.
- "RPCSX boots PS4/PS5 firmware into Safe Mode and the PS5 shell (VSH)" was first seen only on tech-insider.org (not used). It is now backed by the project's own wiki FAQ (see the RPCSX row above), so RPCSX stays at level 1; the FAQ is from 2024 and no outlet we opened confirms it recently.
- SharpEmu's list shows no "last updated" date and has date typos (two entries dated 2028; the underlying GitHub reports are from 2026-12-09, fixed in `games.json`).
- Counts on the SharpEmu, AnyPS5 and KytyPS5 lists are community reports; the three projects define their steps differently (see `games.json` `source_note`).
- Jailbreak sources are news articles only (no exploit repos, payload hosts or firmware pages linked), by design.

## Sources used (all opened)

- SharpEmu: https://github.com/sharpemu/sharpemu · https://sharpemu.app/compatibility/ · https://sharpemu.app/faq · https://www.notebookcheck.net/PS5-emulation-hits-new-milestone-SharpEmu-now-runs-six-games-at-60-FPS.1409228.0.html · https://www.techpowerup.com/353152/ps5-emulator-sharpemu-reaches-gameplay-in-17-games-8-run-at-60-fps · https://www.gamesradar.com/games/ps5-emulator-updates-have-6-games-fully-playable-at-60-fps-and-demons-souls-isnt-far-behind/
- KytyPS5: https://github.com/KytyPS5/KytyPS5 · https://github.com/KytyPS5/kytyps5.github.io (compatibility reports) · https://www.tomshardware.com/video-games/playstation/ps5-emulation-ramps-up-in-wake-of-sonys-end-to-physical-media-ps5-titles-now-booting-across-different-emulators-with-rapid-community-development-for-both-2d-and-3d-games · https://www.tomshardware.com/video-games/playstation/ps5-emulation-hits-new-milestone-in-record-time-multiple-3d-games-now-playable-in-kyty-performance-and-support-steadily-improving-with-30-fps-gameplay-possible-today · https://en.gamegpu.com/news/igry/emulyator-playstation-5-kytyps5-nachal-zapuskat-indi-igry-na-unreal-engine-i-unity
- AnyPS5: https://github.com/boykopovar/AnyPS5 · https://anyps5.gg/compatibility/ · https://www.tomshardware.com/video-games/playstation/open-source-anyps5-dumps-emulation-to-run-playstation-5-console-games-natively-on-pc-amd-zen-2-architecture-enables-proton-like-binary-translation-for-windows-and-linux · https://www.tomshardware.com/video-games/playstation/anyps5-reaches-critical-gpu-milestone-with-100-percent-shader-instruction-coverage-ps5-games-running-natively-on-pc-still-far-off · https://www.notebookcheck.net/Playing-PS5-titles-on-PC-might-be-possible-using-a-different-route-altogether-with-AnyPS5.1409700.0.html
- RPCSX: https://github.com/RPCSX/rpcsx (README, USAGE, commits) · https://rpcsx.github.io/ · https://tech4gamers.com/playstation-4-rpcsx-first-game/
- Safety: https://www.tomshardware.com/tech-industry/cyber-security/fake-ps5-emulators-are-being-used-to-infect-gamers-computers-with-password-scraping-malware-two-well-known-github-repos-including-anyps5-hit · https://www.techpowerup.com/354286/psa-fake-kytyps5-and-anyps5-repos-on-github-are-spreading-malware
- Firmware and jailbreak news: https://kotaku.com/new-ps5-jailbreak-exploit-works-on-systems-running-july-2026-firmware-2000738283 · https://www.notebookcheck.net/Firmware-14-20-may-stop-PS5-console-jailbreak-but-an-exploit-has-already-surfaced.1430271.0.html · https://www.notebookcheck.net/PS5-console-jailbreak-on-latest-14-10-firmware-shared-before-GTA-6-release-date.1428405.0.html · https://www.notebookcheck.net/Promising-PS5-console-jailbreak-won-t-work-on-recent-firmware-as-Sony-combats-exploits.1442248.0.html · https://www.notebookcheck.net/PS5-jailbreak-progress-made-on-latest-firmware-14-22-days-before-GTA-6-release-date.1451238.0.html · https://savepointmag.com/2026/12/04/ps5-firmware-14-40-security/ · https://tech.yahoo.com/gaming/articles/ps5s-latest-firmware-jailbroken-claimed-152235025.html · https://en.gamegpu.com/news/zhelezo/playstation-5-poluchila-vzlom-proshivki-14-40-s-podderzhkoj-kstuff-i-fpkg · https://www.playstation.com/en-us/support/hardware/ps5/system-software-info/ (patch notes page, not a download)

## Overall progress rule (used in `projects.json`)

100% = about half of the PS5 library plays well on a mid-range gaming PC. Today: 79 distinct games are marked playable (step 4 or 5) on at least one project's own list (SharpEmu 74 plus 5 more that only AnyPS5 lists), out of 9,648 games tracked by SharpEmu. 79 / (9,648 / 2) = 1.64%, shown as 2%. Untested games count as not playable.
