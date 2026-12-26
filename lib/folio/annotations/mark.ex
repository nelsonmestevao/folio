defmodule Folio.Annotations.Mark do
  @moduledoc """
  What one person drew and typed on one page of a book.
  """

  use Ash.Resource,
    otp_app: :folio,
    domain: Folio.Annotations,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [AshTypescript.Resource]

  alias Folio.Annotations.Changes.CheckPage
  alias Folio.Annotations.Mark.Actions
  alias Folio.Annotations.Mark.Changes
  alias Folio.Annotations.Strokes
  alias Folio.Library.PlainText

  # The most that a book can have
  @max_page 100_000

  postgres do
    table "marks"
    repo Folio.Repo

    references do
      reference :user, on_delete: :delete
      reference :book, on_delete: :delete, index?: true
    end
  end

  typescript do
    type_name "Mark"
  end

  actions do
    defaults [:read, :destroy]

    read :list do
      description "Your strokes in a book, by page."
      argument :book_id, :uuid, allow_nil?: false
      filter expr(book_id == ^arg(:book_id))
      prepare build(sort: [page: :asc])
    end

    action :put, :map do
      description "Save all your strokes on a page, in place of those before. An empty list deletes them. Gives the page's new version."
      constraints fields: [version: [type: :string, allow_nil?: false]]
      transaction? true
      argument :book_id, :uuid, allow_nil?: false
      argument :page, :integer, allow_nil?: false, constraints: [min: 1, max: @max_page]
      argument :strokes, Strokes, allow_nil?: false, sensitive?: true

      argument :base_version, :string do
        description "The version of the strokes that these are based on, or `none` for a page that had none. If it is not the newest, nothing is saved."
        allow_nil? false
      end

      argument :knows_typed, :boolean do
        description "Does the app that saves know typed notes? One from before them would leave them out, so it can't change a page that has some."
        allow_nil? false
        default false
      end

      argument :knows_lines, :boolean do
        description "The same for lines under words that have no note."
        allow_nil? false
        default false
      end

      run Actions.Put
    end

    action :import do
      description "Add notes from a backup: strokes to pages where you have none, and bookmarks. Everything goes in, or nothing."
      transaction? true
      argument :book_id, :uuid, allow_nil?: false

      argument :marks, {:array, :map} do
        allow_nil? false
        default []
        sensitive? true

        constraints items: [
                      fields: [
                        page: [
                          type: :integer,
                          allow_nil?: false,
                          constraints: [min: 1, max: @max_page]
                        ],
                        strokes: [type: Strokes, allow_nil?: false]
                      ]
                    ]
      end

      argument :bookmarks, {:array, :map} do
        allow_nil? false
        default []
        sensitive? true

        constraints items: [
                      fields: [
                        page: [
                          type: :integer,
                          allow_nil?: false,
                          constraints: [min: 1, max: @max_page]
                        ],
                        name: [type: PlainText, constraints: [max_length: 1000]]
                      ]
                    ]
      end

      run Actions.Import
    end

    # The two below are for `:put` and `:import`, which look after empty strokes,
    # versions, and how much there may be.
    create :save do
      accept [:book_id, :page, :strokes]
      upsert? true
      upsert_identity :one_per_page
      upsert_fields [:strokes, :size, :version, :updated_at]
      change relate_actor(:user, allow_nil?: true)
      change CheckPage
      change Changes.Measure
    end

    create :add do
      accept [:book_id, :page, :strokes]
      upsert? true
      upsert_identity :one_per_page
      upsert_fields [:strokes]
      # What is there stays.
      upsert_condition expr(false)
      change relate_actor(:user, allow_nil?: true)
      change CheckPage
      change Changes.Measure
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

    attribute :strokes, Strokes do
      allow_nil? false
      public? true
      sensitive? true
      filterable? false
      sortable? false
    end

    attribute :size, :integer do
      description "How many bytes the strokes are as JSON"
      allow_nil? false
    end

    # Random, and new with every save. A number that counts up would start again
    # when a page is deleted, and could then be the one that an old save is based on.
    attribute :version, :uuid do
      allow_nil? false
      public? true
      writable? false
      default &Ash.UUID.generate/0
    end

    create_timestamp :inserted_at
    update_timestamp :updated_at, public?: true
  end

  relationships do
    belongs_to :user, Folio.Accounts.User, allow_nil?: false
    belongs_to :book, Folio.Library.Book, allow_nil?: false
  end

  identities do
    identity :one_per_page, [:user_id, :book_id, :page]
  end
end
