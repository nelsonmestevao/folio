{
  description = "Development Environment";

  inputs = {
    beam-flakes = {
      url = "github:elixir-tools/nix-beam-flakes";
      inputs.flake-parts.follows = "flake-parts";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    flake-parts.url = "github:hercules-ci/flake-parts";
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
  };

  outputs = inputs @ {
    beam-flakes,
    flake-parts,
    ...
  }:
    flake-parts.lib.mkFlake {inherit inputs;} {
      # A skill that needs programs has a nix folder: a flake-parts module that adds them
      # to the dev shell.
      imports = [
        beam-flakes.flakeModule
        ./.claude/skills/pr-screenshots/nix
      ];

      systems = [
        "aarch64-darwin"
        "x86_64-darwin"
        "x86_64-linux"
      ];

      perSystem = {
        pkgs,
        lib,
        ...
      }: let
        # Playwright names the browser dir by revision and the binary dir by
        # arch, both of which nixpkgs knows exactly — no globbing needed.
        chromeDirs = {
          x86_64-linux = "chrome-linux64";
          aarch64-linux = "chrome-linux";
        };

        driver = pkgs.playwright-driver;
        chromeDir = chromeDirs.${pkgs.stdenv.hostPlatform.system} or null;
        chromium = "${driver.browsers}/chromium-${driver.browsersJSON.chromium.revision}/${chromeDir}/chrome";
      in {
        formatter = pkgs.alejandra;

        beamWorkspace = {
          enable = true;
          devShell = {
            phoenix = true;
            # The browser tests take the Playwright driver from the playwright npm
            # package in assets/, which CI and darwin use too. Its version is
            # pinned to nixpkgs' playwright-driver, so update the two together.
            # Only the browser comes from here, and only on Linux: the binaries
            # `playwright install` downloads are dynamically linked and will not
            # run on NixOS, whereas on darwin they work fine. The pr-screenshots
            # scripts drive the same browsers, with playwright-core at
            # PLAYWRIGHT_VERSION.
            extraArgs =
              {PLAYWRIGHT_VERSION = driver.version;}
              // lib.optionalAttrs (chromeDir != null) {
                PLAYWRIGHT_CHROMIUM_PATH = chromium;
                PLAYWRIGHT_BROWSERS_PATH = driver.browsers;
                PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
                # Nothing uses the downloaded browsers, so skip fetching them.
                PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
              };
            extraPackages = with pkgs;
              [
                # psql must match the postgres image tag in compose.dev.yml and
                # with_containers.ex. A nixpkgs update can move its minor version.
                postgresql_19

                # the playwright driver is a node script
                nodejs
              ]
              ++ lib.optionals pkgs.stdenv.hostPlatform.isLinux [inotify-tools]
              ++ lib.optionals pkgs.stdenv.hostPlatform.isDarwin [fswatch];
          };
          versions.fromToolVersions = ./.tool-versions;
        };
      };
    };
}
