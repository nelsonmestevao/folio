defmodule Folio.Secrets do
  @moduledoc """
  Gives AshAuthentication its secrets from the app's config.
  """

  use AshAuthentication.Secret

  alias Folio.Accounts.User

  def secret_for([:authentication, :tokens, :signing_secret], User, _opts, _context) do
    Application.fetch_env(:folio, :token_signing_secret)
  end

  # base_url, client_id, client_secret and redirect_uri, from config/runtime.exs
  def secret_for([:authentication, :strategies, :google, name], User, _opts, _context) do
    :folio |> Application.fetch_env!(:google) |> Keyword.fetch(name)
  end
end
