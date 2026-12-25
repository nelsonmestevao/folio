defmodule Folio.Annotations.Mark.Turn do
  @moduledoc """
  Lets one person's saves of strokes in one book go one after another, also the
  first save of a page, when there is no row to lock yet. So what a save finds
  there is still true when it writes.
  """

  @doc "Waits for its turn, and keeps it until the transaction ends."
  def take(book_id, %{id: user_id}) do
    Folio.Repo.query!("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      "marks:#{user_id}:#{book_id}"
    ])

    :ok
  end
end
