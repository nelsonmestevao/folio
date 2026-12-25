defmodule Folio.Annotations.AtOnceTest do
  @moduledoc """
  Saves that really happen at the same time. Each has a database connection of its
  own, and what it saves is there for everybody. So no other test may run next to
  these, and they clean up.
  """
  use ExUnit.Case, async: false

  import Folio.Fixtures

  alias Ecto.Adapters.SQL.Sandbox
  alias Folio.Annotations
  alias Folio.Annotations.Mark

  require Ash.Query

  setup do
    {owner, book} =
      real(fn ->
        owner = user()
        {owner, book(owner, pages: 100)}
      end)

    on_exit(fn -> real(fn -> forget(owner, book) end) end)

    %{owner: owner, book: book}
  end

  # Everything that the person and the book left in the database
  defp forget(owner, book) do
    [owner_id, book_id] = Enum.map([owner.id, book.id], &Ecto.UUID.dump!/1)
    delete = &Folio.Repo.query!("DELETE FROM #{&1}", [&2])

    blobs =
      Folio.Repo.query!(
        "DELETE FROM storage_attachments WHERE book_id = $1 RETURNING blob_id",
        [book_id]
      )

    delete.("storage_blobs WHERE id = ANY($1)", List.flatten(blobs.rows))
    delete.("books_versions WHERE version_source_id = $1", book_id)
    delete.("books WHERE id = $1", book_id)
    delete.("tokens WHERE subject = $1", AshAuthentication.user_to_subject(owner))
    delete.("users WHERE id = $1", owner_id)
  end

  # Without the transaction that a test usually has around it
  defp real(fun), do: Sandbox.unboxed_run(Folio.Repo, fun)

  defp at_once(funs) do
    funs
    |> Enum.map(fn fun -> Task.async(fn -> real(fun) end) end)
    |> Task.await_many(30_000)
  end

  defp save(ctx, page, strokes, base),
    do: Annotations.put_mark(ctx.book.id, page, strokes, base, actor: ctx.owner)

  defp marks(ctx), do: real(fn -> Annotations.list_marks!(ctx.book.id, actor: ctx.owner) end)

  defp strokes(n), do: [stroke(%{"t" => "device #{n}"})]

  # That one save won, and that its strokes are the ones there. Gives its version.
  defp one_winner(ctx, page, results) do
    assert [{{:ok, %{version: version}}, n}] =
             results |> Enum.with_index(1) |> Enum.filter(&match?({{:ok, _}, _}, &1))

    for {:error, error} <- results,
        do: assert(%Ash.Error.Invalid{errors: [%Annotations.Conflict{}]} = error)

    mark = ctx |> marks() |> Enum.find(&(&1.page == page))
    assert mark.version == version
    assert mark.strokes |> Jason.encode!() |> Jason.decode!() == strokes(n)
    version
  end

  test "of saves on the same version, one wins", ctx do
    for page <- 1..10 do
      race = fn base ->
        results = at_once(for n <- 1..4, do: fn -> save(ctx, page, strokes(n), base) end)
        one_winner(ctx, page, results)
      end

      # The first save of the page, and then the next
      "none" |> race.() |> race.()
    end
  end

  test "a save and a delete on the same version: one wins", ctx do
    for page <- 1..10 do
      {:ok, %{version: base}} = real(fn -> save(ctx, page, strokes(0), "none") end)

      results =
        at_once([
          fn -> save(ctx, page, strokes(1), base) end,
          fn -> save(ctx, page, [], base) end
        ])

      there = Enum.any?(marks(ctx), &(&1.page == page))

      case results do
        [{:ok, _}, {:error, _}] -> assert there
        [{:error, _}, {:ok, %{version: "none"}}] -> refute there
      end
    end
  end

  test "the limit of a book holds", ctx do
    {:ok, _} = real(fn -> save(ctx, 1, strokes(1), "none") end)
    [%{size: size}] = marks(ctx)

    # Leaves room for one page more
    real(fn ->
      Mark
      |> Ash.Query.filter(book_id == ^ctx.book.id)
      |> Ash.read_one!(authorize?: false)
      |> Ash.Seed.update!(%{size: Annotations.max_bytes() - size})
    end)

    results = at_once(for n <- 2..5, do: fn -> save(ctx, n, strokes(n), "none") end)
    assert Enum.count(results, &match?({:ok, _}, &1)) == 1
    assert length(marks(ctx)) == 2
  end

  test "two imports of the same pages, in another order", ctx do
    notes = for page <- 1..100, do: %{"page" => page, "strokes" => [stroke()]}
    flags = for page <- 1..100, do: %{"page" => page, "name" => "x"}

    import = fn marks, bookmarks ->
      fn -> Annotations.import_notes(ctx.book.id, marks, bookmarks, actor: ctx.owner) end
    end

    assert at_once([
             import.(notes, flags),
             import.(Enum.reverse(notes), Enum.reverse(flags))
           ]) == [:ok, :ok]

    assert length(marks(ctx)) == 100
  end
end
