defmodule FolioWeb.AshTypescriptRpcController do
  @moduledoc """
  The endpoint the generated TypeScript client calls.
  """
  use FolioWeb, :controller

  def run(conn, _params), do: AshRpc.Plug.run(conn, AshTypescript.RpcProfile)
end
