defmodule FolioWeb.PageController do
  @moduledoc """
  Serves the one page of the app. React draws the rest, from `app/app.tsx`.
  """
  use FolioWeb, :controller

  def home(conn, _params) do
    render(conn, :home)
  end
end
