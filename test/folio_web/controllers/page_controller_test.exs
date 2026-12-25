defmodule FolioWeb.PageControllerTest do
  use FolioWeb.ConnCase, async: true

  test "/ holds the React root and loads the app", %{conn: conn} do
    document = conn |> get(~p"/") |> html_response(200) |> LazyHTML.from_document()

    assert Enum.count(LazyHTML.query(document, "#app")) == 1
    assert Enum.count(LazyHTML.query(document, "script[type=module][src='/assets/app.js']")) == 1
    assert Enum.count(LazyHTML.query(document, "meta[name=csrf-token]")) == 1
  end

  test "/ has what a home screen needs", %{conn: conn} do
    document = conn |> get(~p"/") |> html_response(200) |> LazyHTML.from_document()

    for selector <- [
          "link[rel=manifest][href='/manifest.webmanifest']",
          "link[rel=icon][href='/icons/icon-192.png']",
          "link[rel='apple-touch-icon'][href='/icons/icon-180.png']"
        ] do
      assert Enum.count(LazyHTML.query(document, selector)) == 1, "no #{selector}"
    end
  end

  test "/ runs only scripts from our server", %{conn: conn} do
    [policy] = conn |> get(~p"/") |> get_resp_header("content-security-policy")

    assert policy =~ "script-src 'self';"
    assert policy =~ "style-src 'self';"
    refute policy =~ "style-src-attr"
    assert policy =~ "object-src 'none'"
    # The pictures of the people who sign in with Google, and no others.
    assert policy =~ "img-src 'self' blob: https://lh3.googleusercontent.com;"
  end
end
