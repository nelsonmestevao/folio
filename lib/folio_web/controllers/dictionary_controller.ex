defmodule FolioWeb.DictionaryController do
  @moduledoc """
  The list of dictionaries, and the files of those that the server has. Anyone may
  read them. The server hands a file to the system to send, so its size doesn't matter.
  """

  use FolioWeb, :controller

  alias Folio.Dictionaries
  alias Folio.Dictionaries.Files

  def index(conn, _params) do
    conn
    |> put_resp_header("cache-control", "no-cache")
    |> json(%{dicts: Dictionaries.all()})
  end

  # The path is the storage folder and an entry of the list, which was checked. What
  # was asked for is only compared with it.
  # sobelow_skip ["Traversal.FileModule", "Traversal.SendDownload"]
  def file(conn, %{"id" => id, "edition" => edition, "part" => part}) do
    case Dictionaries.file(id, edition, part) do
      {:ok, path} ->
        conn
        # An edition never changes
        |> put_resp_header("cache-control", "public, max-age=31536000, immutable")
        |> send_download({:file, path},
          filename: "#{id}-#{Files.name(part)}",
          content_type: Files.content_type(part)
        )

      {:error, :not_found} ->
        conn |> put_status(404) |> text("Not Found")
    end
  end
end
