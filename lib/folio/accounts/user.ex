defmodule Folio.Accounts.User do
  @moduledoc """
  A person who has signed in with Google.
  """

  use Ash.Resource,
    otp_app: :folio,
    domain: Folio.Accounts,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [AshAuthentication, AshTypescript.Resource]

  authentication do
    tokens do
      enabled? true
      token_resource Folio.Accounts.Token
      token_lifetime {Application.compile_env!(:folio, :session_days), :days}
      signing_secret Folio.Secrets
      store_all_tokens? true
      require_token_presence_for_authentication? true
    end

    strategies do
      # Google through OpenID Connect. AshAuthentication's own `google` strategy
      # is plain OAuth2: it has no nonce, and no signed ID token to check.
      oidc :google do
        base_url Folio.Secrets
        client_id Folio.Secrets
        client_secret Folio.Secrets
        redirect_uri Folio.Secrets
        client_authentication_method "client_secret_post"
        authorization_params scope: "email profile"
        nonce true
        code_verifier true
        # The register action refuses an email that Google has not verified.
        trust_email_verified? true
        identity_resource Folio.Accounts.UserIdentity
      end
    end
  end

  postgres do
    table "users"
    repo Folio.Repo

    # The primary key is unique already.
    skip_unique_indexes [:id]
  end

  typescript do
    type_name "User"
  end

  actions do
    defaults [:read]

    read :get_by_subject do
      description "Get a user by the subject claim in a JWT"
      argument :subject, :string, allow_nil?: false
      get? true
      prepare AshAuthentication.Preparations.FilterBySubject
    end

    read :current_user do
      description "The person who is signed in, or nothing."
      get? true
      # Not `filter`, which makes it an error when nobody is signed in.
      prepare build(filter: expr(id == ^actor(:id)))
    end

    create :register_with_google do
      description "Sign a person in with Google: makes a user the first time, and updates them after that."
      argument :user_info, :map, allow_nil?: false
      argument :oauth_tokens, :map, allow_nil?: false, sensitive?: true

      # `IdentityChange` puts in the id of the user this Google account belongs
      # to. So only the account counts, and never the email.
      upsert? true
      upsert_identity :id
      upsert_fields [:email, :name, :avatar_url]

      change Folio.Accounts.User.Changes.FromGoogle
      change AshAuthentication.GenerateTokenChange
      change AshAuthentication.Strategy.OAuth2.IdentityChange
      change Folio.Accounts.User.Changes.RequireIdentity
    end
  end

  policies do
    bypass AshAuthentication.Checks.AshAuthenticationInteraction do
      authorize_if always()
    end

    policy action(:current_user) do
      authorize_if expr(id == ^actor(:id))
    end
  end

  attributes do
    uuid_primary_key :id

    # Not unique: Google may give an address to someone else later.
    attribute :email, :string, allow_nil?: false, public?: true

    # Google may leave these out.
    attribute :name, :string, public?: true
    attribute :avatar_url, :string, public?: true
  end

  identities do
    identity :id, [:id]
  end
end
