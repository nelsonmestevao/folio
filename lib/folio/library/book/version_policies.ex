defmodule Folio.Library.Book.VersionPolicies do
  @moduledoc """
  Who may read the old versions of a book: only the person who uploaded it. They
  hold old titles, and who changed them. AshPaperTrail puts this into
  `Folio.Library.Book.Version`, next to its own rule that the book itself has to
  be readable, so nobody reads those of a deleted book.
  """

  defmacro __using__(_opts) do
    quote do
      policies do
        policy action_type(:read) do
          authorize_if relates_to_actor_via([:version_source, :uploader])
        end
      end
    end
  end
end
