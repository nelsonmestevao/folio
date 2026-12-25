defmodule FolioWeb.AshTypescriptRpcController do
  @moduledoc """
  The endpoint the generated TypeScript client calls. Anyone may call it, so a
  request that would take Ash long to look at is refused first.
  """
  use FolioWeb, :controller

  alias FolioWeb.SmallShape

  def run(conn, params) do
    if SmallShape.small?(params) do
      AshRpc.Plug.run(conn, AshTypescript.RpcProfile)
    else
      conn |> put_status(413) |> json(%{success: false, errors: [too_large()]})
    end
  end

  # In the form of the client's other errors
  defp too_large do
    %{
      type: "too_large",
      message: "The request is too large.",
      shortMessage: "Too large",
      vars: %{},
      fields: [],
      path: []
    }
  end
end
