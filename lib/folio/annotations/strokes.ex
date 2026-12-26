defmodule Folio.Annotations.Strokes do
  @moduledoc """
  The strokes on one page: a list in the form that `app/engine/ink.ts` describes
  at its top.

  A full page has some 50,000 points. So they are checked in one pass that stops
  at the first fault, and kept as JSON from then on. Reading them gives the
  browser that JSON as it is: to decode and encode it again would take 20 times
  as long. In the database it is packed.
  """

  # Over :map, because AshTypescript sends the value of a map without declared
  # fields as it is. The client's type is in app/lib/strokes.ts.
  use Ash.Type.NewType, subtype_of: :map

  @enforce_keys [:json]
  @derive {Inspect, only: []}
  defstruct [:json]

  @max_bytes 5 * 1024 * 1024
  @max_words 10_000

  # Far more than any of them needs. A pen can leave the page a little.
  @max_number 1000

  # In the JSON of a typed note. In a text it can't be: quotes have a \ before them there.
  @typed ~s("tool":"type")
  @line ~s("tool":"under")

  @tools ~w(pen pencil pink yellow)
  @tips ~w(round chisel across)
  @grades ~w(2H HB 2B 4B)

  @doc "The most that the strokes of one page may take, as JSON."
  def max_bytes, do: @max_bytes

  def empty?(%__MODULE__{json: json}), do: json == "[]"

  @doc "Is there a typed note among them?"
  def typed?(%__MODULE__{json: json}), do: String.contains?(json, @typed)

  @doc "Is there a line under words among them, one without a note?"
  def lines?(%__MODULE__{json: json}), do: String.contains?(json, @line)

  @impl Ash.Type
  def storage_type(_constraints), do: :binary

  @impl Ash.Type
  def cast_input(nil, _constraints), do: {:ok, nil}
  def cast_input(%__MODULE__{} = strokes, _constraints), do: {:ok, strokes}

  def cast_input(strokes, _constraints) when is_list(strokes) do
    if Enum.all?(strokes, &stroke?/1) do
      # One stroke at a time, which takes half the memory of all at once.
      json = IO.iodata_to_binary(["[", Enum.map_intersperse(strokes, ",", &Jason.encode!/1), "]"])

      if byte_size(json) > @max_bytes,
        do: {:error, message: "A page can hold 5 MB of marks, and these are larger."},
        else: {:ok, %__MODULE__{json: json}}
    else
      invalid()
    end
  end

  def cast_input(_strokes, _constraints), do: invalid()

  defp invalid, do: {:error, message: "These marks can’t be read."}

  @impl Ash.Type
  def apply_constraints(strokes, _constraints), do: {:ok, strokes}

  @impl Ash.Type
  def cast_stored(nil, _constraints), do: {:ok, nil}

  # Only what `dump_to_native/2` packed is ever here, and that is 5 MB at most.
  # sobelow_skip ["DOS.Decompression"]
  def cast_stored(packed, _constraints),
    do: {:ok, %__MODULE__{json: :zlib.uncompress(packed)}}

  # The quickest level: the next one up takes 8 times as long for a fifth less.
  @impl Ash.Type
  def dump_to_native(nil, _constraints), do: {:ok, nil}

  def dump_to_native(%__MODULE__{json: json}, _constraints) do
    z = :zlib.open()

    try do
      :ok = :zlib.deflateInit(z, 1)
      {:ok, z |> :zlib.deflate(json, :finish) |> IO.iodata_to_binary()}
    after
      :zlib.close(z)
    end
  end

  # A typed note: `pts` are the corners of its box, and `t` is what it says.
  # With `paper` it is a post-it, and with `fold` that one is folded away.
  defp stroke?(%{"tool" => "type", "w" => w, "pts" => [_, _, _, _] = pts, "t" => words} = note)
       when map_size(note) <= 15 do
    between?(w, 0, @max_number) and numbers?(pts) and is_binary(words) and
      String.trim(words) != "" and
      Enum.all?(note, fn
        {"tool", _type} ->
          true

        {"paper", paper} ->
          known?({"c", paper})

        {"fold", fold} ->
          is_boolean(fold)

        {"hand", hand} ->
          is_boolean(hand)

        {key, true} when key in ~w(bold italic under) ->
          true

        {key, mask} when key in ~w(bold italic under) and is_binary(mask) ->
          byte_size(mask) in 1..2000 and Regex.match?(~r/\A[01]+\z/, mask)

        {"anchor", [_ | _] = lines} when is_map_key(note, "paper") ->
          Enum.all?(lines, &line?/1)

        {"origin", [left, top, right, size]} ->
          Enum.all?([left, top, right, size], &between?(&1, 0, 1)) and left < right and size > 0

        pair ->
          known?(pair)
      end)
  end

  # A line under words. `anchor` has their boxes, as for a Post-it, and `pts` the
  # corners of the box round them.
  defp stroke?(
         %{
           "tool" => "under",
           "w" => w,
           "pts" => [_, _, _, _] = pts,
           "c" => colour,
           "anchor" => [_ | _] = lines
         } = line
       )
       when map_size(line) == 5 do
    between?(w, 0, @max_number) and numbers?(pts) and known?({"c", colour}) and
      Enum.all?(lines, &line?/1)
  end

  # The size first, so a stroke with 100,000 keys costs nothing.
  defp stroke?(%{"tool" => tool, "w" => w, "pts" => pts} = stroke) when map_size(stroke) <= 10 do
    tool in @tools and between?(w, 0, @max_number) and points?(pts) and
      Enum.all?(stroke, &known?/1)
  end

  defp stroke?(_stroke), do: false

  defp line?([offset, left, top, right, bottom, down]) do
    is_integer(offset) and offset in 0..@max_number and is_boolean(down) and
      Enum.all?([left, top, right, bottom], &between?(&1, 0, 1)) and left < right and top < bottom
  end

  defp line?(_line), do: false

  defp known?({key, _value}) when key in ~w(tool w pts), do: true
  defp known?({"c", [r, g, b]}), do: Enum.all?([r, g, b], &between?(&1, 0, 255))
  defp known?({"a", a}), do: between?(a, 0, 1)
  defp known?({"tip", tip}), do: tip in @tips
  defp known?({"g", grade}), do: grade in @grades
  defp known?({"t", words}), do: is_binary(words) and byte_size(words) <= @max_words
  defp known?({key, numbers}) when key in ~w(wf gf), do: numbers?(numbers)
  defp known?(_pair), do: false

  defp points?([_, _ | _] = pts), do: numbers?(pts) and rem(length(pts), 2) == 0
  defp points?(_pts), do: false

  defp numbers?([number | rest]),
    do: between?(number, -@max_number, @max_number) and numbers?(rest)

  defp numbers?(rest), do: rest == []

  defp between?(number, min, max), do: is_number(number) and number >= min and number <= max

  defimpl Jason.Encoder do
    def encode(%{json: json}, _opts), do: json
  end
end
