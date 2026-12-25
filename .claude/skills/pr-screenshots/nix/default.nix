# What the pr-screenshots skill adds to the project's nix shell, as a flake-parts module
# that flake.nix imports. Playwright's browsers and version come from flake.nix itself
# (PLAYWRIGHT_BROWSERS_PATH and PLAYWRIGHT_VERSION), so the scripts and anything else in
# the project that drives a browser use the same ones. nix-direnv caches that shell in
# .direnv, and .envrc watches this file, so a change here rebuilds it on the next cd.
#
#   pr-screenshots <command>   runs scripts/main.ts of the checkout you're in, with Bun
#
# Bun comes with the command only, not on the shell's PATH, so it can't stand in for a
# project's own Bun.
{
  perSystem = {pkgs, ...}: {
    beamWorkspace.devShell.extraPackages = with pkgs; [
      ffmpeg # encodes the video
      gh # finds the PR's base branch, and publishes
      (writeShellApplication {
        name = "pr-screenshots";
        runtimeInputs = [bun];
        # Without an emoji font, Chromium draws emoji as empty boxes
        runtimeEnv.FONTCONFIG_FILE = makeFontsConf {
          fontDirectories = [
            noto-fonts-color-emoji
            dejavu_fonts
          ];
        };
        text = ''
          checkout=$(git rev-parse --show-toplevel)
          exec bun "$checkout/.claude/skills/pr-screenshots/scripts/main.ts" "$@"
        '';
      })
    ];
  };
}
