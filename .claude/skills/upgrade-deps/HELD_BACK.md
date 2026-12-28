# Held back

Packages that stay behind their newest version, and what has to happen before each one can move.

The `upgrade-deps` skill reads this file before an upgrade and checks each entry again. It takes an entry out when the package moves, and adds one when it holds a package back. Those changes go in the same PR as the upgrade.

A pin that lives in `mix.exs` has a comment next to it, and is not listed again here.

## playwright (npm, `assets/`)

- **Stays at** 1.65.2.
- **Why:** it must be the exact version of `playwright-driver` in the nixpkgs that `flake.lock` holds, so the driver and the Nix browser match (see `AGENTS.md`).
- **Moves when** nixpkgs has a newer `playwright-driver`, and then together with `flake.lock`, in its own PR. `nix develop --quiet --command printenv PLAYWRIGHT_VERSION` shows the version we have.

## pdfjs-dist (npm, `app/`)

- **Stays at** 4.10.38.
- **Why:** Version 5 moved JPEG 2000 pictures and colour profiles into WebAssembly files, and 5.4.624 did the same for JBIG2, which many scans use. The page's Content-Security-Policy has no `'wasm-unsafe-eval'`, so we would have to loosen it, or use the slower JavaScript decoders. Version 6 also needs Safari 18 or Chrome 125, and Folio uses the legacy build so that older iPads can read.
- **Moves when** someone decides which iPads Folio supports, and whether the policy may allow WebAssembly. Then, in its own PR, copy `wasm`, `iccs`, `cmaps` and `standard_fonts` to `priv/static/pdfjs/`, set `wasmUrl` and `iccUrl` in `app/engine/pdfdoc.ts`, and open a scan of each kind. Sooner if `mix bun.deps.audit` reports an advisory for it.
