defmodule Folio.LibrarySavingTest do
  # Counts the files in the storage folder, and changes where that is.
  use Folio.DataCase, async: false

  import Folio.Fixtures

  alias Ecto.Adapters.SQL.Sandbox
  alias Folio.Library
  alias Folio.Library.Book
  alias Folio.Storage

  @moduletag :tmp_dir

  setup %{tmp_dir: tmp_dir} do
    was = Application.fetch_env!(:folio, Storage.Service)
    on_exit(fn -> Application.put_env(:folio, Storage.Service, was) end)

    Application.put_env(:folio, Storage.Service, root: tmp_dir)
    :ok
  end

  defp upload(meta, user),
    do: meta |> Map.put(:pdf, file("%PDF-1.7 x")) |> Library.upload_book(actor: user)

  test "a file that can't be saved leaves no book, and no other file", %{tmp_dir: tmp_dir} do
    user = user()
    # Gone by the time it is copied: the cover before it is saved already.
    pdf = file("%PDF-1.7 x")

    meta =
      Map.merge(book_meta(), %{cover: file(<<0xFF, 0xD8, 0xFF>>), pdf: pdf, source: file("x")})

    changeset =
      Book
      |> Ash.Changeset.for_create(:upload, meta, actor: user)
      |> Ash.Changeset.before_transaction(
        fn changeset ->
          File.rm!(pdf.path)
          changeset
        end,
        prepend?: true
      )

    assert_raise Ash.Error.Unknown, fn -> Ash.create!(changeset) end

    assert Ash.count!(Book, authorize?: false) == 0
    assert File.ls!(tmp_dir) == []
  end

  test "a book that can't be saved leaves no file", %{tmp_dir: tmp_dir} do
    user = user()
    meta = Map.put(book_meta(), :pdf, file("%PDF-1.7 x"))

    result =
      Book
      |> Ash.Changeset.for_create(:upload, meta, actor: user)
      |> Ash.Changeset.after_action(fn _changeset, _book ->
        assert [_] = File.ls!(tmp_dir)
        {:error, "no"}
      end)
      |> Ash.create()

    assert {:error, _} = result
    assert Ash.count!(Book, authorize?: false) == 0
    assert Ash.count!(Storage.Blob, authorize?: false) == 0
    assert File.ls!(tmp_dir) == []
  end

  test "a folder that can't be written to leaves no book", %{tmp_dir: tmp_dir} do
    user = user()
    path = Path.join(tmp_dir, "not-a-folder")
    File.write!(path, "")
    Application.put_env(:folio, Storage.Service, root: path)

    assert_raise Ash.Error.Unknown, fn -> upload(book_meta(), user) end
    assert Ash.count!(Book, authorize?: false) == 0
  end

  test "a file refused for its kind is never copied", %{tmp_dir: tmp_dir} do
    assert {:error, _} =
             book_meta()
             |> Map.put(:pdf, file("MZ"))
             |> Library.upload_book(actor: user())

    assert File.ls!(tmp_dir) == []
  end

  test "the same file from many people at once is one book", %{tmp_dir: tmp_dir} do
    # Real connections and real commits, since the race is in the database.
    Sandbox.unboxed_run(Folio.Repo, fn ->
      people = for _ <- 1..4, do: user()
      meta = book_meta()

      try do
        results =
          people
          |> Enum.map(fn person ->
            Task.async(fn ->
              Sandbox.unboxed_run(Folio.Repo, fn -> upload(meta, person) end)
            end)
          end)
          |> Task.await_many()

        assert [{:ok, %{id: id}}] = Enum.filter(results, &match?({:ok, _}, &1))

        assert List.delete(results, Enum.find(results, &match?({:ok, _}, &1))) ==
                 List.duplicate({:error, {:already_here, id}}, 3)

        assert [_] = File.ls!(tmp_dir)
      after
        Folio.Repo.query!(
          "TRUNCATE books, books_versions, storage_attachments, storage_blobs, users, user_identities CASCADE"
        )
      end
    end)
  end
end
