defmodule Folio.Dictionaries.Dictionary do
  @moduledoc """
  A dictionary that the server has, or is fetching. Everyone may use it, signed in
  or not. Someone who is signed in may add one, by its id in the list.
  """

  use Ash.Resource,
    otp_app: :folio,
    domain: Folio.Dictionaries,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [AshAdmin.Resource, AshTypescript.Resource]

  alias Folio.Dictionaries.Dictionary.Changes

  # For looking only
  admin do
    read_actions [:list]
    create_actions []
    update_actions []
    destroy_actions []
  end

  postgres do
    table "dictionaries"
    repo Folio.Repo

    references do
      reference :user, on_delete: :nilify, index?: true
    end
  end

  typescript do
    type_name "Dictionary"
  end

  actions do
    defaults [:read]

    read :list do
      description "Every dictionary that was added."
      prepare build(sort: [id: :asc])
    end

    create :add do
      description "Fetch a dictionary for everyone. One that is there or on its way stays as it is, and one that failed is tried again."
      accept [:id]
      upsert? true
      upsert_condition expr(state == :failed)
      return_skipped_upsert? true
      upsert_fields [:edition, :entry, :size, :state]
      # (the policy says that somebody has to be signed in, in its own words)
      change relate_actor(:user, allow_nil?: true)
      change Changes.Describe
      change Changes.StartFetch
    end

    # The job that fetches it uses these three (Folio.Dictionaries.Fetch)
    update :progress do
      accept [:fetched]
    end

    update :finish do
      accept []
      change set_attribute(:state, :ready)
      change atomic_update(:fetched, expr(size))
    end

    update :fail do
      accept []
      change set_attribute(:state, :failed)
    end
  end

  policies do
    policy action_type(:read) do
      authorize_if always()
    end

    policy action(:add) do
      authorize_if actor_present()
    end

    # Only the server does these, and it goes around the policies
    policy action_type(:update) do
      forbid_if always()
    end
  end

  attributes do
    attribute :id, :string do
      description "Its id in the list, like `w-pt`"
      primary_key? true
      allow_nil? false
      public? true
      constraints max_length: 41
    end

    attribute :edition, :integer, allow_nil?: false, public?: true

    attribute :entry, :map do
      description "What the list said about it when it was added"
      allow_nil? false
    end

    attribute :state, :atom do
      allow_nil? false
      public? true
      default :fetching
      constraints one_of: [:fetching, :ready, :failed]
    end

    attribute :fetched, :integer do
      description "How many bytes have come"
      allow_nil? false
      public? true
      default 0
    end

    attribute :size, :integer do
      description "How many bytes all its files have"
      allow_nil? false
      public? true
    end

    create_timestamp :inserted_at
    update_timestamp :updated_at
  end

  relationships do
    belongs_to :user, Folio.Accounts.User do
      description "Who added it"
    end
  end
end
