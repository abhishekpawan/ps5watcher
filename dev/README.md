# Local testing

The site is static: plain HTML, CSS and JavaScript in `site/`. There is nothing to build or install. Node 20 or newer is all you need.

## Run it

```
node dev/serve.mjs --port 8080
```

Open http://127.0.0.1:8080/. This serves `site/` with the real data in `site/data/`.

To test with the sample data instead (edge cases: missing logos, broken cover images, 80+ games in one list, a project with no official repo, technical details, every jailbreak status):

```
node dev/serve.mjs --data dev/fixtures --port 8080
```

Every file in `dev/fixtures/` is made-up sample data (names like SampleEmu, links to example.com). `site/data/site.json` is always the real one.

The server only listens on 127.0.0.1, has no directory listing and refuses paths that climb out of `site/`. Stop it with Ctrl+C.

To check the built site (game pages `/games/<slug>/`, project pages, `/games/`, 404), build it and serve `build/`:

```
node tools/build-pages.mjs
node dev/serve.mjs --root build --port 8080
```

## Live data versus local data

On a deployed site the page first tries the data files on GitHub (`data_live_base` in `site/data/site.json`) so the bot's updates show without a redeploy, and falls back to the local copy. On `localhost`, `127.0.0.1` and `[::1]` it always uses the local files. Add `?local=1` to any address to force local files, for example when previewing a deployed copy.

## What to check after a change

- Open the page at about 375, 768 and 1280 px wide: no sideways scrolling.
- Browser console: no errors. The page's Content Security Policy blocks anything that is not from this site, `raw.githubusercontent.com`, Steam's two cover-image hosts, IGDB's image host (`images.igdb.com`) or GitHub's avatar host.
- Keyboard: Tab through the page; every project's "See all games" button must open and close with Enter or Space, and show a visible focus ring.
- With the sample data, open SampleEmu (more than 30 games) and use "Show 30 more", the step filters and the search box.

## Files

- `serve.mjs`: the dev server.
- `fixtures/`: sample data in the shape `DATA-CONTRACT.md` describes.

## Build the pre-rendered pages

Search engines and AI crawlers mostly do not run JavaScript, so a build step writes real HTML pages from the data files. It needs only Node 20 or newer and installs nothing.

```
node tools/build-pages.mjs            # writes to build/ (deleted and rebuilt each run)
node tools/build-pages.mjs --out dist # another folder
```

What it does:

- Runs `tools/check-data.mjs` first. If the data has errors it stops and writes nothing, so a bad data push cannot deploy a broken site.
- Copies `site/` into `build/`, then adds `/games/<slug>/` (one page per notable game: best step 2 or higher), `/games/` (every game, A to Z), `/projects/<id>/`, `sitemap.xml` and `llms-full.txt`, and fills the numbers and lists in `build/index.html` (the page script still redraws them).
- Reuses the `<head>`, header and footer of `site/index.html`, so a change there (for example the security policy or an analytics script) reaches every generated page at the next build. If those parts change shape, the build fails with a message instead of writing half a site.
- Pages are plain HTML with no script. The same data always gives the same files. GitHub numbers (stars, commits) are never baked in, because they go stale; the pages link to the live home page for them.

`site/` stays the hand-edited source and still works unbuilt: `node dev/serve.mjs` serves it as before. `dev/serve.mjs` does not serve `build/`; to look at the built site use any static file server on the `build/` folder (it needs folder URLs such as `/games/hades/` to open that folder's `index.html`).

Netlify settings: build command `node tools/build-pages.mjs`, publish directory `build`. `build/` is git-ignored.
