defmodule Folio.Dictionaries.Dictionary.Changes.Describe do
  @moduledoc """
  Takes what the list says about a dictionary. One that isn't in the list can't be
  added: nobody names an address to fetch something from.
  """

  use Ash.Resource.Change

  alias Folio.Dictionaries.Files
  alias Folio.Dictionaries.Listing

  @impl true
  def change(changeset, _opts, _context) do
    # (before the transaction, since the list may have to be fetched)
    Ash.Changeset.before_transaction(changeset, fn changeset ->
      case Listing.get(Ash.Changeset.get_attribute(changeset, :id)) do
        nil ->
          Ash.Changeset.add_error(changeset, field: :id, message: "is not a dictionary we know")

        entry ->
          Ash.Changeset.force_change_attributes(changeset, %{
            edition: entry["v"],
            entry: entry,
            size: Files.size(entry),
            state: :fetching
          })
      end
    end)
  end
end
