defmodule FolioWeb.AuthControllerTest do
  use FolioWeb.ConnCase, async: true

  import ExUnit.CaptureLog
  import Folio.Fixtures

  alias Folio.Accounts.User
  alias FolioWeb.FakeGoogle

  # Goes to Google, and gives the answer it would send for `person`.
  defp ask_google(conn, person, path \\ ~p"/auth/user/google") do
    conn = get(conn, path)
    query = conn |> redirected_to() |> URI.parse() |> Map.fetch!(:query) |> URI.decode_query()
    {conn, %{"code" => FakeGoogle.code(query, person), "state" => query["state"]}, query}
  end

  defp answer(conn, params), do: get(conn, ~p"/auth/user/google/callback?#{params}")

  defp log_in(conn, person, path \\ ~p"/auth/user/google") do
    {conn, params, _query} = ask_google(conn, person, path)
    answer(conn, params)
  end

  defp claims(token) do
    [_, claims, _] = String.split(token, ".")
    claims |> Base.url_decode64!(padding: false) |> Jason.decode!()
  end

  defp current_user(conn), do: get(conn, ~p"/").assigns.current_user

  # Opens the page, whose session belongs with the token.
  defp open_with_csrf_token(conn) do
    conn = get(conn, ~p"/")

    [token] =
      conn
      |> html_response(200)
      |> LazyHTML.from_document()
      |> LazyHTML.query("meta[name=csrf-token]")
      |> LazyHTML.attribute("content")

    {conn, token}
  end

  # Tests skip the CSRF check unless they ask for it.
  defp check_csrf(conn), do: conn |> recycle() |> put_private(:plug_skip_csrf_protection, false)

  @email_advice "needs an email address that Google has verified"

  # Only a refused email gets the advice about it.
  defp refused(conn, params, opts \\ []) do
    log =
      capture_log(fn ->
        conn = answer(conn, params)
        page = html_response(conn, 401)
        assert page =~ "The sign-in did not work"
        assert page =~ @email_advice == Keyword.get(opts, :email_advice, false)
        assert current_user(conn) == nil
      end)

    assert log =~ "Sign-in with Google failed"
    log
  end

  describe "signing in" do
    test "asks Google with a state, a nonce and a code challenge", %{conn: conn} do
      {_conn, _params, query} = ask_google(conn, google_person())

      assert byte_size(query["state"]) >= 32
      assert byte_size(query["nonce"]) >= 16
      assert %{"code_challenge_method" => "S256", "code_challenge" => _} = query
      assert query["redirect_uri"] == "http://localhost:4002/auth/user/google/callback"
      assert Enum.sort(String.split(query["scope"])) == ~w(email openid profile)
    end

    test "makes a user and a session", %{conn: conn} do
      conn = log_in(conn, google_person(email: "ada@example.com"))

      assert redirected_to(conn) == "/"
      assert %User{email: "ada@example.com"} = current_user(conn)
    end

    test "the cookie lasts as long as the token in it", %{conn: conn} do
      conn = log_in(conn, google_person())
      %{"exp" => ends, "iat" => begins} = conn |> get_session("user_token") |> claims()

      assert conn.resp_cookies["_folio_key"].max_age == ends - begins
    end

    test "an unverified email is refused", %{conn: conn} do
      {conn, params, _} = ask_google(conn, google_person(email_verified: false))
      refused(conn, params, email_advice: true)
    end

    test "a bad answer leaves someone signed in, and the page doesn't deny it", %{conn: conn} do
      conn = log_in(conn, google_person())

      capture_log(fn ->
        conn = answer(conn, %{"code" => "old", "state" => "old"})
        page = html_response(conn, 401)

        assert page =~ "The sign-in did not work"
        refute page =~ "not signed in"
        assert %User{} = current_user(conn)
      end)
    end

    test "an answer with another state is refused", %{conn: conn} do
      {conn, params, _} = ask_google(conn, google_person())
      refused(conn, %{params | "state" => "wrong"})
    end

    test "an answer nobody asked for is refused", %{conn: conn} do
      {_conn, params, _} = ask_google(conn, google_person())
      refused(build_conn(), params)
    end

    test "an answer works only once", %{conn: conn} do
      {conn, params, _} = ask_google(conn, google_person())
      conn = conn |> answer(params) |> delete(~p"/sign-out")
      refused(conn, params)
    end

    test "an ID token with another nonce is refused", %{conn: conn} do
      person = google_person()
      {conn, params, query} = ask_google(conn, person)
      code = FakeGoogle.code(%{query | "nonce" => "another"}, person)

      assert refused(conn, %{params | "code" => code}) =~ "nonce"
    end

    test "a code made for another browser is refused", %{conn: conn} do
      person = google_person()
      {_, %{"code" => stolen}, _} = ask_google(build_conn(), person)
      {conn, params, _} = ask_google(conn, person)

      refused(conn, %{params | "code" => stolen})
    end

    test "someone who cancels at Google goes back to where they were", %{conn: conn} do
      {conn, params, _} =
        ask_google(conn, google_person(), "/auth/user/google?return_to=/?book=1")

      conn = answer(conn, %{"error" => "access_denied", "state" => params["state"]})

      assert redirected_to(conn) == "/?book=1"
      assert current_user(conn) == nil
    end

    test "keeps nothing of the session from before", %{conn: conn} do
      conn = init_test_session(conn, planted: "by someone else")
      {conn, before} = open_with_csrf_token(conn)
      conn = log_in(conn, google_person())

      assert get_session(conn, :planted) == nil
      assert get_session(conn, "user/google") == nil
      assert conn.private.plug_session_info == :renew

      # The page gives this session a CSRF token of its own.
      {conn, _new} = open_with_csrf_token(conn)

      assert_raise Plug.CSRFProtection.InvalidCSRFTokenError, fn ->
        conn |> check_csrf() |> put_req_header("x-csrf-token", before) |> delete(~p"/sign-out")
      end
    end

    test "as someone else ends the first session", %{conn: conn} do
      conn = log_in(conn, google_person())
      token = get_session(conn, "user_token")
      conn = log_in(conn, google_person())

      assert get_session(conn, "user_token") != token
      assert build_conn() |> init_test_session(%{"user_token" => token}) |> current_user() == nil
    end
  end

  describe "return_to" do
    test "leads back to the page the person came from", %{conn: conn} do
      conn = log_in(conn, google_person(), ~p"/auth/user/google?#{[return_to: "/?a=1&b=2"]}")
      assert redirected_to(conn) == "/?a=1&b=2"
    end

    test "is ignored when it leads to another site", %{conn: conn} do
      for path <- [
            "https://example.org",
            "//example.org",
            "/\\example.org",
            "/\t/example.org",
            "/%09/example.org",
            "javascript:alert(1)",
            "example.org",
            ""
          ] do
        conn = log_in(conn, google_person(), ~p"/auth/user/google?#{[return_to: path]}")
        assert redirected_to(conn) == "/", "went to #{path}"
      end
    end

    test "is ignored when a header can't hold it", %{conn: conn} do
      conn = log_in(conn, google_person(), "/auth/user/google?return_to=/%00x")
      assert redirected_to(conn) == "/"
    end

    test "is ignored when it is too long for the session cookie", %{conn: conn} do
      path = "/" <> String.duplicate("a", 4_000)
      conn = log_in(conn, google_person(), ~p"/auth/user/google?#{[return_to: path]}")
      assert redirected_to(conn) == "/"
    end

    test "is ignored when it isn't text", %{conn: conn} do
      conn = log_in(conn, google_person(), "/auth/user/google?return_to[]=/x")
      assert redirected_to(conn) == "/"
    end

    test "in Google's answer is ignored", %{conn: conn} do
      {conn, params, _} = ask_google(conn, google_person())
      assert conn |> answer(Map.put(params, "return_to", "/x")) |> redirected_to() == "/"
    end

    test "is forgotten by the next sign-in", %{conn: conn} do
      conn = get(conn, "/auth/user/google?return_to=/old")
      assert conn |> log_in(google_person()) |> redirected_to() == "/"
    end
  end

  describe "signing out" do
    test "ends the session, and its token stops working", %{conn: conn} do
      conn = log_in(conn, google_person())
      token = get_session(conn, "user_token")
      stolen = init_test_session(build_conn(), %{"user_token" => token})
      assert %User{} = current_user(stolen)

      conn = delete(conn, ~p"/sign-out")

      assert redirected_to(conn) == "/"
      assert get_session(conn) == %{}
      assert current_user(conn) == nil
      assert current_user(stolen) == nil
    end

    test "needs the CSRF token", %{conn: conn} do
      conn = log_in(conn, google_person())

      assert_raise Plug.CSRFProtection.InvalidCSRFTokenError, fn ->
        conn |> check_csrf() |> delete(~p"/sign-out")
      end

      assert %User{} = current_user(conn)
      {conn, token} = open_with_csrf_token(conn)

      conn =
        conn
        |> check_csrf()
        |> post("/sign-out", %{"_method" => "delete", "_csrf_token" => token})

      assert redirected_to(conn) == "/"
    end

    test "doesn't happen by a link", %{conn: conn} do
      assert conn |> get("/sign-out") |> response(404)
    end

    test "is fine when signed out already", %{conn: conn} do
      assert conn |> delete(~p"/sign-out") |> redirected_to() == "/"
    end
  end
end
