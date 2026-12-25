[
  import_deps: [
    :ash_typescript,
    :ash_ai,
    :ash_archival,
    :ash_cloak,
    :ash_money,
    :ash_paper_trail,
    :ash_storage,
    :ash_oban,
    :oban,
    :ash_admin,
    :ash_authentication_phoenix,
    :ash_authentication,
    :ash_postgres,
    :ash_phoenix,
    :ash,
    :reactor,
    :ecto,
    :ecto_sql,
    :phoenix
  ],
  subdirectories: ["priv/*/migrations"],
  plugins: [Spark.Formatter, Phoenix.LiveView.HTMLFormatter],
  inputs: [
    "*.{heex,ex,exs}",
    "{config,lib,test}/**/*.{heex,ex,exs}",
    ".claude/hooks/*.exs",
    ".claude/skills/**/*.{ex,exs}",
    "priv/*/seeds.exs",
    "priv/*/seeds/*.exs"
  ]
]
