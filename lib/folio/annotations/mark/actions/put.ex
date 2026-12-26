defmodule Folio.Annotations.Mark.Actions.Put do
  @moduledoc """
  Saves the strokes of a page, or deletes them when there are none left. Only for
  someone who has seen the ones there: see `Folio.Annotations.Conflict`.
  """

  use Ash.Resource.Actions.Implementation

  alias Ash.Error.Action.InvalidArgument
  alias Folio.Annotations.Changes.CheckPage
  alias Folio.Annotations.Conflict
  alias Folio.Annotations.Mark
  alias Folio.Annotations.Mark.Room
  alias Folio.Annotations.Mark.Turn
  alias Folio.Annotations.Strokes

  require Ash.Query

  # The version of a page without strokes
  @none "none"

  @impl true
  def run(%{arguments: %{book_id: book_id, page: page} = arguments}, _opts, context) do
    opts = Ash.Context.to_opts(context)
    there = Ash.Query.filter(Mark, book_id == ^book_id and page == ^page)

    with {:ok, base} <- base(arguments.base_version),
         :ok <- CheckPage.check(book_id, page),
         :ok <- Turn.take(book_id, context.actor),
         :ok <- same(there, base, opts),
         :ok <- keeps_all(there, arguments, opts),
         {:ok, version} <- save(there, arguments, opts) do
      {:ok, %{version: version}}
    end
  end

  defp base(@none), do: {:ok, @none}

  defp base(version) do
    with :error <- Ecto.UUID.cast(version) do
      message = ~s(The version is wrong: send the one you last got, or "none".)
      {:error, InvalidArgument.exception(field: :base_version, message: message)}
    end
  end

  defp same(there, base, opts) do
    case there |> Ash.Query.select([:version]) |> Ash.read_one!(opts) do
      %{version: ^base} -> :ok
      nil when base == @none -> :ok
      _ -> {:error, Conflict.exception([])}
    end
  end

  # An older app drops the kinds of strokes that it doesn't know, and would delete them.
  defp keeps_all(_there, %{knows_typed: true, knows_lines: true}, _opts), do: :ok

  defp keeps_all(there, arguments, opts) do
    case there |> Ash.Query.select([:strokes]) |> Ash.read_one!(opts) do
      nil -> :ok
      %{strokes: strokes} -> knows_all(strokes, arguments)
    end
  end

  defp knows_all(strokes, arguments) do
    cond do
      not arguments.knows_typed and Strokes.typed?(strokes) ->
        too_old(:knows_typed, "typed notes")

      not arguments.knows_lines and Strokes.lines?(strokes) ->
        too_old(:knows_lines, "underlined words")

      true ->
        :ok
    end
  end

  defp too_old(field, what) do
    message = "This page has #{what}. Reload Folio to change it."
    {:error, InvalidArgument.exception(field: field, message: message)}
  end

  defp save(there, %{book_id: book_id, page: page, strokes: strokes}, opts) do
    if Strokes.empty?(strokes) do
      Ash.bulk_destroy!(there, :destroy, %{}, opts)
      {:ok, @none}
    else
      attrs = %{book_id: book_id, page: page, strokes: strokes}

      with :ok <- Room.check(book_id, [strokes], [page], opts),
           {:ok, mark} <- Ash.create(Mark, attrs, [action: :save] ++ opts) do
        {:ok, mark.version}
      end
    end
  end
end
