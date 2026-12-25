defmodule Folio.Storage.Blob do
  @moduledoc """
  A stored file: its random key, which is its name on disk, its size and its
  checksum.
  """

  use Ash.Resource,
    otp_app: :folio,
    domain: Folio.Storage,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [AshStorage.BlobResource]

  postgres do
    table "storage_blobs"
    repo Folio.Repo
  end

  blob do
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
end
