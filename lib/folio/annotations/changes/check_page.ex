defmodule Folio.Annotations.Changes.CheckPage do
  @moduledoc """
  Refuses a note on a page that its book doesn't have, or in a book that isn't on
  the shelf. An import of many notes looks the book up once.
  """

  use Ash.Resource.Change

  alias Ash.Error.Changes.InvalidAttribute
  alias Folio.Library

  @impl true
  def change(changeset, opts, context) do
    [changeset] = batch_change([changeset], opts, context)
    changeset
  end

  @impl true
  def batch_change(changesets, _opts, _context) do
    ids = changesets |> Enum.map(&book_id/1) |> Enum.uniq() |> Enum.reject(&is_nil/1)
    pages = Library.page_counts(ids)

    Enum.map(changesets, fn changeset ->
      page = Ash.Changeset.get_attribute(changeset, :page)

      case error(pages[book_id(changeset)], page) do
        nil -> changeset
        error -> Ash.Changeset.add_error(changeset, error)
      end
    end)
  end

  @doc "The same for one page, where there is no changeset."
  def check(book_id, page) do
    case error(Library.page_counts([book_id])[book_id], page) do
      nil -> :ok
      error -> {:error, error}
    end
  end

  defp book_id(changeset), do: Ash.Changeset.get_attribute(changeset, :book_id)

  defp error(nil, _page), do: invalid(:book_id, "The book is no longer on the shelf.")

  defp error(pages, page) when is_integer(page) and page not in 1..pages//1,
    do: invalid(:page, "The book has no such page.")

  # What else can be wrong with the page, the attribute says.
  defp error(_pages, _page), do: nil

  defp invalid(field, message), do: InvalidAttribute.exception(field: field, message: message)
end
