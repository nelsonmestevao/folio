defmodule Folio.Annotations.LogFilter do
  @moduledoc """
  Keeps the queries for notes out of the log. At the debug level Ecto writes down
  each query with its values: the names of bookmarks, and the strokes, which
  anybody can unpack. Ash has no way to turn that off for one resource.
  """

  @sources [~s(source="marks"), ~s(source="bookmarks")]

  @doc "Adds the filter for all that is logged. It may be there already."
  def add do
    :logger.add_primary_filter(__MODULE__, {&filter/2, []})
    :ok
  end

  @doc false
  def filter(%{meta: %{mfa: {Ecto.Adapters.SQL, _, _}}, msg: {:string, text}}, _extra) do
    if text |> IO.chardata_to_string() |> String.contains?(@sources), do: :stop, else: :ignore
  end

  def filter(_event, _extra), do: :ignore
end
