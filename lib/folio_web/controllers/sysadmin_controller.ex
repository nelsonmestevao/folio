defmodule FolioWeb.SysadminController do
  @moduledoc """
  The start page at `/sysadmin`: links to the tools for running the app.
  `FolioWeb.Plugs.RequireSysadmin` guards it and every tool it links to.
  """
  use FolioWeb, :controller

  def index(conn, _params) do
    render(conn, :index)
  end
end
