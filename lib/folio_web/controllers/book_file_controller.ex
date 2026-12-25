defmodule FolioWeb.BookFileController do
  @moduledoc """
  Sends the files of a book to anyone who asks. The server hands the file to the
  system to send, so its size doesn't matter.

  A stranger uploaded these, so a browser must never run one as a page of ours.
  The type is fixed for each kind of file, it is a download, and its own
  Content-Security-Policy (in the router) allows it nothing.
  """

  use FolioWeb, :controller

  alias Folio.Library
  alias Folio.Library.BookFile

  require Logger

  def pdf(conn, params), do: send_book_file(conn, params, :pdf)
  def cover(conn, params), do: send_book_file(conn, params, :cover)
  def source(conn, params), do: send_book_file(conn, params, :source)
  def map(conn, params), do: send_book_file(conn, params, :map)

  # The path is the storage folder and a key that the server made.
  # sobelow_skip ["Traversal.FileModule", "Traversal.SendDownload"]
  defp send_book_file(conn, %{"id" => id}, name) do
    with {:ok, %{path: path, file_name: file_name}} <- Library.book_file(id, name),
         {:on_disk, true, _} <- {:on_disk, File.regular?(path), path} do
      conn
      # A book's files never change. The uploader picked the name, so the ending is
      # ours, and `send_download` encodes the rest: nothing in it can end the header.
      |> put_resp_header("cache-control", "public, max-age=31536000, immutable")
      |> send_download({:file, path},
        filename: Path.rootname(file_name) <> BookFile.extension(name, path),
        content_type: BookFile.content_type(name)
      )
    else
      {:on_disk, false, path} ->
        Logger.error("The #{name} of book #{id} is missing on disk: #{path}")
        not_found(conn)

      {:error, :not_found} ->
        not_found(conn)
    end
  end

  defp not_found(conn), do: conn |> put_status(404) |> text("Not Found")
end
