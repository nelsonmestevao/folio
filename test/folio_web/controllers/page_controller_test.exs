defmodule FolioWeb.PageControllerTest do
  use FolioWeb.ConnCase, async: true

  test "/ holds the React root and loads the app", %{conn: conn} do
    document = conn |> get(~p"/") |> html_response(200) |> LazyHTML.from_document()

    assert Enum.count(LazyHTML.query(document, "#app")) == 1
    assert Enum.count(LazyHTML.query(document, "script[type=module][src='/assets/app.js']")) == 1
    assert Enum.count(LazyHTML.query(document, "meta[name=csrf-token]")) == 1
  end

  test "/ runs only scripts from our server", %{conn: conn} do
    [policy] = conn |> get(~p"/") |> get_resp_header("content-security-policy")

    assert policy =~ "script-src 'self';"
    assert policy =~ "object-src 'none'"
  end
end
