defmodule Folio.Secrets do
  @moduledoc """
  Gives AshAuthentication its secrets from the app's config.
  """

  use AshAuthentication.Secret

  def secret_for(
        [:authentication, :tokens, :signing_secret],
        Folio.Accounts.User,
        _opts,
        _context
      ) do
    Application.fetch_env(:folio, :token_signing_secret)
  end
end
