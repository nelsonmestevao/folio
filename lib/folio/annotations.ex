defmodule Folio.Annotations do
  @moduledoc """
  What people write in the books: strokes and bookmarks. Only the person who
  made them can read or change them.

  They are not in AshAdmin: many people can share the password of `/sysadmin`.
  Nor are they in the log (`Folio.Annotations.LogFilter`).

  The notes of a deleted book stay in the database, but nobody can reach them.
  """

  use Ash.Domain, otp_app: :folio, extensions: [AshTypescript.Rpc]

  alias Folio.Annotations.Bookmark
  alias Folio.Annotations.Mark

  # A book's strokes are read all at once, so there has to be an end to them. A
  # page full of handwriting is about 1 MB.
  @max_bytes 100 * 1024 * 1024

  typescript_rpc do
    resource Mark do
      rpc_action :list_marks, :list
      rpc_action :put_mark, :put
      rpc_action :import_notes, :import
    end

    resource Bookmark do
      rpc_action :list_bookmarks, :list
      rpc_action :list_all_bookmarks, :list_all
      rpc_action :put_bookmark, :put
      rpc_action :delete_bookmark, :delete
    end
  end

  resources do
    resource Mark do
      define :list_marks, action: :list, args: [:book_id]
      define :put_mark, action: :put, args: [:book_id, :page, :strokes, :base_version]
      define :import_notes, action: :import, args: [:book_id, :marks, :bookmarks]
    end

    resource Bookmark do
      define :list_bookmarks, action: :list, args: [:book_id]
      define :list_all_bookmarks, action: :list_all
      define :put_bookmark, action: :put
      define :delete_bookmark, action: :delete, args: [:book_id, :page]
    end
  end

  @doc "How many bytes of strokes one person may keep in one book, as JSON."
  def max_bytes, do: @max_bytes
end
