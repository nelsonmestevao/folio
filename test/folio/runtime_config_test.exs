defmodule Folio.RuntimeConfigTest do
  # Changes the system's environment, which is global.
  use ExUnit.Case, async: false

  @google ~w(GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_REDIRECT_URI)

  setup do
    set(%{
      "DATABASE_URL" => "ecto://u:p@localhost/x",
      "SECRET_KEY_BASE" => String.duplicate("x", 64),
      "TOKEN_SIGNING_SECRET" => String.duplicate("x", 64),
      "STORAGE_PATH" => "/srv/folio",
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

  test "production keeps the books' files where STORAGE_PATH says" do
    assert config(:prod)[Folio.Storage.Service] == [root: "/srv/folio"]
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
