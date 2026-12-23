# No compiled code in git

Compiled, transpiled or bundled code is never committed, whether ours or a dependency's. navmd embeds its browser scripts at compile time, so CI builds them once and puts them where users get navmd: in the crate on crates.io, and in the Linux binary attached to each GitHub release. Committing them would make installing from a clone simpler, but it buries reviews in generated code, causes merge conflicts nobody can resolve by hand, and lets the scripts drift from their sources.

## Considered Options

- **Commit them, and have CI check that they are up to date.** Rejected for the reasons above.
- **Compile them in `build.rs`.** Everyone running `cargo install navmd` would need Node and a connection to npm.

## Consequences

- Building from a clone takes Node: `npm ci && npm run build` in `web/` comes before `cargo build`. `cargo install --git` does not work.
- `cargo package` and `cargo publish` need `--allow-dirty`, because the crate has files that git does not.
