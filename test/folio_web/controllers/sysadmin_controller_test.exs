defmodule FolioWeb.SysadminControllerTest do
  # One test changes the :sysadmin_auth config, which is global.
  use FolioWeb.ConnCase, async: false

  defp authorize(conn, password \\ Application.fetch_env!(:folio, :sysadmin_auth)[:password]) do
    put_req_header(conn, "authorization", Plug.BasicAuth.encode_basic_auth("sysadmin", password))
  end

  describe "without the password" do
    for path <- ~w(/sysadmin /sysadmin/dashboard /sysadmin/oban /sysadmin/admin) do
      test "#{path} asks for it", %{conn: conn} do
        conn = get(conn, unquote(path))

        assert response(conn, 401)
        assert get_resp_header(conn, "www-authenticate") == [~s(Basic realm="Sysadmin")]
      end
    end

    test "a wrong password gets nothing", %{conn: conn} do
      assert conn |> authorize("wrong") |> get(~p"/sysadmin") |> response(401)
    end

    test "a request that doesn't accept HTML is asked for it too", %{conn: conn} do
      conn = conn |> put_req_header("accept", "application/json") |> get(~p"/sysadmin")

      assert response(conn, 401)
    end
  end

  describe "with the password" do
    test "/sysadmin links to each tool", %{conn: conn} do
      html = conn |> authorize() |> get(~p"/sysadmin") |> html_response(200)

      assert html =~ ~s(href="/sysadmin/dashboard")
      assert html =~ ~s(href="/sysadmin/oban")
      assert html =~ ~s(href="/sysadmin/admin")
    end

    # Not Oban Web: Oban runs in manual testing mode here, which doesn't start
    # the Oban.Met metrics it needs to mount.
    test "LiveDashboard and AshAdmin open", %{conn: conn} do
      for path <- ~w(/sysadmin/dashboard/home /sysadmin/admin) do
        assert conn |> authorize() |> get(path) |> html_response(200)
      end
    end

    # Without os_mon, LiveDashboard sends this page back to its home page.
    test "LiveDashboard shows the server's CPU, memory and disks", %{conn: conn} do
      assert conn |> authorize() |> get(~p"/sysadmin/dashboard/os_mon") |> html_response(200)
    end
  end

  # The 401 tests above show that every page goes through the same check.
  test "/sysadmin answers 404 until a password is set", %{conn: conn} do
    old = Application.fetch_env!(:folio, :sysadmin_auth)
    on_exit(fn -> Application.put_env(:folio, :sysadmin_auth, old) end)
    Application.put_env(:folio, :sysadmin_auth, username: "sysadmin", password: "")

    # Basic auth alone would let this empty password in.
    assert conn |> authorize("") |> get(~p"/sysadmin") |> response(404)
  end
end
