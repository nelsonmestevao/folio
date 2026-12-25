defmodule Folio.Annotations.Bookmark.Actions.Delete do
  @moduledoc """
  Deletes the actor's bookmark on a page.
  """

  use Ash.Resource.Actions.Implementation

  alias Folio.Annotations.Bookmark
  alias Folio.Annotations.Changes.CheckPage

  require Ash.Query

  @impl true
  def run(%{arguments: %{book_id: book_id, page: page}}, _opts, context) do
    with :ok <- CheckPage.check(book_id, page) do
      Bookmark
      |> Ash.Query.filter(book_id == ^book_id and page == ^page)
      |> Ash.bulk_destroy!(:destroy, %{}, Ash.Context.to_opts(context))

      :ok
    end
  end
end
