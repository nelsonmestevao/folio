import Config

# Jobs run only when a test asks for them (see Oban.Testing).
config :folio, Oban, testing: :manual
config :folio, token_signing_secret: "test-only-not-a-secret-test-only-not-a-secret"

# Tests sign in through FolioWeb.FakeGoogle, at the address of this endpoint.
config :folio, :google,
  base_url: "http://localhost:4002/fake-google",
  client_id: "fake-id",
  client_secret: "fake-secret",
  redirect_uri: "http://localhost:4002/auth/user/google/callback"

# No server runs during `mix test`, so requests to the fake Google skip HTTP.
config :ash_authentication, http_adapter: {FolioWeb.FakeGoogleAdapter, []}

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

# Each run keeps its books' files in a folder of its own. test/test_helper.exs
# deletes it.
config :folio, Folio.Storage.Service,
  root:
    Path.expand(
      "../tmp/storage/test-#{Base.url_encode64(:crypto.strong_rand_bytes(9))}",
      __DIR__
    )

# The dictionaries come from files in test/support, never over the network.
config :folio, Folio.Dictionaries.Source, plug: Folio.DictionarySite

config :ash,
  policies: [show_policy_breakdowns?: true],
  keyset_signing_secret: "test-only-not-a-secret-test-only-not-a-secret",
  disable_async?: true

# Configure your database. The connection settings are in config/runtime.exs;
# `mix test` names a throwaway container in TEST_CONTAINER_URL.
config :folio, Folio.Repo,
  pool: Ecto.Adapters.SQL.Sandbox,
  pool_size: System.schedulers_online() * 2

# Enables the `Phoenix.Ecto.SQL.Sandbox` plug in the endpoint, so the browser
# tests can share the test process' sandboxed connection with the server.
config :folio, sql_sandbox: true

config :phoenix_test,
  otp_app: :folio,
  endpoint: FolioWeb.Endpoint

# No server runs during a normal test run. `mix test.e2e` changes this to
# `server: true` in config/runtime.exs.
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
