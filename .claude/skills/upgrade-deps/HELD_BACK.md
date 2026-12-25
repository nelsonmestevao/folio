# Held back

Packages that stay behind their newest version, and what has to happen before each one can move.

The `upgrade-deps` skill reads this file before an upgrade and checks each entry again. It takes an entry out when the package moves, and adds one when it holds a package back. Those changes go in the same PR as the upgrade.

A pin that lives in `mix.exs` has a comment next to it, and is not listed again here.

## playwright (npm, `assets/`)

- **Stays at** 1.65.2.
- **Why:** it must be the exact version of `playwright-driver` in the nixpkgs that `flake.lock` holds, so the driver and the Nix browser match (see `AGENTS.md`).
- **Moves when** nixpkgs has a newer `playwright-driver`, and then together with `flake.lock`, in its own PR. `nix develop --quiet --command printenv PLAYWRIGHT_VERSION` shows the version we have.
