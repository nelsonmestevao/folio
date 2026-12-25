defmodule FolioWeb.Router do
  @moduledoc false

  use FolioWeb, :router
  use AshAuthentication.Phoenix.Router

  import AshAdmin.Router
  import AshAuthentication.Plug.Helpers
  import Oban.Web.Router
  import Phoenix.LiveDashboard.Router

  # Where a page may load content from: only our own server.
  # One literal string, so Sobelow can read it.
  @app_headers %{
    "content-security-policy" =>
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
  }

  # The same, except that LiveDashboard, Oban Web and AshAdmin put inline
  # scripts and styles on their pages (they can take a nonce, but a fixed header
  # has none), and LiveDashboard loads a font from a data: URL.
  @sysadmin_headers %{
    "content-security-policy" =>
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
  }

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :fetch_live_flash
    plug :put_root_layout, html: {FolioWeb.Layouts, :root}
    plug :protect_from_forgery
    plug :put_secure_browser_headers, @app_headers
    plug :load_from_session, otp_app: :folio
    plug :set_actor, :user
  end

  # The tools under /sysadmin. Basic auth runs first, so a request without the
  # password never reaches the session, and gets the same 404 or 401 whatever
  # it accepts.
  pipeline :sysadmin do
    plug FolioWeb.Plugs.RequireSysadmin
    plug :accepts, ["html"]
    plug :fetch_session
    plug :fetch_live_flash
    plug :protect_from_forgery
    plug :put_secure_browser_headers, @sysadmin_headers
  end

  scope "/sysadmin" do
    pipe_through :sysadmin

    get "/", FolioWeb.SysadminController, :index
    live_dashboard "/dashboard", metrics: FolioWeb.Telemetry
    oban_dashboard("/oban")
    ash_admin "/admin"
  end

  scope "/", FolioWeb do
    pipe_through :browser

    get "/", PageController, :home

    # The generated TypeScript client calls this
    post "/rpc/run", AshTypescriptRpcController, :run
  end
end
