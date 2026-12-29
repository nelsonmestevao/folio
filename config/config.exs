# This file is responsible for configuring your application
# and its dependencies with the aid of the Config module.
#
# This configuration file is loaded before any dependency and
# is restricted to this project.

# General application configuration
import Config

config :ash_typescript,
  manifest: Folio.AshTypescriptManifest,
  output_file: "app/lib/rpc.ts",
  types_output_file: "app/lib/types.ts",
  # Strokes are too large for /rpc/run, so the calls that have them go to
  # FolioWeb.NotesController. `payload` is what the generated client is sending.
  run_endpoint:
    {:runtime_expr,
     ~s|["put_mark", "import_notes"].includes(payload["action"]) ? "/rpc/notes" : "/rpc/run"|},
  output_field_formatter: :camel_case,
  generate_zod_schemas: false,
  generate_validation_functions: false,
  generate_phx_channel_rpc_actions: false

config :ash_oban, pro?: false

config :folio, Oban,
  engine: Oban.Engines.Basic,
  notifier: Oban.Notifiers.Postgres,
  queues: [default: 10, dictionaries: 1],
  lifeline: [rescue_after: {2, :hours}],
  pruner: [max_age: {1, :day}],
  repo: Folio.Repo,
  cron: [crontab: []]

# These enable behaviors that will become the default in the next major
# version of Ash. Setting them now opts your application into the new
# behavior and ensures a seamless upgrade. See the backwards compatibility
# guide for an explanation of each setting:
# https://hexdocs.pm/ash/backwards-compatibility-config.html
config :ash,
  allow_forbidden_field_for_relationships_by_default: true,
  include_embedded_source_by_default?: false,
  show_keysets_for_all_actions?: false,
  default_page_type: :keyset,
  policies: [no_filter_static_forbidden_reads?: false],
  keep_read_action_loads_when_loading?: false,
  default_actions_require_atomic?: true,
  read_action_after_action_hooks_in_order?: true,
  bulk_actions_default_to_errors?: true,
  transaction_rollback_on_error?: true,
  redact_sensitive_values_in_errors?: true,
  default_string_length_count: :codepoints,
  infer_generic_action_reactors?: false,
  many_to_many_destroy_destination_on_match?: true,
  known_types: [AshPostgres.Timestamptz, AshPostgres.TimestamptzUsec, AshMoney.Types.Money],
  custom_types: [money: AshMoney.Types.Money]

config :spark,
  formatter: [
    remove_parens?: true,
    "Ash.Resource": [
      section_order: [
        :admin,
        :authentication,
        :token,
        :user_identity,
        :postgres,
        :resource,
        :code_interface,
        :actions,
        :policies,
        :pub_sub,
        :preparations,
        :changes,
        :validations,
        :multitenancy,
        :attributes,
        :relationships,
        :calculations,
        :aggregates,
        :identities
      ]
    ],
    "Ash.Domain": [
      section_order: [:admin, :resources, :policies, :authorization, :domain, :execution]
    ]
  ]

config :folio,
  ecto_repos: [Folio.Repo],
  generators: [timestamp_type: :utc_datetime],
  ash_domains: [
    Folio.Accounts,
    Folio.Annotations,
    Folio.Dictionaries,
    Folio.Library,
    Folio.Storage
  ],
  # How long someone stays signed in: the token, and the cookie that holds it
  session_days: 14

# Configure the endpoint
config :folio, FolioWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  render_errors: [
    formats: [html: FolioWeb.ErrorHTML, json: FolioWeb.ErrorJSON],
    layout: false
  ],
  pubsub_server: Folio.PubSub,
  live_view: [signing_salt: "bSuHDn+j"]

# Configure bun (the version is required)
config :bun,
  version: "1.5.0",
  app: [
    args: ~w[],
    cd: Path.expand("../app", __DIR__)
  ],
  assets: [
    args: ~w[],
    cd: Path.expand("../assets", __DIR__)
  ]

# Configure esbuild (the version is required). Besides the app it builds three
# web workers: the one that typesets texts, the one that searches dictionaries,
# and the one of pdf.js.
config :esbuild,
  version: "0.28.2",
  app: [
    args:
      ~w(app=./app.tsx worker=./engine/type/worker.ts dictionary=./engine/dict/search-worker.ts pdf.worker=pdfjs-dist/legacy/build/pdf.worker.min.mjs --bundle --chunk-names=chunks/[name]-[hash] --splitting --format=esm --target=es2022 --outdir=../priv/static/assets),
    cd: Path.expand("../app", __DIR__),
    env: %{"NODE_PATH" => [Path.expand("../deps", __DIR__), Mix.Project.build_path()]}
  ]

# Configure tailwind (the version is required)
config :tailwind,
  version: "4.3.5",
  assets: [
    args: ~w(
      --input=assets/css/app.css
      --output=priv/static/assets/css/app.css
    ),
    cd: Path.expand("..", __DIR__)
  ]

# The app does not convert between currencies, so do not start the exchange
# rate retriever. ex_money logs a deprecation warning when it has to decide.
config :ex_money, auto_start_exchange_rate_service: false

# Configure Elixir's Logger
config :logger, :default_formatter,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

# Use Jason for JSON parsing in Phoenix
config :phoenix, :json_library, Jason

# Never in the log: what people write in their books. An RPC call has it in its
# "input" or its "filter". The queries are up to Folio.Annotations.LogFilter.
config :phoenix, :filter_parameters, ["password", "input", "filter", "strokes", "marks"]

# Import environment specific config. This must remain at the bottom
# of this file so it overrides the configuration defined above.
import_config "#{config_env()}.exs"
