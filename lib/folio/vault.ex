defmodule Folio.Vault do
  @moduledoc """
  Encrypts the attributes that `AshCloak` marks, with AES in GCM mode.

  The key is in `config :folio, Folio.Vault`, and production reads it from
  `CLOAK_KEY`.
  """
  use Cloak.Vault, otp_app: :folio
end
