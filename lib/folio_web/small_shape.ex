defmodule FolioWeb.SmallShape do
  @moduledoc """
  Says whether decoded JSON is small enough to hand to Ash.

  Ash looks at every key and every entry before it minds a limit like
  `max_length`, and makes an error for each one it doesn't know. A body of 1 MB
  can hold 100,000 of them, and keep a processor busy for half a minute. So what
  comes from a stranger is checked here first, and refused as a whole.

  The limits are well above what a real book or request has. The largest is a
  book with an outline of 400 lines. Strokes are the exception: they have a check
  of their own, `Folio.Annotations.Strokes`, and `FolioWeb.NotesController` takes
  them out before it asks here.
  """

  @keys 50
  @entries 400
  # Keys and entries at all levels together
  @total 2_500
  @key_bytes 100
  # 1000 characters, the longest title, are at most 4000 bytes.
  @text_bytes 10_000
  # Larger ones can't be made into a float, and nothing here needs them.
  @number 1_000_000_000_000_000

  @doc "Whether `value` is within the limits, at every level."
  def small?(value), do: take(value, @total) != :over

  # Each function returns how much of the total is left, or :over.
  defp take(_value, 0), do: :over

  defp take(map, left) when is_map(map) do
    if map_size(map) > @keys, do: :over, else: take_all(Map.to_list(map), left - 1)
  end

  defp take(list, left) when is_list(list) do
    if length(list) > @entries, do: :over, else: take_all(list, left - 1)
  end

  defp take({key, value}, left) do
    if byte_size(key) > @key_bytes, do: :over, else: take(value, left)
  end

  defp take(text, _left) when is_binary(text) and byte_size(text) > @text_bytes, do: :over
  defp take(number, _left) when is_number(number) and abs(number) > @number, do: :over
  defp take(_value, left), do: left - 1

  defp take_all(values, left) do
    Enum.reduce_while(values, left, fn value, left ->
      case take(value, left) do
        :over -> {:halt, :over}
        left -> {:cont, left}
      end
    end)
  end
end
