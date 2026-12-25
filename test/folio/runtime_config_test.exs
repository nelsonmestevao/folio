defmodule Folio.RuntimeConfigTest do
  # Changes the system's environment, which is global.
  use ExUnit.Case, async: false

  @google ~w(GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_REDIRECT_URI)

  @moduletag :tmp_dir

  setup %{tmp_dir: storage} do
    set(%{
      "DATABASE_URL" => "ecto://u:p@localhost/x",
      "SECRET_KEY_BASE" => String.duplicate("x", 64),
      "TOKEN_SIGNING_SECRET" => String.duplicate("x", 64),
      "STORAGE_PATH" => storage,
      "PHX_HOST" => "folio.example",
      "AUTH_USERNAME" => nil,
      "AUTH_PASSWORD" => nil,
      "CLOAK_KEY" => Base.encode64(String.duplicate("x", 32)),
      "GOOGLE_CLIENT_ID" => "id",
      "GOOGLE_CLIENT_SECRET" => "secret",
      "GOOGLE_REDIRECT_URI" => "https://folio.example/auth/user/google/callback"
    })
  end

  defp set(variables) do
    old = Map.new(variables, fn {name, _} -> {name, System.get_env(name)} end)
    on_exit(fn -> System.put_env(old) end)
    System.put_env(variables)
  end

  defp read(env), do: config(env)[:google]
  defp config(env), do: Config.Reader.read!("config/runtime.exs", env: env)[:folio]

  test "production uses the real Google" do
    assert Enum.sort(read(:prod)) == [
             base_url: "https://accounts.google.com",
             client_id: "id",
             client_secret: "secret",
             redirect_uri: "https://folio.example/auth/user/google/callback"
           ]
  end

  for name <- @google, value <- [nil, ""] do
    test "production does not start when #{name} is #{inspect(value)}" do
      set(%{unquote(name) => unquote(value)})

      assert_raise RuntimeError, ~r/#{unquote(name)} is missing/, fn -> read(:prod) end
    end
  end

  test "production keeps the books' files where STORAGE_PATH says", %{tmp_dir: storage} do
    assert config(:prod)[Folio.Storage.Service] == [root: storage]
  end

  test "production makes no folder for STORAGE_PATH: a disk may be missing", %{tmp_dir: tmp} do
    folder = Path.join(tmp, "not-there")
    set(%{"STORAGE_PATH" => folder})

    assert_raise RuntimeError, ~r/STORAGE_PATH.*does not exist/s, fn -> config(:prod) end
    refute File.exists?(folder)
  end

  test "production does not start when STORAGE_PATH is a file", %{tmp_dir: tmp} do
    file = Path.join(tmp, "file")
    File.write!(file, "")
    set(%{"STORAGE_PATH" => file})
    assert_raise RuntimeError, ~r/STORAGE_PATH.*not a folder/s, fn -> config(:prod) end
  end

  test "production does not start when it can't write to STORAGE_PATH", %{tmp_dir: tmp} do
    folder = Path.join(tmp, "locked")
    File.mkdir!(folder)
    File.chmod!(folder, 0o500)
    set(%{"STORAGE_PATH" => folder})
    assert_raise RuntimeError, ~r/STORAGE_PATH.*can't write/s, fn -> config(:prod) end
  end

  test "production is at PHX_HOST" do
    assert config(:prod)[FolioWeb.Endpoint][:url][:host] == "folio.example"
  end

  test "the tools at /sysadmin need a long password, or none to be off" do
    auth = &config(:prod)[:sysadmin_auth][&1]
    assert auth.(:password) in [nil, ""]

    set(%{"AUTH_USERNAME" => "me", "AUTH_PASSWORD" => ""})
    assert auth.(:password) in [nil, ""]

    set(%{"AUTH_PASSWORD" => "fifteen letters"})
    error = assert_raise RuntimeError, ~r/AUTH_PASSWORD/, fn -> config(:prod) end
    refute error.message =~ "fifteen letters"

    set(%{"AUTH_PASSWORD" => "sixteen letters!"})
    assert auth.(:password) == "sixteen letters!"
  end

  for value <- [nil, ""] do
    test "production does not start when STORAGE_PATH is #{inspect(value)}" do
      set(%{"STORAGE_PATH" => unquote(value)})
      assert_raise RuntimeError, ~r/STORAGE_PATH is missing/, fn -> read(:prod) end
    end
  end

  # Each needed variable, and the values that production refuses
  for {name, values} <- %{
        "DATABASE_URL" => [nil, ""],
        "PHX_HOST" => [nil, ""],
        "SECRET_KEY_BASE" => [nil, "", String.duplicate("x", 63)],
        "TOKEN_SIGNING_SECRET" => [nil, "", String.duplicate("x", 63)],
        "CLOAK_KEY" => [
          nil,
          "",
          "not Base64!",
          Base.encode64(String.duplicate("x", 16)),
          Base.encode64(String.duplicate("x", 33))
        ]
      },
      value <- values do
    test "production does not start when #{name} is #{inspect(value)}" do
      set(%{unquote(name) => unquote(value)})

      error = assert_raise RuntimeError, fn -> config(:prod) end
      assert error.message =~ unquote(name)
      # The message can end up in a log
      if unquote(value) not in [nil, ""], do: refute(error.message =~ unquote(value))
    end
  end

  test "tests have no server to talk to unless mix test started one, whatever else is set" do
    set(%{
      "TEST_CONTAINER_URL" => nil,
      "DATABASE_URL" => "ecto://u:p@localhost/folio_dev",
      "DB_HOST" => "localhost",
      "DB_PORT" => "5435"
    })

    repo = config(:test)[Folio.Repo]

    assert repo[:url] == nil
    assert repo[:hostname] =~ ~r/\.invalid$/
    assert_raise Mix.Error, ~r/Run the tests with `mix test`/, fn -> check_database(repo) end
  end

  test "tests use the database that mix test started" do
    set(%{"TEST_CONTAINER_URL" => "ecto://u:p@localhost/container"})
    repo = config(:test)[Folio.Repo]

    assert repo[:url] == "ecto://u:p@localhost/container"
    assert check_database(repo) == :ok
  end

  test "a .env file can't name the tests' database, however often the config is read",
       %{tmp_dir: tmp} do
    set(%{"TEST_CONTAINER_URL" => nil})
    config = Path.expand("config/runtime.exs")
    File.write!(Path.join(tmp, ".env"), "TEST_CONTAINER_URL=ecto://u:p@localhost/books\n")

    File.cd!(tmp, fn ->
      for _ <- 1..2,
          do: assert(Config.Reader.read!(config, env: :test)[:folio][Folio.Repo][:url] == nil)
    end)
  end

  # The first step of the alias that `mix test` ends in
  defp check_database(repo) do
    [check | _] = Mix.Project.config()[:aliases][:"test.run"]
    old = Application.fetch_env!(:folio, Folio.Repo)
    Application.put_env(:folio, Folio.Repo, repo)
    on_exit(fn -> Application.put_env(:folio, Folio.Repo, old) end)
    check.([])
  end

  test "a test run never uses STORAGE_PATH, so it can't touch real files" do
    assert config(:test)[Folio.Storage.Service] == nil
    assert Folio.Storage.Service.root() =~ "tmp/storage/test-"
  end
end
