import Config

# config/runtime.exs is executed for all environments, including
# during releases. It is executed after compilation and before the
# system starts, so it is typically used to load production configuration
# and secrets from environment variables or elsewhere. Do not define
# any compile-time configuration in here, as it won't be applied.

# In development and test, load variables from `.env` and `.env.<env>` files
# (README.md lists them). Variables already set in the shell take precedence.
# Dotenvy is not a prod dependency: releases read the real environment only.
if config_env() in [:dev, :test] do
  # Set by `mix test` alone (lib/mix/tasks/with_containers.ex). Read before the
  # files are, so a line in one of them doesn't count.
  test_container_url = System.get_env("TEST_CONTAINER_URL")

  Dotenvy.source!(
    [".env", ".env.#{config_env()}", ".env.#{config_env()}.local", System.get_env()],
    # (not the tests' database: the next one to read this file would find it)
    side_effect: &(&1 |> Map.delete("TEST_CONTAINER_URL") |> System.put_env())
  )

  url = System.get_env("DATABASE_URL")

  cond do
    config_env() == :test and test_container_url not in [nil, ""] ->
      config :folio, Folio.Repo, url: test_container_url

    # DATABASE_URL and the DB_* variables can name a server with real books on
    # it, so tests don't look at them. No server has this name.
    config_env() == :test ->
      config :folio, Folio.Repo, hostname: "no-test-container.invalid"

    url ->
      config :folio, Folio.Repo, url: url

    # The Postgres started by `bin/dockerw up -d` (.config/docker/compose.dev.yml)
    true ->
      config :folio, Folio.Repo,
        username: System.get_env("DB_USERNAME", "postgres"),
        password: System.get_env("DB_PASSWORD", "postgres"),
        database: System.get_env("DB_NAME", "folio_dev"),
        hostname: System.get_env("DB_HOST", "localhost"),
        port: String.to_integer(System.get_env("DB_PORT", "5435"))
  end
end

# The basic auth for the tools at /sysadmin. Production reads the same variables
# below, but with no default. Tests use the one in config/test.exs.
if config_env() == :dev do
  config :folio, :sysadmin_auth,
    username: System.get_env("AUTH_USERNAME", "sysadmin"),
    password: System.get_env("AUTH_PASSWORD", "sysadmin")
end

# The folder that books' files are kept in. Each test run has its own instead, from
# config/test.exs.
storage_path =
  case {config_env(), System.get_env("STORAGE_PATH", "")} do
    {:test, _} ->
      nil

    {:dev, ""} ->
      "priv/storage"

    {:prod, ""} ->
      raise """
      environment variable STORAGE_PATH is missing.
      It is the folder for the books' files. It has to outlive a deploy, and be backed up.
      """

    {_, path} ->
      path
  end

# Not made here: when a disk is not there, the books would go into a folder in its place.
if config_env() == :prod do
  fault =
    case File.stat(storage_path) do
      {:ok, %{type: :directory, access: :read_write}} ->
        nil

      {:ok, %{type: :directory}} ->
        "Folio can't write to it."

      {:ok, _} ->
        "It is not a folder."

      {:error, :enoent} ->
        "It does not exist. Is its disk there? If it is new, make the folder first."

      {:error, reason} ->
        "Folio can't open it: #{:file.format_error(reason)}."
    end

  if fault, do: raise("environment variable STORAGE_PATH is #{storage_path}.\n#{fault}")
end

if storage_path do
  config :folio, Folio.Storage.Service, root: Path.expand(storage_path)
end

# Sign-in with Google. README.md says how to get these. An empty variable counts
# as a missing one.
google_env = fn name ->
  if (value = System.get_env(name)) && value != "", do: value
end

if config_env() == :dev do
  origin = "http://localhost:#{System.get_env("PORT", "4000")}"
  client_id = google_env.("GOOGLE_CLIENT_ID")

  # Without an ID, people sign in through FolioWeb.FakeGoogle.
  {base_url, client_secret} =
    if client_id do
      {"https://accounts.google.com",
       google_env.("GOOGLE_CLIENT_SECRET") ||
         raise("environment variable GOOGLE_CLIENT_SECRET is missing. GOOGLE_CLIENT_ID is set.")}
    else
      {origin <> "/fake-google", "fake-secret"}
    end

  config :folio, :google,
    base_url: base_url,
    client_id: client_id || "fake-id",
    client_secret: client_secret,
    redirect_uri: google_env.("GOOGLE_REDIRECT_URI") || origin <> "/auth/user/google/callback"
end

# ## Using releases
#
# If you use `mix release`, you need to explicitly enable the server
# by passing the PHX_SERVER=true when you start it:
#
#     PHX_SERVER=true bin/folio start
#
# Alternatively, you can use `mix phx.gen.release` to generate a `bin/server`
# script that automatically sets the env var above.
if System.get_env("PHX_SERVER") do
  config :folio, FolioWeb.Endpoint, server: true
end

default_log_level =
  case config_env() do
    :prod ->
      # Do not print debug messages in production
      "info"

    :test ->
      # Print only warnings and errors during test
      "warning"

    _ ->
      "all"
  end

config :logger, level: "LOG_LEVEL" |> System.get_env(default_log_level) |> String.to_atom()

# Not in :test, where config/test.exs sets the port
if config_env() != :test do
  config :folio, FolioWeb.Endpoint,
    http: [port: String.to_integer(System.get_env("PORT", "4000"))]
end

# Browser tests, turned on by `mix test.e2e`.
#
# This is here and not in test.exs because config/test.exs is read when Mix
# loads the project, before Mix.Tasks.Test.E2e can set E2E. That task is the
# only one to set E2E and the PW_* variables below, to "true" or not at all.
if config_env() == :test and System.get_env("E2E") == "true" do
  config :folio, FolioWeb.Endpoint, server: true

  # There is a server here, so ask the fake Google over HTTP, as in development.
  config :ash_authentication,
    http_adapter: {Assent.HTTPAdapter.Finch, supervisor: AshAuthentication.Finch}

  # Oban Web needs these metrics, which the tests' manual mode leaves out.
  config :oban_met, auto_testing_modes: [:manual]

  # The driver is the `playwright` npm package in assets/, but the browsers it
  # downloads are dynamically linked and don't run on NixOS. On Linux the dev
  # shell names one from nixpkgs instead. Elsewhere Playwright uses its own.
  executable_path =
    case System.get_env("PLAYWRIGHT_CHROMIUM_PATH") do
      path when is_binary(path) and path != "" -> [executable_path: path]
      _ -> []
    end

  config :phoenix_test,
    playwright:
      [
        browser: :chromium,
        headless: System.get_env("PW_HEADED") != "true",
        trace: System.get_env("PW_TRACE") == "true",
        trace_dir: "tmp/playwright",
        screenshot: System.get_env("PW_SCREENSHOT") == "true",
        screenshot_dir: "tmp/playwright",
        # The machines on GitHub are slow at drawing the shelf without a graphics chip.
        timeout: to_timeout(second: if(System.get_env("CI") == "true", do: 30, else: 10)),
        browser_launch_timeout: to_timeout(second: 30),
        # The shelf needs WebGL. SwiftShader draws it on the CPU, so it works,
        # and looks the same, on a machine without a graphics chip.
        browser_launch_opts: [args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]],
        # Has to be here: the browser is started by a pool, and a pool that is
        # not named falls back to defaults that win over the options above.
        browser_pools: [[id: :default_pool]],
        # There are fewer browsers than test modules, so the last ones wait until
        # others are done. That can take minutes on a small machine.
        browser_pool_checkout_timeout: to_timeout(minute: 10)
      ] ++ executable_path
end

if config_env() == :dev do
  # Reload browser tabs when matching files change.
  config :folio, FolioWeb.Endpoint,
    live_reload: [
      web_console_logger: true,
      patterns: [
        # Static assets, except user uploads
        ~r"priv/static/(?!uploads/).*\.(js|css|png|jpeg|jpg|gif|svg)$"E,
        # Gettext translations
        ~r"priv/gettext/.*\.po$"E,
        # Router, Controllers, LiveViews and LiveComponents
        ~r"lib/folio_web/router\.ex$"E,
        ~r"lib/folio_web/(controllers|live|components)/.*\.(ex|heex)$"E
      ]
    ]
end

if config_env() == :prod do
  # An empty variable counts as a missing one.
  needed = fn name, help ->
    case System.get_env(name, "") do
      "" -> raise "environment variable #{name} is missing.\n#{help}"
      value -> value
    end
  end

  # As long as what `mix phx.gen.secret` makes. A short one could be guessed.
  secret = fn name ->
    value = needed.(name, "You can generate one by calling: mix phx.gen.secret")

    if byte_size(value) < 64 do
      raise "environment variable #{name} is too short. It needs at least 64 characters.\n" <>
              "You can generate one by calling: mix phx.gen.secret"
    end

    value
  end

  database_url = needed.("DATABASE_URL", "For example: ecto://USER:PASS@HOST/DATABASE")

  maybe_ipv6 = if System.get_env("ECTO_IPV6") in ~w(true 1), do: [:inet6], else: []

  config :folio, Folio.Repo,
    # ssl: true,
    url: database_url,
    pool_size: String.to_integer(System.get_env("POOL_SIZE") || "10"),
    # For machines with several cores, consider starting multiple pools of `pool_size`
    # pool_count: 4,
    socket_options: maybe_ipv6

  # The secret key base is used to sign/encrypt cookies and other secrets.
  # A default value is used in config/dev.exs and config/test.exs but you
  # want to use a different value for prod and you most likely don't want
  # to check this value into version control, so we use an environment
  # variable instead.
  secret_key_base = secret.("SECRET_KEY_BASE")

  # Phoenix sends plain HTTP requests on to this host.
  host = needed.("PHX_HOST", "It is the name that people open Folio at, like folio.example.com")

  config :folio, :dns_cluster_query, System.get_env("DNS_CLUSTER_QUERY")

  config :folio, FolioWeb.Endpoint,
    url: [host: host, port: 443, scheme: "https"],
    http: [
      # Enable IPv6 and bind on all interfaces.
      # Set it to  {0, 0, 0, 0, 0, 0, 0, 1} for local network only access.
      # See the documentation on https://bandit.hexdocs.pm/Bandit.html#t:options/0
      # for details about using IPv6 vs IPv4 and loopback vs public addresses.
      ip: {0, 0, 0, 0, 0, 0, 0, 0}
    ],
    secret_key_base: secret_key_base

  config :ash,
    keyset_signing_secret:
      :crypto.mac(
        :hmac,
        :sha256,
        secret_key_base,
        "ash keyset signing"
      )

  config :folio, token_signing_secret: secret.("TOKEN_SIGNING_SECRET")

  # Always the real Google: no variable can point this somewhere else.
  google =
    for {key, name} <- [
          client_id: "GOOGLE_CLIENT_ID",
          client_secret: "GOOGLE_CLIENT_SECRET",
          redirect_uri: "GOOGLE_REDIRECT_URI"
        ] do
      {key,
       google_env.(name) ||
         raise("""
         environment variable #{name} is missing.
         README.md says how to make a Google client.
         """)}
    end

  config :folio, :google, [base_url: "https://accounts.google.com"] ++ google

  # Encrypts the attributes that AshCloak marks. Losing this key loses them.
  cloak_help = "You can generate one by calling: head -c 32 /dev/urandom | base64"

  cloak_key =
    case Base.decode64(needed.("CLOAK_KEY", cloak_help)) do
      {:ok, <<key::binary-size(32)>>} -> key
      _ -> raise "environment variable CLOAK_KEY is not 32 bytes in Base64.\n#{cloak_help}"
    end

  config :folio, Folio.Vault,
    ciphers: [
      default: {Cloak.Ciphers.AES.GCM, tag: "AES.GCM.V1", key: cloak_key, iv_length: 12}
    ]

  # The basic auth for the tools at /sysadmin (FolioWeb.Plugs.RequireSysadmin).
  # Without both, /sysadmin answers 404.
  # Nothing slows down someone who guesses, so the password has to be long.
  sysadmin_password = System.get_env("AUTH_PASSWORD", "")

  if sysadmin_password != "" and String.length(sysadmin_password) < 16 do
    raise "environment variable AUTH_PASSWORD is too short. It needs at least 16 characters."
  end

  config :folio, :sysadmin_auth,
    username: System.get_env("AUTH_USERNAME"),
    password: sysadmin_password

  # ## SSL Support
  #
  # To get SSL working, you will need to add the `https` key
  # to your endpoint configuration:
  #
  #     config :folio, FolioWeb.Endpoint,
  #       https: [
  #         ...,
  #         port: 443,
  #         cipher_suite: :strong,
  #         keyfile: System.get_env("SOME_APP_SSL_KEY_PATH"),
  #         certfile: System.get_env("SOME_APP_SSL_CERT_PATH")
  #       ]
  #
  # The `cipher_suite` is set to `:strong` to support only the
  # latest and more secure SSL ciphers. This means old browsers
  # and clients may not be supported. You can set it to
  # `:compatible` for wider support.
  #
  # `:keyfile` and `:certfile` expect an absolute path to the key
  # and cert in disk or a relative path inside priv, for example
  # "priv/ssl/server.key". For all supported SSL configuration
  # options, see https://plug.hexdocs.pm/Plug.SSL.html#configure/1
  #
  # We also recommend setting `force_ssl` in your config/prod.exs,
  # ensuring no data is ever sent via http, always redirecting to https:
  #
  #     config :folio, FolioWeb.Endpoint,
  #       force_ssl: [hsts: true]
  #
  # Check `Plug.SSL` for all available options in `force_ssl`.
end
