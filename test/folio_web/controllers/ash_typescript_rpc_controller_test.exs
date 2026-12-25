defmodule FolioWeb.AshTypescriptRpcControllerTest do
  use FolioWeb.ConnCase, async: true

  import Folio.Fixtures

  defp run(conn, action, fields) do
    conn |> post(~p"/rpc/run", %{"action" => action, "fields" => fields}) |> json_response(200)
  end

  test "an action that doesn't exist is an error, not a crash", %{conn: conn} do
    assert %{"success" => false} = run(conn, "nope", [])
  end

  test "a caller may ask for JSON, and a wrong CSRF token is refused", %{conn: conn} do
    conn = put_req_header(conn, "accept", "application/json")
    assert %{"success" => true} = run(conn, "current_user", ["id"])

    assert_error_sent 403, fn ->
      conn
      |> put_private(:plug_skip_csrf_protection, false)
      |> post(~p"/rpc/run", %{"action" => "current_user", "fields" => ["id"]})
    end
  end

  describe "current_user" do
    @fields ~w(id email name avatarUrl)

    test "is null when signed out", %{conn: conn} do
      user()

      assert run(conn, "current_user", @fields) == %{"success" => true, "data" => nil}
    end

    test "is the person who signed in", %{conn: conn} do
      user()
      me = user()

      assert conn |> sign_in(me) |> run("current_user", @fields) == %{
               "success" => true,
               "data" => %{
                 "id" => me.id,
                 "email" => me.email,
                 "name" => me.name,
                 "avatarUrl" => me.avatar_url
               }
             }
    end
  end
end
