defmodule Folio.Annotations.StrokesTest do
  use ExUnit.Case, async: true

  import Folio.Fixtures

  alias Folio.Annotations.Strokes

  defp cast(value), do: Ash.Type.cast_input(Strokes, value)

  test "every stroke the engine makes goes in, and comes out as it was" do
    strokes = [
      stroke(),
      # A pencil
      stroke(%{"tool" => "pencil", "g" => "2B", "gf" => [0.74, 0.8]}),
      # A highlighter along a line, with the words under it
      stroke(%{"tool" => "yellow", "tip" => "chisel", "t" => "“Nevermore” \0"}),
      stroke(%{"tool" => "pink", "tip" => "across", "pts" => [0, 1, -0.0004, 1.0002]}),
      # A note typed in the margin, and two post-its
      typed(%{"t" => "Two\nlines, “quoted” 漢"}),
      typed(%{"hand" => true, "bold" => true, "italic" => "110000000", "under" => "111000000"}),
      typed(%{"under" => true, "origin" => [0.1, 0.5, 0.3, 0.02], "paper" => [255, 240, 130]}),
      typed(%{
        "paper" => [255, 240, 130],
        "fold" => true,
        "anchor" => [[0, 0.1, 0.2, 0.5, 0.3, false]]
      }),
      # A line under words, on into the next page
      line(),
      line(%{
        "anchor" => [[0, 0.1, 0.2, 0.5, 0.22, false], [1, 0.1, 0.1, 0.2, 0.12, true]]
      }),
      # From before strokes had a colour and pressure
      %{"tool" => "pen", "w" => 0.002, "pts" => [0.1, 0.2]}
    ]

    assert {:ok, cast} = cast(strokes)
    assert {:ok, stored} = Ash.Type.dump_to_native(Strokes, cast)
    assert {:ok, ^cast} = Ash.Type.cast_stored(Strokes, stored)
    assert cast |> Jason.encode!() |> Jason.decode!() == strokes
    refute Strokes.empty?(cast)
  end

  test "a page without strokes is empty" do
    assert {:ok, cast} = cast([])
    assert Strokes.empty?(cast)
    assert Jason.encode!(cast) == "[]"
  end

  test "anything else is one error, however much is wrong" do
    bad = [
      %{},
      "[]",
      ["x"],
      [[]],
      [%{}],
      [stroke(%{"tool" => "crayon"})],
      [stroke(%{"extra" => 1})],
      [Map.new(1..10_000, &{"k#{&1}", 1})],
      [stroke(%{"pts" => []})],
      [stroke(%{"pts" => [0.1]})],
      [stroke(%{"pts" => [0.1, "0.2"]})],
      [stroke(%{"pts" => [0.1, nil]})],
      [stroke(%{"pts" => [0.1, 10 ** 400]})],
      [stroke(%{"pts" => %{"0" => 1}})],
      [stroke(%{"w" => -1})],
      [stroke(%{"w" => nil})],
      [stroke(%{"a" => 2})],
      [stroke(%{"c" => [1, 2]})],
      [stroke(%{"c" => [1, 2, 256]})],
      [stroke(%{"c" => "red"})],
      [stroke(%{"tip" => "<b>"})],
      [stroke(%{"wf" => [[]]})],
      [stroke(%{"gf" => 1})],
      [stroke(%{"g" => "9B"})],
      [stroke(%{"t" => 1})],
      [stroke(%{"t" => String.duplicate("x", 10_001)})],
      [stroke(%{"paper" => [1, 2, 3]})],
      [stroke(%{"fold" => true})],
      [Map.delete(typed(), "t")],
      [typed(%{"t" => " \n"})],
      [typed(%{"t" => 1})],
      [typed(%{"t" => String.duplicate("x", 10_001)})],
      [typed(%{"pts" => [0.1, 0.2]})],
      [typed(%{"pts" => [0.1, 0.2, 0.3, "0.4"]})],
      [typed(%{"paper" => "yellow"})],
      [typed(%{"fold" => 1})],
      [typed(%{"anchor" => [[0, 0.1, 0.2, 0.5, 0.3, false]]})],
      [typed(%{"paper" => [1, 2, 3], "anchor" => []})],
      [typed(%{"paper" => [1, 2, 3], "anchor" => [[0, 0.5, 0.2, 0.1, 0.3, true]]})],
      [typed(%{"bold" => 1})],
      [typed(%{"italic" => "102"})],
      [typed(%{"under" => "yes"})],
      [typed(%{"hand" => "regular"})],
      [typed(%{"origin" => [0.1, 0.4, 0.2]})],
      [typed(%{"extra" => 1})],
      [Map.delete(line(), "anchor")],
      [Map.delete(line(), "c")],
      [line(%{"anchor" => []})],
      [line(%{"anchor" => [[0, 0.5, 0.2, 0.1, 0.3, true]]})],
      [line(%{"pts" => [0.1, 0.2]})],
      [line(%{"c" => "red"})],
      [line(%{"t" => "words"})],
      [stroke(%{"anchor" => [[0, 0.1, 0.2, 0.5, 0.22, false]]})]
    ]

    for value <- bad do
      assert {:error, message: message} = cast(value)
      assert is_binary(message)
    end

    assert {:error, _} = cast(List.duplicate(%{"k" => 1}, 100_000))
  end

  test "a page holds at most 5 MB" do
    %{json: one} = cast!([stroke()])
    # The brackets, and a comma after each but the last
    fits = div(Strokes.max_bytes() - 1, byte_size(one) - 1)

    assert byte_size(cast!(List.duplicate(stroke(), fits)).json) <= Strokes.max_bytes()

    assert {:error, message: message} = cast(List.duplicate(stroke(), fits + 1))
    assert message =~ "5 MB"
  end

  test "typed notes are found, and not the words of one" do
    assert Strokes.typed?(cast!([stroke(), typed()]))
    refute Strokes.typed?(cast!([]))
    refute Strokes.typed?(cast!([stroke(%{"t" => ~s("tool":"type")})]))
  end

  test "lines are found, and not a style of the same name" do
    assert Strokes.lines?(cast!([stroke(), line()]))
    refute Strokes.lines?(cast!([stroke(), typed(%{"under" => true})]))
    refute Strokes.lines?(cast!([typed(%{"t" => ~s("tool":"under")})]))
  end

  test "inspect doesn't show them" do
    refute inspect(cast!([stroke(%{"t" => "secret"})])) =~ "secret"
  end

  defp cast!(value) do
    {:ok, cast} = cast(value)
    cast
  end
end
