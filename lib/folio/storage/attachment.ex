defmodule Folio.Storage.Attachment do
  @moduledoc """
  Links a `Folio.Storage.Blob` to a book. `name` says which file of the book it
  is.
  """

  use Ash.Resource,
    otp_app: :folio,
    domain: Folio.Storage,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [AshStorage.AttachmentResource]

  postgres do
    table "storage_attachments"
    repo Folio.Repo

    references do
      reference :book, on_delete: :delete
    end

    custom_indexes do
      index [:blob_id]
    end
  end

  attachment do
    blob_resource Folio.Storage.Blob
    belongs_to_resource :book, Folio.Library.Book
  end

  policies do
    policy always() do
      # An error, and not an empty list
      access_type :strict
      forbid_if always()
    end
  end

  attributes do
    uuid_primary_key :id
    create_timestamp :inserted_at
  end

  identities do
    identity :one_of_each, [:book_id, :name]
  end
end
