defmodule FolioWeb.AshTypescriptRpcController do
  @moduledoc """
  The endpoint the generated TypeScript client calls. Anyone may call it, so a
  request that would take Ash long to look at is refused first.

  Calls with strokes in them go to `FolioWeb.NotesController`.
  """
  use FolioWeb, :controller

  alias FolioWeb.RpcError
  alias FolioWeb.SmallShape

  def run(conn, params) do
    if SmallShape.small?(params),
      do: AshRpc.Plug.run(conn, AshTypescript.RpcProfile),
      else: RpcError.too_large(conn)
  end
end
