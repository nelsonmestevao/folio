defmodule Folio.Dictionaries.Dictionary.Changes.StartFetch do
  @moduledoc "Starts the job that fetches a dictionary, unless it is there already."

  use Ash.Resource.Change

  alias Folio.Dictionaries.Fetch

  @impl true
  def change(changeset, _opts, _context) do
    Ash.Changeset.after_action(changeset, fn _changeset, dictionary ->
      if dictionary.state == :fetching, do: Oban.insert!(Fetch.new(%{id: dictionary.id}))
      {:ok, dictionary}
    end)
  end
end
