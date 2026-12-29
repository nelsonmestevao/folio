defmodule FolioWeb.Router do
  @moduledoc false

  use FolioWeb, :router
  use AshAuthentication.Phoenix.Router

  import AshAdmin.Router
  import AshAuthentication.Plug.Helpers
  import Oban.Web.Router
  import Phoenix.LiveDashboard.Router

  # Where a page may load content from: only our own server, and what the app
  # needs besides. Styles in the page itself are refused too, also in a `style`
  # attribute: React and the engine set them from code, which is allowed.
  #
  # - `img-src blob:`: the small pictures of a book's pages, and the pictures
  #   in an EPUB, are images made in the browser.
  # - `img-src https://lh3.googleusercontent.com`: Google keeps the pictures of
  #   the people who sign in there. The page sends it no referrer.
  #
  # One literal string, so Sobelow can read it.
  @app_headers %{
    "content-security-policy" =>
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: https://lh3.googleusercontent.com; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
  }

  # The same, except that LiveDashboard, Oban Web and AshAdmin put inline
  # scripts and styles on their pages (they can take a nonce, but a fixed header
  # has none), and LiveDashboard loads a font from a data: URL.
  @sysadmin_headers %{
    "content-security-policy" =>
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
  }

  # A file that a stranger uploaded, or an answer with data in it, may do nothing if
  # someone opens it as a page.
  @file_headers %{
    "content-security-policy" => "default-src 'none'; sandbox; frame-ancestors 'none'"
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

  # A sign-in with Google leaves the site by a link and redirects, never by a
  # form, so `form-action 'self'` can stay as it is.
  pipeline :sign_in do
    plug FolioWeb.ReturnTo
  end

  # The calls of the page. A wrong CSRF token is a 403.
  pipeline :rpc do
    plug :accepts, ["json"]
    plug :fetch_session
    plug :protect_from_forgery
    plug :put_secure_browser_headers, @file_headers
    plug :load_from_session, otp_app: :folio
    plug :set_actor, :user
  end

  # Uploading a book. The body is still unread here, so the CSRF token has to be
  # in a header. With a wrong one the session counts as empty, and the answer is
  # the same 401 as for someone who is signed out.
  pipeline :upload do
    plug :accepts, ["json"]
    plug :fetch_session
    plug :protect_from_forgery, with: :clear_session
    plug :put_secure_browser_headers, @file_headers
    plug :load_from_session, otp_app: :folio
  end

  # Saving notes. As for an upload, the CSRF token has to be in a header, and a
  # wrong one gives the 401 of someone who is signed out.
  pipeline :notes do
    plug :accepts, ["json"]
    plug :fetch_session
    plug :protect_from_forgery, with: :clear_session
    plug :put_secure_browser_headers, @file_headers
    plug :load_from_session, otp_app: :folio
    plug :set_actor, :user
  end

  # The files of books and dictionaries are public, so no session: any cache may keep them.
  pipeline :book_files do
    plug :put_secure_browser_headers, @file_headers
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

    # Not a GET, so it needs the CSRF token
    delete "/sign-out", AuthController, :sign_out
  end

  scope "/rpc", FolioWeb do
    pipe_through :rpc

    # The generated TypeScript client calls this
    post "/run", AshTypescriptRpcController, :run
  end

  scope "/rpc", FolioWeb do
    pipe_through :notes

    # The client sends the two calls with strokes in them here (config/config.exs)
    post "/notes", NotesController, :run
  end

  scope "/books", FolioWeb do
    pipe_through :upload

    post "/", BookUploadController, :create
  end

  scope "/books/:id", FolioWeb do
    pipe_through :book_files

    get "/pdf", BookFileController, :pdf
    get "/cover", BookFileController, :cover
    get "/source", BookFileController, :source
    get "/map", BookFileController, :map
  end

  scope "/dictionaries", FolioWeb do
    pipe_through :book_files

    get "/", DictionaryController, :index
    get "/:id/:edition/:part", DictionaryController, :file
  end

  # /auth/user/google and /auth/user/google/callback
  scope "/", FolioWeb do
    pipe_through [:browser, :sign_in]

    auth_routes AuthController, Folio.Accounts.User
  end

  # In development and tests only: a prod compile leaves the module out.
  if match?({:module, _}, Code.ensure_compiled(FolioWeb.FakeGoogle)) do
    forward "/fake-google", FolioWeb.FakeGoogle
  end
end
