defmodule Folio.Annotations.Mark.Actions.Import do
  @moduledoc """
  Adds the notes of a backup to a book, next to those that are there.
  """

  use Ash.Resource.Actions.Implementation

  alias Ash.Error.Action.InvalidArgument
  alias Folio.Annotations.Bookmark
  alias Folio.Annotations.Mark
  alias Folio.Annotations.Mark.Room
  alias Folio.Annotations.Mark.Turn
  alias Folio.Annotations.Strokes

  require Ash.Query

  @impl true
  def run(%{arguments: %{book_id: book_id} = arguments}, _opts, context) do
    opts = Ash.Context.to_opts(context)
    marks = Enum.reject(arguments.marks, &Strokes.empty?(&1.strokes))

    with :ok <- once(marks, :marks),
         :ok <- once(arguments.bookmarks, :bookmarks),
         :ok <- Turn.take(book_id, context.actor),
         marks = without_there(marks, book_id, opts),
         :ok <- Room.check(book_id, Enum.map(marks, & &1.strokes), [], opts),
         :ok <- add(Mark, marks, book_id, opts) do
      add(Bookmark, arguments.bookmarks, book_id, opts)
    end
  end

  # Postgres can't add a row and find it there in the same step.
  defp once(notes, field) do
    if Enum.uniq_by(notes, & &1.page) == notes,
      do: :ok,
      else:
        {:error,
         InvalidArgument.exception(field: field, message: "The same page is in there twice.")}
  end

  # They would not be added, so they must not count for the limit either.
  defp without_there(marks, book_id, opts) do
    there =
      Mark
      |> Ash.Query.filter(book_id == ^book_id)
      |> Ash.Query.select([:page])
      |> Ash.read!(opts)
      |> MapSet.new(& &1.page)

    Enum.reject(marks, &(&1.page in there))
  end

  defp add(resource, notes, book_id, opts) do
    result =
      notes
      |> Enum.map(&Map.put(&1, :book_id, book_id))
      |> Ash.bulk_create(resource, :add, [batch_size: 1000, stop_on_error?: true] ++ opts)

    case result do
      %{status: :success} -> :ok
      %{errors: errors} -> {:error, errors}
    end
  end
end
