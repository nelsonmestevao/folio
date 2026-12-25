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

  test "a test run never uses STORAGE_PATH, so it can't touch real files" do
    assert config(:test)[Folio.Storage.Service] == nil
    assert Folio.Storage.Service.root() =~ "tmp/storage/test-"
  end
end
