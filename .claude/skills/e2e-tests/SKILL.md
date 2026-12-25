---
name: e2e-tests
description: "Use this skill when writing or fixing the browser end-to-end tests in test/e2e/, which use PhoenixTest.Playwright."
metadata:
  managed-by: usage-rules
---

## In this project

- Start each test module with `use FolioWeb.E2ECase, async: true`, not `use PhoenixTest.Playwright.Case` as the rules below show. Its moduledoc in `test/support/e2e_case.ex` says when to use `async: false` instead.
- Run the tests with `mix test.e2e`; `mix test` skips them. README.md covers the setup and the debug flags.
- The 3D scene is one canvas, so check what stands around it: the bar, the panels, the page numbers. `window.folio` is the running app.
- Tests draw without a graphics chip, and a frame can take most of a second. Step an animation with `window.folio.advance(seconds)` instead of waiting for it.

<!-- usage-rules-skill-start -->
## Additional References

### phoenix_test_playwright

- [phoenix_test_playwright](references/phoenix_test_playwright/phoenix_test_playwright.md)

## Searching Documentation

```sh
mix usage_rules.search_docs "search term" -p phoenix_test_playwright
```

## Available Mix Tasks

- `mix phoenix_test_playwright.test.websocket` - Runs tests using a containerized Playwright server via websocket
<!-- usage-rules-skill-end -->
