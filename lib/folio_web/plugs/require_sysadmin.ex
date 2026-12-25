defmodule FolioWeb.Plugs.RequireSysadmin do
  @moduledoc """
  Guards the tools under `/sysadmin` with HTTP basic auth.

  Sysadmins are not app users. They sign in with the one username and password
  in `config :folio, :sysadmin_auth`, which `config/runtime.exs` reads from
  `AUTH_USERNAME` and `AUTH_PASSWORD`. While either is missing,
  every request gets the 404 of an unknown URL, so a deploy without them shows
  no tools.
  """

  @behaviour Plug

  @impl true
  def init(opts), do: opts

  @impl true
  def call(conn, _opts) do
    auth = Application.get_env(:folio, :sysadmin_auth, [])

    case {auth[:username], auth[:password]} do
      {username, password} when username in [nil, ""] or password in [nil, ""] ->
        raise Phoenix.Router.NoRouteError, conn: conn, router: FolioWeb.Router

      {username, password} ->
        Plug.BasicAuth.basic_auth(conn, username: username, password: password, realm: "Sysadmin")
    end
  end
end
