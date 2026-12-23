# navmd

[![crates.io](https://img.shields.io/crates/v/navmd)](https://crates.io/crates/navmd)

Browse and read a folder of markdown files in the web browser.

![navmd showing a document, with the file explorer on the left and the outline on the right](docs/screenshot.png)

```sh
navmd            # serve the current folder
navmd ~/notes    # serve another one
```

Each run takes the first free port from 5000 up, so several folders can be open at once.

- GitHub-flavoured markdown, highlighted code, Mermaid diagrams and frontmatter.
- Pages update as files change, without losing your place.
- One binary, works offline.

| Option | |
|---|---|
| `--port <PORT>` | Listen on this port, or fail if it is in use |
| `--no-open` | Do not open the browser |
| `--all` | Also list hidden files and those matched by `.gitignore` |

Nothing outside the folder is served, and only this computer can connect.

## Install

```sh
cargo install navmd
```

To update, run the same command again.

From 0.2.2 on, also with Homebrew:

```sh
brew tap rodorgas/navmd https://github.com/rodorgas/navmd
brew install navmd
```

Or download a binary for macOS (Apple silicon) or Linux (x86_64) from the [releases](https://github.com/rodorgas/navmd/releases).

## Develop

The scripts in the browser are written in TypeScript, in `web/src`, and end up in the binary. Compile them first, and again after changing them:

```sh
cd web
npm ci
npm run check                                # types
npm run build                                # writes web/dist
```

Then, from the root:

```sh
cargo test                                   # rendering, HTTP, live updates, CLI

cd tests/browser
npm install && npx playwright install chromium webkit
npm test                                     # the interface, in a real browser
```

To release, bump `version` in `Cargo.toml` and run `cargo check` to update `Cargo.lock`. Merging to `main` publishes any version not yet on crates.io, there and as a GitHub release, then prepares a pull request with the new Homebrew formula: merge it too.

## License

[MIT](LICENSE)
