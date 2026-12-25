import Config

# Jobs run only when a test asks for them (see Oban.Testing).
config :folio, Oban, testing: :manual
config :folio, token_signing_secret: "test-only-not-a-secret-test-only-not-a-secret"

# The tests read this password from here, so each run can have its own.
config :folio, :sysadmin_auth,
  username: "sysadmin",
  password: Base.url_encode64(:crypto.strong_rand_bytes(16))

# Encrypts the attributes that AshCloak marks. In prod the key comes from CLOAK_KEY.
config :folio, Folio.Vault,
  ciphers: [
    default:
      {Cloak.Ciphers.AES.GCM,
       tag: "AES.GCM.V1", key: "test-only-not-a-secret-32-bytes-", iv_length: 12}
  ]

config :ash,
  policies: [show_policy_breakdowns?: true],
  keyset_signing_secret: "test-only-not-a-secret-test-only-not-a-secret",
  disable_async?: true

# Configure your database. The connection settings are in config/runtime.exs;
# `mix test` points DATABASE_URL at a throwaway container.
config :folio, Folio.Repo,
  pool: Ecto.Adapters.SQL.Sandbox,
  pool_size: System.schedulers_online() * 2

# We don't run a server during test. If one is required,
# you can enable the server option below.
config :folio, FolioWeb.Endpoint,
  http: [ip: {127, 0, 0, 1}, port: 4002],
  secret_key_base: "test-only-not-a-secret-test-only-not-a-secret-test-only-not-a-secret-",
  server: false

# Initialize plugs at runtime for faster test compilation
config :phoenix, :plug_init_mode, :runtime

# Enable helpful, but potentially expensive runtime checks
config :phoenix_live_view,
  enable_expensive_runtime_checks: true

# Sort query params output of verified routes for robust url comparisons
config :phoenix,
  sort_verified_routes_query_params: true
