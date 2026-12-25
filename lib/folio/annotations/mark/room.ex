defmodule Folio.Annotations.Mark.Room do
  @moduledoc """
  Keeps one person's strokes in one book within the limit of `Folio.Annotations`.
  Take a `Folio.Annotations.Mark.Turn` first, or two saves at once can go over it.
  """

  alias Ash.Error.Action.InvalidArgument
  alias Folio.Annotations
  alias Folio.Annotations.Mark

  require Ash.Query

  @doc """
  Whether `strokes` fit, next to what the actor has on the book's other pages.
  `pages` are those that `strokes` replaces.
  """
  def check(book_id, strokes, pages, opts) do
    there =
      Mark
      |> Ash.Query.filter(book_id == ^book_id and page not in ^pages)
      |> Ash.sum!(:size, opts)

    if (there || 0) + Enum.sum_by(strokes, &byte_size(&1.json)) > Annotations.max_bytes(),
      do:
        {:error,
         InvalidArgument.exception(
           field: :strokes,
           message: "You can keep 100 MB of marks in a book, and these would be more."
         )},
      else: :ok
  end
end
