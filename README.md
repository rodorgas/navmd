# navmd

[![crates.io](https://img.shields.io/crates/v/navmd)](https://crates.io/crates/navmd)

Browse and read a folder of markdown files in the web browser.

```sh
navmd            # serve the current folder
navmd ~/notes    # serve another one
```

It opens the browser and runs until Ctrl+C. Each run takes the first free port from 5000 up, so several folders can be open at once.

- An explorer of the markdown files and images on the left, the outline of the open document on the right.
- GitHub-flavoured markdown, highlighted code, Mermaid diagrams and frontmatter.
- Pages update as files change, without losing your place.
- Everything is built into one binary and works offline.

| Option | |
|---|---|
| `--port <PORT>` | Listen on this port, or fail if it is in use |
| `--no-open` | Do not open the browser |
| `--all` | Also list hidden files and those matched by `.gitignore` |

Files left out of the explorer still open through links. Nothing outside the folder is served, and only this computer can connect.

## Install

```sh
cargo install navmd
```

To update, run the same command again.

Or, from a clone of this repository, `cargo install --path .`.

## Develop

```sh
cargo test                                   # rendering, HTTP, live updates, CLI

cd tests/browser
npm install && npx playwright install chromium webkit
npm test                                     # the interface, in a real browser
```

The scripts in the browser are written in TypeScript, in `web/src`. `assets/app.js` and `assets/boot.js` are compiled from it and committed, so that building navmd does not take Node. After changing the sources, rebuild them and commit both:

```sh
cd web
npm install
npm run check                                # types
npm run build                                # writes the scripts in assets/
```

Mermaid is vendored at `assets/vendor/mermaid.min.js` (13.0.0, MIT).

Pull requests run all of these tests, and fail if the compiled scripts are out of date. To release, bump `version` in `Cargo.toml` (and `Cargo.lock`, by running `cargo check`): merging to `main` publishes any version not yet on crates.io.

## License

[MIT](LICENSE)
