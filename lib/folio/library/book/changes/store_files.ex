defmodule Folio.Library.Book.Changes.StoreFiles do
  @moduledoc """
  Saves a new book's files, and works out its size and fingerprint from them.

  AshStorage's own way to attach a file reads all of it into memory, which is
  too much for a PDF of 200 MB. So this copies the files a piece at a time, and
  makes the same records.

  The copies are made before the transaction, so a slow disk doesn't hold a
  database connection, and the records in it. If anything fails, even with a
  crash, the copies are deleted.
  """

  use Ash.Resource.Change

  alias Folio.Library.BookFile
  alias Folio.Storage

  @impl true
  def change(changeset, _opts, _context) do
    # The keys are made here, so a failed copy can be deleted too.
    files =
      for name <- BookFile.names(),
          file = Ash.Changeset.get_argument(changeset, name),
          {:ok, path} = Ash.Type.File.path(file) do
        %{name: name, path: path, key: AshStorage.generate_key()}
      end

    changeset
    |> Ash.Changeset.before_transaction(&store(&1, files))
    |> Ash.Changeset.after_action(&attach/2)
    |> Ash.Changeset.after_transaction(fn _changeset, result ->
      with {:error, _} <- result, do: Enum.each(files, &Storage.Service.delete(&1.key))
      result
    end)
  end

  defp store(changeset, files) do
    stored =
      Map.new(files, fn %{name: name, path: path, key: key} ->
        {:ok, stored} = Storage.Service.store(path, key)
        {name, stored}
      end)

    fingerprint = files |> Map.new(&{&1.name, &1.path}) |> BookFile.fingerprint()

    changeset
    |> Ash.Changeset.force_change_attribute(:size, stored.pdf.byte_size)
    |> Ash.Changeset.force_change_attribute(:fingerprint, fingerprint)
    |> Ash.Changeset.put_context(:stored_files, stored)
  end

  defp attach(changeset, book) do
    Enum.each(changeset.context.stored_files, fn {name, stored} ->
      blob =
        Ash.create!(
          Storage.Blob,
          Map.merge(stored, %{
            filename: book.file_name,
            content_type: BookFile.content_type(name)
          }),
          authorize?: false
        )

      Ash.create!(
        Storage.Attachment,
        %{name: to_string(name), book_id: book.id, blob_id: blob.id},
        authorize?: false
      )
    end)

    {:ok, book}
  end
end
