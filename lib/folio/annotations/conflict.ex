defmodule Folio.Annotations.Conflict do
  @moduledoc """
  The strokes of a page changed since the ones that a save is based on, usually on
  another device. Nothing was saved. The client knows it by its type, `conflict`.
  """

  use Splode.Error, fields: [], class: :invalid

  @impl true
  def message(_error), do: "The strokes on this page have changed since you last read them."

  defimpl AshRpc.Error do
    def to_error(error) do
      %{
        type: "conflict",
        message: Exception.message(error),
        short_message: "Conflict",
        vars: %{},
        fields: [:base_version],
        path: []
      }
    end
  end
end
