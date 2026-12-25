defmodule FolioWeb.AshTypescriptRpcControllerTest do
  use FolioWeb.ConnCase, async: true

  test "an action that doesn't exist is an error, not a crash", %{conn: conn} do
    conn = post(conn, ~p"/rpc/run", %{"action" => "nope", "fields" => []})

    assert %{"success" => false} = json_response(conn, 200)
  end
end
