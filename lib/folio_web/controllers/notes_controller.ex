defmodule FolioWeb.NotesController do
  @moduledoc """
  `POST /rpc/notes`: the RPC calls `put_mark` and `import_notes`, whose strokes
  are too large for `POST /rpc/run`. What goes in and comes out is the same.

  The body is read only for someone who is signed in, so the CSRF token has to be
  in the `x-csrf-token` header. A wrong one counts as signed out.

  Besides what `/rpc/run` answers, it can be 400 (not one of the two calls), 401
  (signed out) or 413 (too large).
  """

  use FolioWeb, :controller

  alias Folio.Annotations.Strokes
  alias FolioWeb.RequestBody
  alias FolioWeb.RpcError
  alias FolioWeb.SmallShape

  # A full page, and as much for the rest as any other request may have.
  @max_body Strokes.max_bytes() + 1_000_000

  def run(%{assigns: %{current_user: %{}}} = conn, _params) do
    case RequestBody.read_json(conn, @max_body) do
      {:ok, %{"action" => action} = params, conn} when action in ~w(put_mark import_notes) ->
        # `Folio.Annotations.Strokes` checks the strokes.
        if params |> without_strokes() |> SmallShape.small?(),
          do: AshRpc.Plug.run(%{conn | params: params}, AshTypescript.RpcProfile),
          else: RpcError.too_large(conn)

      {:error, :too_large, conn} ->
        RpcError.too_large(conn)

      {_, _, conn} ->
        RpcError.bad_request(conn)
    end
  end

  def run(conn, _params), do: conn |> RequestBody.discard(@max_body) |> RpcError.unauthorized()

  defp without_strokes(%{"action" => "put_mark", "input" => %{} = input} = params),
    do: %{params | "input" => Map.delete(input, "strokes")}

  defp without_strokes(
         %{"action" => "import_notes", "input" => %{"marks" => [_ | _] = marks} = input} = params
       ) do
    marks = Enum.map(marks, &if(is_map(&1), do: Map.delete(&1, "strokes"), else: &1))
    %{params | "input" => %{input | "marks" => marks}}
  end

  defp without_strokes(params), do: params
end
