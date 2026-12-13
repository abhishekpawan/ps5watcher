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

## Live data versus local data

On a deployed site the page first tries the data files on GitHub (`data_live_base` in `site/data/site.json`) so the bot's updates show without a redeploy, and falls back to the local copy. On `localhost`, `127.0.0.1` and `[::1]` it always uses the local files. Add `?local=1` to any address to force local files, for example when previewing a deployed copy.

## What to check after a change

- Open the page at about 375, 768 and 1280 px wide: no sideways scrolling.
- Browser console: no errors. The page's Content Security Policy blocks anything that is not from this site, `raw.githubusercontent.com`, Steam's cover-image host or GitHub's avatar host.
- Keyboard: Tab through the page; every project's "See all games" button must open and close with Enter or Space, and show a visible focus ring.
- With the sample data, open SampleEmu (more than 30 games) and use "Show 30 more", the step filters and the search box.

## Files

- `serve.mjs`: the dev server.
- `fixtures/`: sample data in the shape `DATA-CONTRACT.md` describes.
