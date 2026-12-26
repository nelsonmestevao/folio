defmodule Folio.AnnotationsTest do
  use Folio.DataCase, async: true

  import Folio.Fixtures

  alias Folio.Annotations
  alias Folio.Library

  setup do
    owner = user()
    %{owner: owner, other: user(), book: book(user(), pages: 12)}
  end

  # Saves on top of what is there, whatever it is.
  defp put(user, book, page, strokes \\ [stroke()]) do
    with {:ok, %{version: _}} <- save(user, book, page, strokes, version(user, book, page)),
         do: :ok
  end

  defp save(user, book, page, strokes, base),
    do: Annotations.put_mark(book.id, page, strokes, base, actor: user)

  defp version(user, book, page) do
    with {:ok, marks} <- Annotations.list_marks(book.id, actor: user),
         %{version: version} <- Enum.find(marks, &(&1.page == page)) do
      version
    else
      _ -> "none"
    end
  end

  defp conflict?(result),
    do: match?({:error, %Ash.Error.Invalid{errors: [%Annotations.Conflict{}]}}, result)

  defp marks(user, book) do
    for mark <- Annotations.list_marks!(book.id, actor: user),
        do: {mark.page, mark.strokes |> Jason.encode!() |> Jason.decode!()}
  end

  defp flag(user, book, page, name \\ nil) do
    Annotations.put_bookmark(%{book_id: book.id, page: page, name: name}, actor: user)
  end

  defp flags(user, book) do
    for flag <- Annotations.list_bookmarks!(book.id, actor: user), do: {flag.page, flag.name}
  end

  defp import_notes(user, book, marks, bookmarks) do
    Annotations.import_notes(
      book.id,
      Enum.map(marks, fn {page, strokes} -> %{"page" => page, "strokes" => strokes} end),
      Enum.map(bookmarks, fn {page, name} -> %{"page" => page, "name" => name} end),
      actor: user
    )
  end

  defp count(user, book) do
    loaded = Library.get_book!(book.id, actor: user, load: [:marked_pages, :bookmark_count])
    {loaded.marked_pages, loaded.bookmark_count}
  end

  describe "marks" do
    test "are saved once for each page, the newest strokes last", %{owner: owner, book: book} do
      assert :ok = put(owner, book, 12)
      assert :ok = put(owner, book, 1)
      [%{updated_at: before} | _] = Annotations.list_marks!(book.id, actor: owner)
      new = [stroke(), stroke(%{"tool" => "yellow"})]
      assert :ok = put(owner, book, 1, new)

      assert marks(owner, book) == [{1, new}, {12, [stroke()]}]

      assert [%{updated_at: later} | _] = Annotations.list_marks!(book.id, actor: owner)
      assert DateTime.after?(later, before)
    end

    test "an empty list deletes, also when there is nothing", ctx do
      %{owner: owner, other: other, book: book} = ctx
      put(owner, book, 3)
      put(other, book, 3)

      assert :ok = put(owner, book, 3, [])
      assert :ok = put(owner, book, 3, [])

      assert marks(owner, book) == []
      assert [{3, _}] = marks(other, book)
    end

    test "are only on pages the book has", %{owner: owner, book: book} do
      for page <- [0, 13, -1, 10 ** 30], strokes <- [[stroke()], []] do
        assert {:error, %Ash.Error.Invalid{}} = put(owner, book, page, strokes)
      end

      assert {:error, %Ash.Error.Invalid{}} = put(owner, %{id: Ash.UUID.generate()}, 1)
      assert marks(owner, book) == []
    end

    test "an app from before typed notes can't change a page that has some", ctx do
      %{owner: owner, book: book} = ctx
      new = &Annotations.put_mark(book.id, 1, &1, &2, %{knows_typed: true}, actor: owner)
      {:ok, %{version: first}} = new.([typed()], "none")

      for strokes <- [[stroke()], []] do
        assert {:error, error} = save(owner, book, 1, strokes, first)
        assert Exception.message(error) =~ "Reload Folio"
      end

      assert marks(owner, book) == [{1, [typed()]}]

      {:ok, %{version: second}} = new.([stroke()], first)
      assert {:ok, _} = save(owner, book, 1, [stroke(), stroke()], second)
    end

    test "an app from before lines can't change a page that has some", ctx do
      %{owner: owner, book: book} = ctx
      older = &Annotations.put_mark(book.id, 1, &1, &2, %{knows_typed: true}, actor: owner)
      now = %{knows_typed: true, knows_lines: true}

      {:ok, %{version: first}} =
        Annotations.put_mark(book.id, 1, [line()], "none", now, actor: owner)

      for strokes <- [[stroke()], []] do
        assert {:error, error} = older.(strokes, first)
        assert Exception.message(error) =~ "underlined words. Reload Folio"
      end

      assert marks(owner, book) == [{1, [line()]}]
      assert {:ok, _} = Annotations.put_mark(book.id, 1, [stroke()], first, now, actor: owner)
    end

    test "of one person in one book have a limit", %{owner: owner, other: other, book: book} do
      :ok = put(owner, book, 1)

      # As if that page took all there is
      Folio.Annotations.Mark
      |> Ash.Query.filter(page == 1)
      |> Ash.read_one!(authorize?: false)
      |> Ash.Seed.update!(%{size: Annotations.max_bytes()})

      assert {:error, error} = put(owner, book, 2)
      assert Exception.message(error) =~ "100 MB"
      assert {:error, _} = import_notes(owner, book, [{2, [stroke()]}], [])

      # What is there already is not added, so it needs no room.
      assert :ok = import_notes(owner, book, [{1, [stroke()]}], [{1, "Back"}])
      assert flags(owner, book) == [{1, "Back"}]

      # Nobody else is affected, and no other book.
      assert :ok = put(other, book, 2)
      assert :ok = put(owner, book(user()), 2)

      # The page itself doesn't count when it is saved again, as its real size.
      assert :ok = put(owner, book, 1)
      assert :ok = put(owner, book, 2)
    end
  end

  describe "the version of a page" do
    test "changes with every save, and is the one to save on", %{owner: owner, book: book} do
      {:ok, %{version: first}} = save(owner, book, 1, [stroke()], "none")
      assert version(owner, book, 1) == first

      {:ok, %{version: second}} = save(owner, book, 1, [stroke()], first)
      assert second != first
      assert version(owner, book, 1) == second

      assert {:ok, %{version: "none"}} = save(owner, book, 1, [], second)
      assert {:ok, %{version: "none"}} = save(owner, book, 1, [], "none")
      assert {:ok, %{version: third}} = save(owner, book, 1, [stroke()], "none")
      assert third not in [first, second]
    end

    test "has to be the newest, to save and to delete", %{owner: owner, other: other, book: book} do
      new = [stroke(%{"tool" => "pink"})]
      {:ok, %{version: old}} = save(owner, book, 1, [stroke()], "none")
      {:ok, %{version: newest}} = save(owner, book, 1, new, old)
      {:ok, %{version: theirs}} = save(other, book, 1, [stroke()], "none")

      for base <- ["none", old, theirs], strokes <- [[stroke()], []] do
        assert conflict?(save(owner, book, 1, strokes, base))
      end

      assert marks(owner, book) == [{1, new}]
      assert version(owner, book, 1) == newest
    end

    test "of a page that was deleted is no longer good", %{owner: owner, book: book} do
      {:ok, %{version: old}} = save(owner, book, 1, [stroke()], "none")
      {:ok, _} = save(owner, book, 1, [], old)

      assert conflict?(save(owner, book, 1, [stroke()], old))
      assert conflict?(save(owner, book, 1, [], old))
      assert marks(owner, book) == []

      # Nor after somebody drew on it again
      {:ok, _} = save(owner, book, 1, [stroke()], "none")
      assert conflict?(save(owner, book, 1, [], old))
    end

    test "can't be left out, or be anything else", %{owner: owner, book: book} do
      for base <- [nil, "", "newest", 1] do
        result = save(owner, book, 1, [stroke()], base)
        assert {:error, %Ash.Error.Invalid{}} = result
        refute conflict?(result)
      end

      assert {:error, %Ash.Error.Invalid{}} =
               Annotations.Mark
               |> Ash.ActionInput.for_action(
                 :put,
                 %{book_id: book.id, page: 1, strokes: [stroke()]},
                 actor: owner
               )
               |> Ash.run_action()

      assert marks(owner, book) == []
    end

    test "is there for imported pages too", %{owner: owner, book: book} do
      :ok = import_notes(owner, book, [{1, [stroke()]}, {2, [stroke()]}], [])
      [first, second] = Annotations.list_marks!(book.id, actor: owner)
      assert first.version != second.version
      assert {:ok, _} = save(owner, book, 1, [], first.version)
    end
  end

  describe "bookmarks" do
    test "have a name or not, once for each page", %{owner: owner, book: book} do
      assert {:ok, _} = flag(owner, book, 7)
      assert {:ok, _} = flag(owner, book, 2, "Start")
      assert {:ok, _} = flag(owner, book, 7, "<b>Here</b>")
      assert flags(owner, book) == [{2, "Start"}, {7, "<b>Here</b>"}]

      assert {:ok, _} = flag(owner, book, 7)
      assert flags(owner, book) == [{2, "Start"}, {7, nil}]

      assert :ok = Annotations.delete_bookmark(book.id, 7, actor: owner)
      assert :ok = Annotations.delete_bookmark(book.id, 7, actor: owner)
      assert flags(owner, book) == [{2, "Start"}]
    end

    test "are refused on other pages, and with other names", %{owner: owner, book: book} do
      assert {:error, %Ash.Error.Invalid{}} = flag(owner, book, 0)
      assert {:error, %Ash.Error.Invalid{}} = flag(owner, book, 13)
      assert {:error, %Ash.Error.Invalid{}} = flag(owner, book, 1, "a\0b")
      assert {:error, %Ash.Error.Invalid{}} = flag(owner, book, 1, String.duplicate("x", 1001))
      assert flags(owner, book) == []
    end
  end

  describe "importing" do
    test "adds only what isn't there", %{owner: owner, other: other, book: book} do
      put(owner, book, 1)
      put(other, book, 2)
      flag(owner, book, 1, "Mine")
      flag(owner, book, 2)
      old = [stroke(%{"tool" => "pink"})]

      for _ <- 1..2 do
        assert :ok =
                 import_notes(owner, book, [{1, old}, {2, old}, {3, []}], [
                   {1, "Old"},
                   {2, "Old"},
                   {4, nil}
                 ])
      end

      assert marks(owner, book) == [{1, [stroke()]}, {2, old}]
      # A bookmark without a name takes the one from the backup, as the engine does.
      assert flags(owner, book) == [{1, "Mine"}, {2, "Old"}, {4, nil}]
      assert marks(other, book) == [{2, [stroke()]}]
    end

    test "is all or nothing", %{owner: owner, book: book} do
      for {marks, bookmarks} <- [
            {[{1, [stroke()]}, {13, [stroke()]}], []},
            {[{1, [stroke()]}], [{0, nil}]},
            {[{1, [stroke()]}, {2, ["x"]}], [{1, nil}]},
            {[{1, [stroke()]}], [{1, "a\0b"}]},
            {[{1, [stroke()]}, {1, [stroke()]}], []}
          ] do
        assert {:error, %Ash.Error.Invalid{}} = import_notes(owner, book, marks, bookmarks)
      end

      assert marks(owner, book) == []
      assert flags(owner, book) == []
    end

    test "looks the book up once, however many pages", %{owner: owner} do
      book = book(user(), pages: 300)
      few = queries(fn -> import_notes(owner, book, [{1, [stroke()]}], [{1, nil}]) end)

      many =
        queries(fn ->
          import_notes(
            owner,
            book,
            for(n <- 2..90, do: {n, [stroke()]}),
            for(n <- 2..90, do: {n, nil})
          )
        end)

      assert many == few
      assert count(owner, book) == {90, 90}
    end
  end

  describe "privacy" do
    setup %{owner: owner, book: book} do
      put(owner, book, 1)
      flag(owner, book, 2, "Mine")
      :ok
    end

    test "another person reads and changes nothing", ctx do
      %{owner: owner, other: other, book: book} = ctx
      assert marks(other, book) == []
      assert flags(other, book) == []

      # What they save is their own.
      assert :ok = put(other, book, 1, [])
      assert :ok = Annotations.delete_bookmark(book.id, 2, actor: other)
      assert {:ok, _} = flag(other, book, 2, "Theirs")

      [mark] = Annotations.list_marks!(book.id, actor: owner)
      [bookmark] = Annotations.list_bookmarks!(book.id, actor: owner)
      assert {:error, _} = Ash.destroy(mark, actor: other)
      assert {:error, _} = Ash.destroy(bookmark, actor: other)

      assert [{1, _}] = marks(owner, book)
      assert flags(owner, book) == [{2, "Mine"}]
    end

    test "all of your bookmarks: only yours, and only in books that are there", ctx do
      %{owner: owner, other: other, book: book} = ctx
      second = book(owner)
      gone = book(owner)
      {:ok, _} = flag(owner, book, 1)
      {:ok, _} = flag(owner, second, 3, "Third")
      {:ok, _} = flag(owner, gone, 1)
      {:ok, _} = flag(other, second, 4, "Theirs")
      :ok = Library.delete_book(gone, actor: owner)

      all = fn user ->
        for flag <- Annotations.list_all_bookmarks!(actor: user),
            do: {flag.book_id, flag.page, flag.name}
      end

      assert Enum.sort(all.(owner)) ==
               Enum.sort([{book.id, 1, nil}, {book.id, 2, "Mine"}, {second.id, 3, "Third"}])

      assert all.(other) == [{second.id, 4, "Theirs"}]
    end

    test "nobody says whose a note is", %{owner: owner, other: other, book: book} do
      assert {:error, %Ash.Error.Invalid{}} =
               Annotations.put_bookmark(%{book_id: book.id, page: 3, user_id: owner.id},
                 actor: other
               )
    end

    test "signed out is refused", %{book: book} do
      for result <- [
            Annotations.list_marks(book.id),
            Annotations.list_bookmarks(book.id),
            Annotations.list_all_bookmarks(),
            put(nil, book, 1),
            put(nil, book, 1, []),
            flag(nil, book, 1),
            Annotations.delete_bookmark(book.id, 2),
            import_notes(nil, book, [{1, [stroke()]}], [])
          ] do
        assert {:error, %Ash.Error.Forbidden{}} = result
      end
    end

    # AshAdmin shows every relationship of a record, private ones too, and can turn
    # the policies off. Many people can share the password of /sysadmin.
    test "AshAdmin has no way to the notes" do
      for domain <- Application.fetch_env!(:folio, :ash_domains),
          AshAdmin.Domain.show?(domain),
          resource <- Ash.Domain.Info.resources(domain),
          to <- [resource | Enum.map(Ash.Resource.Info.relationships(resource), & &1.destination)] do
        refute Ash.Resource.Info.domain(to) == Annotations, "#{inspect(resource)} leads to notes"
      end
    end

    test "a deleted book's notes are kept, and out of reach", ctx do
      %{owner: owner, book: book} = ctx
      :ok = Library.delete_book(book, authorize?: false)

      assert marks(owner, book) == []
      assert flags(owner, book) == []
      assert {:error, _} = put(owner, book, 1)
      assert {:error, _} = put(owner, book, 1, [])
      assert {:error, _} = flag(owner, book, 1)
      assert {:error, _} = Annotations.delete_bookmark(book.id, 2, actor: owner)

      assert Ash.count!(Folio.Annotations.Mark, authorize?: false) == 1
      assert Ash.count!(Folio.Annotations.Bookmark, authorize?: false) == 1
    end
  end

  describe "the counts of a book" do
    test "are those of the person who asks", %{owner: owner, other: other, book: book} do
      put(owner, book, 1)
      put(owner, book, 2)
      flag(owner, book, 2)
      put(other, book, 1)

      assert count(owner, book) == {2, 1}
      assert count(other, book) == {1, 0}
      assert count(nil, book) == {0, 0}
    end

    test "take no query for each book", %{owner: owner, book: book} do
      list = fn ->
        Library.list_books!(actor: owner, load: [:marked_pages, :bookmark_count, :can_edit])
      end

      put(owner, book, 1)
      one = queries(list)
      for _ <- 1..5, do: owner |> book() |> then(&put(owner, &1, 1))

      assert queries(list) == one
      assert length(list.()) == 6
    end
  end

  # How many queries this process makes in `fun`
  defp queries(fun) do
    test = self()
    id = make_ref()

    :telemetry.attach(
      id,
      [:folio, :repo, :query],
      fn _, _, _, _ -> if self() == test, do: send(test, id) end,
      nil
    )

    fun.()
    :telemetry.detach(id)
    drain(id, 0)
  end

  defp drain(id, n) do
    receive do
      ^id -> drain(id, n + 1)
    after
      0 -> n
    end
  end
end
