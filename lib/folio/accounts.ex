defmodule Folio.Accounts do
  @moduledoc """
  The people who use Folio, and how they sign in.
  """

  use Ash.Domain, otp_app: :folio, extensions: [AshAdmin.Domain]

  admin do
    show? true
  end

  resources do
    resource Folio.Accounts.Token
    resource Folio.Accounts.User
  end
end
