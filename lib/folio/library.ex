defmodule Folio.Library do
  @moduledoc """
  The books that everyone sees.
  """

  use Ash.Domain,
    otp_app: :folio,
    extensions: [AshAdmin.Domain, AshPaperTrail.Domain, AshTypescript.Rpc]

  alias Folio.Library.Book
  alias Folio.Library.BookFile

  require Ash.Query

  admin do
    show? true
  end

  paper_trail do
    include_versions? true
  end

  typescript_rpc do
    resource Book do
      rpc_action :list_books, :list
      rpc_action :get_book, :read, get_by: [:id]
      rpc_action :update_book, :update
      rpc_action :delete_book, :destroy
    end
  end

  resources do
    resource Book do
      define :list_books, action: :list
      define :get_book, action: :read, get_by: [:id]
      define :create_book, action: :upload
      define :update_book, action: :update
      define :delete_book, action: :destroy
    end
  end

  @doc """
  Adds a book, unless the same file is on the shelf: then it says which book
  that is. `attrs` are those of the `:upload` action, files included.
  """
  def upload_book(attrs, opts) do
    fingerprint = fingerprint(attrs)

    with nil <- book_like(fingerprint),
         {:error, error} <- create_book(attrs, opts) do
      # Someone else may have added the same file since we looked.
      case taken?(error) && book_like(fingerprint) do
        %Book{id: id} -> {:error, {:already_here, id}}
        _ -> {:error, error}
      end
    else
      %Book{id: id} -> {:error, {:already_here, id}}
      {:ok, book} -> {:ok, book}
    end
  end

  @doc """
  Where a file of a book is on disk, and what to call it. Everyone may read
  every file of a book that is on the shelf.
  """
  def book_file(id, name) do
    with {:ok, book} <- get_book(id),
         {:ok, %{} = attachment} <- attachment(book, name) do
      {:ok, %{path: Folio.Storage.Service.path(attachment.blob.key), file_name: book.file_name}}
    else
      _ -> {:error, :not_found}
    end
  end

  defp attachment(book, name) do
    if name in BookFile.names() do
      Folio.Storage.Attachment
      |> Ash.Query.filter(book_id == ^book.id and name == ^to_string(name))
      |> Ash.Query.load(:blob)
      |> Ash.read_one(authorize?: false)
    end
  end

  @doc "How many pages the books on the shelf among `ids` have, by id."
  def page_counts(ids) do
    [query: [filter: [id: [in: ids]], select: [:id, :pages]]]
    |> list_books!()
    |> Map.new(&{&1.id, &1.pages})
  end

  # Only a file that was uploaded is read. What is wrong with another one, the
  # `:upload` action says.
  defp fingerprint(attrs) do
    paths =
      for name <- [:pdf, :source],
          %Plug.Upload{path: path} <- [attrs[name] || attrs[to_string(name)]],
          into: %{},
          do: {name, path}

    if is_map_key(paths, :pdf), do: BookFile.fingerprint(paths)
  end

  defp book_like(nil), do: nil

  defp book_like(fingerprint) do
    Book
    |> Ash.Query.filter(fingerprint == ^fingerprint)
    |> Ash.read_one!(authorize?: false)
  end

  defp taken?(error) do
    error
    |> Ash.Error.to_error_class()
    |> Map.fetch!(:errors)
    |> Enum.any?(&(Map.get(&1, :field) == :fingerprint))
  end
end
