defmodule FolioWeb do
  @moduledoc false

  # `use FolioWeb, :controller` and the like run the matching function below in
  # every controller, component and so on. Keep them to imports, uses and
  # aliases. Put a helper function in its own module and import it here.

  def static_paths, do: ~w(assets fonts icons manifest.webmanifest media pdfjs robots.txt sw.js)

  def router do
    quote do
      use Phoenix.Router, helpers: false

      # Import common connection and controller functions to use in pipelines
      import Plug.Conn
      import Phoenix.Controller
      import Phoenix.LiveView.Router
    end
  end

  def controller do
    quote do
      use Phoenix.Controller, formats: [:html, :json]

      use Gettext, backend: FolioWeb.Gettext

      import Plug.Conn

      unquote(verified_routes())
    end
  end

  def html do
    quote do
      use Phoenix.Component

      # Import convenience functions from controllers
      import Phoenix.Controller,
        only: [get_csrf_token: 0, view_module: 1, view_template: 1]

      # Include general helpers for rendering HTML
      unquote(html_helpers())
    end
  end

  defp html_helpers do
    quote do
      # Translation
      use Gettext, backend: FolioWeb.Gettext

      # HTML escaping functionality
      import Phoenix.HTML

      # Common modules used in templates
      alias FolioWeb.Layouts

      # Routes generation with the ~p sigil
      unquote(verified_routes())
    end
  end

  def verified_routes do
    quote do
      use Phoenix.VerifiedRoutes,
        endpoint: FolioWeb.Endpoint,
        router: FolioWeb.Router,
        statics: FolioWeb.static_paths()
    end
  end

  @doc """
  When used, dispatch to the appropriate controller/html/etc.
  """
  defmacro __using__(which) when is_atom(which) do
    apply(__MODULE__, which, [])
  end
end
