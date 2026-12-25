defmodule Folio.Annotations.Mark.Changes.Measure do
  @moduledoc """
  Notes how large the strokes are, for the limit in `Folio.Annotations`.
  """

  use Ash.Resource.Change

  @impl true
  def change(changeset, _opts, _context) do
    case Ash.Changeset.get_attribute(changeset, :strokes) do
      %{json: json} -> Ash.Changeset.force_change_attribute(changeset, :size, byte_size(json))
      nil -> changeset
    end
  end
end
