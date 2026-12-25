defmodule Folio.Accounts.UserIdentity do
  @moduledoc """
  The Google account a person signs in with, by Google's own id for it (`sub`).
  AshAuthentication finds the person by it, so they may change their email.
  """

  use Ash.Resource,
    otp_app: :folio,
    domain: Folio.Accounts,
    data_layer: AshPostgres.DataLayer,
    authorizers: [Ash.Policy.Authorizer],
    extensions: [AshAuthentication.UserIdentity]

  user_identity do
    user_resource Folio.Accounts.User
  end

  postgres do
    table "user_identities"
    repo Folio.Repo

    custom_indexes do
      index [:user_id]
    end

    references do
      reference :user, on_delete: :delete
    end
  end

  policies do
    bypass AshAuthentication.Checks.AshAuthenticationInteraction do
      description "AshAuthentication can interact with the identities"
      authorize_if always()
    end
  end
end
