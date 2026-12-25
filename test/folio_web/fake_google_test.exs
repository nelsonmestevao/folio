defmodule FolioWeb.FakeGoogleTest do
  # One test changes Mix.env(), which is global.
  use FolioWeb.ConnCase, async: false

  @source "lib/folio_web/fake_google.ex"

  test "a prod compile doesn't have the module" do
    env = Mix.env()
    on_exit(fn -> Mix.env(env) end)
    Mix.env(:prod)

    assert Code.compile_file(@source) == []
  end

  test "offers two people, and a way out", %{conn: conn} do
    conn = get(conn, ~p"/auth/user/google")
    document = conn |> get(redirected_to(conn)) |> html_response(200) |> LazyHTML.from_document()

    links = document |> LazyHTML.query("a") |> LazyHTML.attribute("href")
    assert length(links) == 3

    assert Enum.all?(
             links,
             &String.starts_with?(&1, "http://localhost:4002/auth/user/google/callback?")
           )
  end

  test "sends people only to our own address", %{conn: conn} do
    location = conn |> get(~p"/auth/user/google") |> redirected_to() |> URI.parse()

    query =
      location.query
      |> URI.decode_query()
      |> Map.put("redirect_uri", "https://example.org/")
      |> URI.encode_query()

    assert conn |> get("#{location.path}?#{query}") |> response(400)
  end

  test "is gone when the real Google is set up", %{conn: conn} do
    old = Application.fetch_env!(:folio, :google)
    on_exit(fn -> Application.put_env(:folio, :google, old) end)

    Application.put_env(
      :folio,
      :google,
      Keyword.put(old, :base_url, "https://accounts.google.com")
    )

    assert conn |> get("/fake-google/.well-known/openid-configuration") |> response(404)
  end
end
