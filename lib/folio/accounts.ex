defmodule Folio.Accounts do
  @moduledoc """
  The people who use Folio, and how they sign in.
  """

  use Ash.Domain, otp_app: :folio, extensions: [AshAdmin.Domain, AshTypescript.Rpc]

  admin do
    show? true
  end

  typescript_rpc do
    resource Folio.Accounts.User do
      rpc_action :current_user, :current_user, not_found_error?: false
    end
  end

  resources do
    resource Folio.Accounts.Token
    resource Folio.Accounts.User
    resource Folio.Accounts.UserIdentity
  end
end
