defmodule Folio.Annotations.Bookmark do
  @moduledoc """
  A page that one person marked in a book, with a name if they gave it one.

  It has the number of the page and not of the spread, which depends on how the
  leaves are laid (`app/engine/leaves.ts`).
  """

  use Ash.Resource,
    otp_app: :folio,
    domain: Folio.Annotations,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [AshTypescript.Resource]

  alias Folio.Annotations.Bookmark.Actions
  alias Folio.Annotations.Changes.CheckPage
  alias Folio.Library.PlainText

  # The most that a book can have
  @max_page 100_000

  postgres do
    table "bookmarks"
    repo Folio.Repo

    references do
      reference :user, on_delete: :delete
      reference :book, on_delete: :delete, index?: true
    end
  end

  typescript do
    type_name "Bookmark"
  end

  actions do
    defaults [:read, :destroy]

    read :list do
      description "Your bookmarks in a book, by page."
      argument :book_id, :uuid, allow_nil?: false
      filter expr(book_id == ^arg(:book_id))
      prepare build(sort: [page: :asc])
    end

    read :list_all do
      description "Your bookmarks in every book, for the shelf."
      prepare build(sort: [book_id: :asc, page: :asc])
    end

    create :put do
      description "Bookmark a page, or give its bookmark another name. Without a name it has none."
      accept [:book_id, :page, :name]
      upsert? true
      upsert_identity :one_per_page
      upsert_fields [:name]
      change relate_actor(:user, allow_nil?: true)
      change CheckPage
    end

    create :add do
      description "For an import: a name that is there stays."
      accept [:book_id, :page, :name]
      upsert? true
      upsert_identity :one_per_page
      upsert_fields [:name]
      upsert_condition expr(is_nil(name))
      change relate_actor(:user, allow_nil?: true)
      change CheckPage
    end

    action :delete do
      description "Take the bookmark off a page. It is fine if there is none."
      argument :book_id, :uuid, allow_nil?: false
      argument :page, :integer, allow_nil?: false, constraints: [min: 1, max: @max_page]
      run Actions.Delete
    end
  end

  policies do
    # Strict, so that someone signed out gets an error and not an empty list.
    policy always() do
      access_type :strict
      authorize_if actor_present()
    end

    policy action_type([:read, :destroy]) do
      authorize_if expr(user_id == ^actor(:id) and exists(book, is_nil(archived_at)))
    end

    # Both only ever write for the actor.
    policy action_type([:create, :action]) do
      authorize_if always()
    end
  end

  attributes do
    uuid_primary_key :id

    attribute :page, :integer,
      allow_nil?: false,
      public?: true,
      constraints: [min: 1, max: @max_page]

    attribute :name, PlainText,
      public?: true,
      sensitive?: true,
      constraints: [max_length: 1000]

    create_timestamp :inserted_at
  end

  relationships do
    belongs_to :user, Folio.Accounts.User, allow_nil?: false

    belongs_to :book, Folio.Library.Book do
      allow_nil? false
      attribute_public? true
    end
  end

  identities do
    identity :one_per_page, [:user_id, :book_id, :page]
  end
end
