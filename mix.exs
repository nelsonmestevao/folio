defmodule Folio.MixProject do
  use Mix.Project

  def project do
    [
      app: :folio,
      version: "0.1.0",
      elixir: "~> 1.20",
      elixirc_paths: elixirc_paths(Mix.env()),
      start_permanent: Mix.env() == :prod,
      aliases: aliases(),
      deps: deps(),
      usage_rules: usage_rules(),
      name: "Folio",
      docs: docs(),
      compilers: [:phoenix_live_view] ++ Mix.compilers(),
      listeners: [Phoenix.CodeReloader],
      consolidate_protocols: Mix.env() != :dev,
      test_coverage: [
        summary: [threshold: 70],
        # The first two start the tests, so they have run before coverage begins.
        # The third is for the browser tests, which run without coverage.
        ignore_modules: [Mix.Tasks.WithContainers, Mix.Tasks.Test.E2e, FolioWeb.E2ECase]
      ],
      hex: [
        # Known advisories that don't reach this app. `mix hex.audit` fails on
        # any other one, and warns when an entry here no longer matches the
        # lock file, so remove it once fixed.
        ignore_advisories: [
          # assent 0.2 (critical): Sign in with Apple trusts an unverified
          # callback param. Folio only signs in with Google. Fixed in assent
          # 0.3.2, but ash_authentication 4 pins assent < 0.3.
          "CVE-2026-117656",
          # cloak 1.1.4 (high): the AES.CTR ciphers don't detect changed
          # ciphertext. Folio.Vault uses AES.GCM. No fixed release yet.
          "CVE-2026-95105"
        ]
      ]
    ]
  end

  # Configuration for the OTP application.
  #
  # Type `mix help compile.app` for more information.
  def application do
    [
      mod: {Folio.Application, []},
      # os_mon gives LiveDashboard the server's CPU, memory and disks
      extra_applications: [:logger, :runtime_tools, :os_mon]
    ]
  end

  def cli do
    [
      preferred_envs: [
        precommit: :test,
        ci: :test,
        "ci.backend": :test,
        "ci.frontend": :test,
        "test.e2e": :test,
        "usage_rules.sync": :test
      ]
    ]
  end

  # Specifies which paths to compile per environment.
  defp elixirc_paths(:test), do: ["lib", "test/support"]
  defp elixirc_paths(_), do: ["lib"]

  # Read by `mix usage_rules.sync`, which writes the end of AGENTS.md and the
  # skills in .claude/skills/ from the dependencies' own docs.
  defp usage_rules do
    [
      file: "AGENTS.md",
      usage_rules: {:all, link: :markdown},
      skills: [
        location: ".claude/skills",
        build: [
          "ash-framework": [
            description:
              "Use this skill working with Ash Framework or any of its extensions, or calling Ash actions from the React app through ash_typescript. Always consult this when making any domain changes, features or fixes.",
            usage_rules: [:ash, ~r/^ash_/]
          ],
          "phoenix-framework": [
            description:
              "Use this skill working on the Phoenix web layer: the router, plugs, controllers and HEEx layouts.",
            # The app has no LiveViews of its own, and its data goes through Ash
            usage_rules: [{:phoenix, except: ["liveview", "ecto"]}]
          ],
          "e2e-tests": [
            description:
              "Use this skill when writing or fixing the browser end-to-end tests in test/e2e/, which use PhoenixTest.Playwright.",
            usage_rules: [:phoenix_test_playwright]
          ]
        ]
      ]
    ]
  end

  defp docs do
    [
      main: "readme",
      extras: ["README.md", "DESIGN.md"],
      # A module goes in the first group it matches
      groups_for_modules: [
        Accounts: ~r/^Folio\.Accounts/,
        Annotations: ~r/^Folio\.Annotations/,
        Dictionaries: ~r/^Folio\.Dictionaries/,
        Library: ~r"^Folio\.(Library|Storage)",
        Web: ~r/^FolioWeb/
      ],
      nest_modules_by_prefix: [
        Folio.Accounts,
        Folio.Annotations,
        Folio.Dictionaries,
        Folio.Library,
        Folio.Storage
      ]
    ]
  end

  # Specifies your project dependencies.
  #
  # Type `mix help deps` for examples and options.
  defp deps do
    [
      {:ash, "~> 3.0"},

      # web
      {:ash_admin, "~> 1.0"},
      {:ash_phoenix, "~> 2.0"},
      {:ash_typescript, "~> 0.20"},
      {:bandit, "~> 1.11"},
      {:jason, "~> 1.2"},
      {:phoenix, "~> 1.8.19"},
      {:phoenix_html, "~> 4.1"},
      {:phoenix_live_view, "~> 1.2.0"},
      {:req, "~> 0.5"},

      # database
      {:ash_postgres, "~> 2.0"},
      # Not on Hex yet, so pinned to one commit. The commits after it, up to
      # ac216023 (December 2026), add columns, drop `service_opts`, which our
      # rows use, and change the checksums. Move it in its own pull request, with
      # its guide "Migrating to 1.0", or once there is a release on Hex.
      {:ash_storage,
       github: "ash-project/ash_storage", ref: "86887abaa1a1d86b14d67ad5cfde1e2f13ce5dd5"},
      {:ecto_sql, "~> 3.13"},
      {:phoenix_ecto, "~> 4.5"},
      {:postgrex, ">= 0.0.0"},

      # auth & security
      {:ash_authentication, "~> 4.0"},
      {:ash_authentication_phoenix, "~> 2.0"},
      {:ash_cloak, "~> 0.5"},
      {:cloak, "~> 1.0"},
      {:picosat_elixir, "~> 0.2"},

      # jobs
      {:ash_oban, "~> 0.10"},
      {:oban, "~> 2.0"},
      {:oban_web, "~> 2.0"},

      # money
      {:ash_money, "~> 0.2"},
      {:ex_money_sql, "~> 2.0"},

      # auditing
      {:ash_archival, "~> 2.0"},
      {:ash_paper_trail, "~> 0.8"},

      # i18n
      {:gettext, "~> 1.0"},

      # ai
      {:ash_ai, "~> 1.0"},

      # clustering
      {:dns_cluster, "~> 0.3.0"},

      # monitoring
      {:phoenix_live_dashboard, "~> 0.9.1"},
      {:telemetry_metrics, "~> 1.0"},
      {:telemetry_poller, "~> 1.0"},

      # assets
      {:bun, "~> 2.0", runtime: Mix.env() == :dev},
      {:esbuild, "~> 0.10", runtime: Mix.env() == :dev},
      {:tailwind, "~> 0.5", runtime: Mix.env() == :dev},

      # development
      {:dotenvy, "~> 1.2", only: [:dev, :test]},
      {:igniter, "~> 0.6", only: [:dev, :test]},
      {:phoenix_live_reload, "~> 1.2", only: :dev},
      {:sourceror, "~> 1.8", only: [:dev, :test]},
      {:testcontainers, "~> 2.1", only: [:dev, :test]},

      # testing
      {:lazy_html, ">= 0.1.0", only: :test},
      {:phoenix_test, "~> 0.12", only: :test, runtime: false},
      {:phoenix_test_playwright, "~> 0.19", only: :test, runtime: false},

      # tools
      {:credo, "~> 1.7", only: [:dev, :test], runtime: false},
      {:ex_doc, "~> 0.40", only: :dev, runtime: false},
      {:mix_audit, "~> 2.1", only: [:dev, :test], runtime: false},
      {:sobelow, "~> 0.20", only: [:dev, :test], runtime: false},
      {:usage_rules, "~> 1.3", only: [:dev, :test]}
    ]
  end

  # Aliases are shortcuts or tasks specific to the current project.
  # For example, to install project dependencies and perform other setup tasks, run:
  #
  #     $ mix setup
  #
  # See the documentation for `Mix` for more info on aliases.
  defp aliases do
    [
      setup: [
        "deps.get",
        "assets.setup",
        "bun.deps.get",
        "ash.setup",
        "assets.build",
        "ecto.seed"
      ],
      "ecto.seed": ["run priv/repo/seeds.exs"],
      "ecto.setup": ["ecto.create", "ecto.migrate", "ecto.seed"],
      "ecto.reset": ["ecto.drop", "ecto.setup"],
      "test.run": [&check_test_database/1, "ash.setup --quiet", "test"],
      test: ["with_containers test.run"],
      "bun.deps.get": ["bun assets install", "bun app install"],
      "bun.deps.audit": ["bun assets audit --prod", "bun app audit --prod"],
      "bun.fmt": ["bun app fmt", "bun assets fmt"],
      "bun.lint": ["bun app lint"],
      "bun.types": ["bun app check"],
      "bun.test": ["bun app test --only-failures"],
      "assets.setup": [
        "bun.install --if-missing",
        "tailwind.install --if-missing",
        "esbuild.install --if-missing"
      ],
      "assets.build": ["compile", "tailwind assets", "esbuild app"],
      "assets.deploy": ["tailwind assets --minify", "esbuild app --minify", "phx.digest"],
      # hex.audit goes first: it must run before anything loads the app.
      precommit: [
        "hex.audit",
        "compile --warnings-as-errors",
        "deps.unlock --unused",
        "format",
        "bun.fmt",
        "usage_rules.sync --check",
        # `cmd` runs this in its own `mix`, so it can't affect the tests' setup
        "cmd env MIX_ENV=test mix ash.codegen --check",
        "deps.audit --format human",
        "bun.deps.audit",
        "sobelow --config",
        "credo",
        "bun.lint",
        "bun.types",
        "bun.test",
        "test --all-warnings --warnings-as-errors"
      ],
      ci: ["ci.frontend", "ci.backend"],
      # The commands of .github/workflows/ci.yml, in the same order. `cmd` runs
      # a step in its own `mix`. In this one, `ash.codegen` would read the config
      # before the tests have a database, and Mix would not find `hex.audit`.
      "ci.backend": [
        "compile --all-warnings --warnings-as-errors",
        "deps.unlock --check-unused",
        "format --check-formatted",
        "credo",
        "cmd env MIX_ENV=test mix ash.codegen --check",
        "usage_rules.sync --check",
        "cmd env MIX_ENV=test mix hex.audit",
        "deps.audit",
        "sobelow --config",
        "cmd env MIX_ENV=prod mix compile --warnings-as-errors",
        "test --cover --all-warnings --warnings-as-errors"
      ],
      "ci.frontend": [
        "bun app install --frozen-lockfile",
        "bun assets install --frozen-lockfile",
        "bun app check",
        "bun app fmt --check",
        "bun app lint",
        "bun app audit --prod",
        "bun app test --coverage --coverage-reporter=text"
      ]
    ]
  end

  # `mix test` starts a database for the run and names it in TEST_CONTAINER_URL,
  # which config/runtime.exs reads once. This stops a run that has none.
  defp check_test_database(_args) do
    Mix.Task.run("app.config")

    unless Application.fetch_env!(:folio, Folio.Repo)[:url] do
      Mix.raise("""
      The tests have no database, and never use the one in DATABASE_URL.
      Run the tests with `mix test`, on its own. It starts one in Docker for the run.
      """)
    end

    :ok
  end
end
