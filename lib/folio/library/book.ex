defmodule Folio.Library.Book do
  @moduledoc """
  A book on the shared shelf. Everyone may read it, signed in or not; only the
  person who uploaded it may rename or delete it.

  The browser works out nearly everything here from the file, so all of it is
  bounded, and none of it is trusted. The files are the server's own copies: see
  `Folio.Library.BookFile`.
  """

  use Ash.Resource,
    otp_app: :folio,
    domain: Folio.Library,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [
      AshArchival.Resource,
      AshPaperTrail.Resource,
      AshAdmin.Resource,
      AshTypescript.Resource
    ]

  alias Folio.Annotations.Bookmark
  alias Folio.Annotations.Mark
  alias Folio.Library.Book.Changes
  alias Folio.Library.Book.Look
  alias Folio.Library.Book.OutlineEntry
  alias Folio.Library.Book.Text
  alias Folio.Library.Book.Validations
  alias Folio.Library.PlainText

  # For looking only. Files need the upload's own checks.
  admin do
    read_actions [:list]
    create_actions []
    update_actions []
    destroy_actions []
  end

  postgres do
    table "books"
    repo Folio.Repo

    identity_wheres_to_sql unique_fingerprint: "archived_at IS NULL"

    custom_indexes do
      index [:uploader_id]
    end
  end

  paper_trail do
    primary_key_type :uuid_v7
    change_tracking_mode :changes_only
    store_action_name? true
    # An outline can be long, and never changes.
    ignore_attributes [:outline, :inserted_at, :updated_at]
    belongs_to_actor :user, Folio.Accounts.User, domain: Folio.Accounts
    apply_can_read_policy? true
    mixin Folio.Library.Book.VersionPolicies
  end

  typescript do
    type_name "Book"
  end

  actions do
    defaults [:read, :destroy]

    read :list do
      description "Every book, the oldest first."
      prepare build(sort: [inserted_at: :asc, id: :asc])
    end

    create :upload do
      description "Add a book with its files. The book and its files are saved together, or not at all."

      accept [
        :title,
        :author,
        :pages,
        :aspect,
        :page_w,
        :page_h,
        :file_name,
        :outline,
        :look,
        :cover_v,
        :cut,
        :from,
        :text,
        :rtl
      ]

      argument :pdf, :file, allow_nil?: false
      argument :cover, :file
      argument :source, :file
      argument :map, :file

      validate Validations.Files

      change relate_actor(:uploader)
      change Changes.StoreFiles
    end

    update :update do
      primary? true
      accept [:title, :author]
    end
  end

  policies do
    policy action_type(:read) do
      authorize_if always()
    end

    policy action(:upload) do
      authorize_if actor_present()
    end

    policy action([:update, :destroy]) do
      authorize_if relates_to_actor_via(:uploader)
    end
  end

  attributes do
    uuid_primary_key :id

    attribute :title, PlainText,
      allow_nil?: false,
      public?: true,
      constraints: [max_length: 1000]

    attribute :author, PlainText,
      allow_nil?: false,
      public?: true,
      default: "",
      constraints: [allow_empty?: true, max_length: 1000]

    attribute :pages, :integer,
      allow_nil?: false,
      public?: true,
      constraints: [min: 1, max: 100_000]

    attribute :aspect, :float do
      description "A page's width over its height"
      allow_nil? false
      public? true
      constraints min: 0.01, max: 100.0
    end

    # In points, like a PDF's
    attribute :page_w, :float, public?: true, constraints: [greater_than: 0, max: 1_000_000]
    attribute :page_h, :float, public?: true, constraints: [greater_than: 0, max: 1_000_000]

    attribute :size, :integer do
      description "The size of the PDF in bytes, as the server measured it"
      allow_nil? false
      public? true
    end

    attribute :file_name, PlainText do
      description "What the uploaded file was called: a PDF, a text or an EPUB"
      allow_nil? false
      public? true
      constraints max_length: 500
    end

    attribute :outline, {:array, OutlineEntry},
      allow_nil?: false,
      public?: true,
      default: [],
      constraints: [max_length: 400]

    attribute :fingerprint, :string do
      description "The SHA-256 of the source, or of the PDF without one. The same file is on the shelf only once."
      allow_nil? false
      public? true
    end

    attribute :look, Look, allow_nil?: false, public?: true

    attribute :cover_v, :integer do
      description "Which version of the engine judged the cover"
      public? true
      constraints min: 0, max: 1000
    end

    attribute :cut, :integer do
      description "The page the leaves begin with when page 1 is the cover (app/engine/leaves.js)"
      public? true
      constraints min: 1, max: 100_000
    end

    attribute :from, :integer do
      description "The page on the front of the first leaf (app/engine/leaves.js)"
      public? true
      constraints min: 1, max: 100_000
    end

    attribute :text, Text do
      description "How the book was typeset. Empty for a book that came as a PDF."
      public? true
    end

    attribute :rtl, :boolean, allow_nil?: false, public?: true, default: false

    create_timestamp :inserted_at, public?: true
    update_timestamp :updated_at
  end

  relationships do
    belongs_to :uploader, Folio.Accounts.User do
      allow_nil? false
      attribute_public? true
    end
  end

  calculations do
    calculate :can_edit,
              :boolean,
              expr(not is_nil(^actor(:id)) and uploader_id == ^actor(:id)) do
      description "Whether the person who asks may rename or delete the book"
      allow_nil? false
      public? true
    end

    # Not through a relationship: AshAdmin would show everybody's notes with it.
    calculate :marked_pages,
              :integer,
              expr(count(Mark, filter: expr(book_id == parent(id) and user_id == ^actor(:id)))) do
      description "How many pages the person who asks has drawn on"
      allow_nil? false
      public? true
    end

    calculate :bookmark_count,
              :integer,
              expr(
                count(Bookmark, filter: expr(book_id == parent(id) and user_id == ^actor(:id)))
              ) do
      description "How many bookmarks the person who asks has in the book"
      allow_nil? false
      public? true
    end
  end

  identities do
    identity :unique_fingerprint, [:fingerprint], where: expr(is_nil(archived_at))
  end
end
