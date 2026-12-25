defmodule FolioWeb.RpcError do
  @moduledoc """
  Answers an RPC call that Ash never sees, in the form of the client's other
  errors.
  """

  import Phoenix.Controller, only: [json: 2]
  import Plug.Conn

  def too_large(conn), do: send(conn, 413, "too_large", "Too large", "The request is too large.")

  def unauthorized(conn),
    do: send(conn, 401, "unauthorized", "Signed out", "Sign in to save your notes.")

  def bad_request(conn),
    do: send(conn, 400, "bad_request", "Bad request", "The request is not one for notes.")

  defp send(conn, status, type, short, message) do
    error = %{type: type, message: message, shortMessage: short, vars: %{}, fields: [], path: []}
    conn |> put_status(status) |> json(%{success: false, errors: [error]})
  end
end
