# PS5 Watcher

**Can you play PS5 games on a PC yet?** An honest, plain-English answer, kept fresh automatically.

Live site: **https://ps5watcher.com**

PS5 Watcher tracks every way of playing PS5 games on a PC in one place:

- **Emulators:** [SharpEmu](https://github.com/sharpemu/sharpemu), [KytyPS5](https://github.com/KytyPS5/KytyPS5), [RPCSX](https://github.com/RPCSX/rpcsx)
- **Port tools:** [AnyPS5](https://github.com/boykopovar/AnyPS5)
- **The PS5 jailbreak scene**, which decides whether games can be copied off a console at all

Each project gets a spot on a six-step ladder (Started → Boots → Starts games → In-game → Playable → Smooth), with its full game list from its own compatibility list, GitHub activity, releases and technical progress. Plus a game search across every project, a jailbreak timeline by firmware, news, and a "stay safe" guide.

## Rules we keep

- **Every fact has a source link.** A claim from one outlet only is marked unconfirmed.
- **We never host or link** game files, firmware, BIOS, keys, dumps or "download the PS5 emulator" sites. We link only to each project's official pages.
- **Watch out for fakes:** fake copies of AnyPS5 and KytyPS5 on GitHub have spread password-stealing malware. Use the official links above.

## How it works

- A static site in [`site/`](site/): plain HTML, CSS and JavaScript, no framework, no tracking cookies.
- The page renders from JSON files in [`site/data/`](site/data/). Their format is described in [`DATA-CONTRACT.md`](DATA-CONTRACT.md).
- A small bot, the [scout](scout/), reads GitHub's public API every 3 hours (GitHub Actions) and updates `site/data/github.json`. The page loads data straight from this repo, so updates appear without a redeploy.
- Game lists, firmware status and news are reviewed by hand. `node tools/check-data.mjs` validates every data file.

Run it locally (Node 20+, nothing to install):

```
node dev/serve.mjs --port 8080
```

Then open http://127.0.0.1:8080/. See [`dev/README.md`](dev/README.md) for sample data and options.

## Found a mistake?

[Open an issue](https://github.com/abhishekpawan/ps5watcher/issues) with the correction and a source link. Pull requests to the data files are welcome; please run `node tools/check-data.mjs` first.

## Credits and licence

Built by **Abhishek** ([@abhishekpawan](https://github.com/abhishekpawan)) at **[Novarex Studios](https://novarexstudios.com)**.

Compatibility data comes from each project's own public list; credit for the emulation work belongs to those projects and their testers.

- Code: [MIT](LICENSE)
- Data in `site/data/`: [CC BY 4.0](site/data/LICENSE.md), free to reuse with a link back to PS5 Watcher.
- Cover art: the `art` entries point to images owned by their publishers, shown through Steam and [IGDB.com](https://www.igdb.com/); IGDB ids are IGDB's data, not covered by CC BY 4.0.

Fan-made. Not affiliated with or endorsed by Sony Interactive Entertainment or any project listed. "PS5" is used only to describe the subject. Game images are loaded from Steam's servers and belong to their owners.
