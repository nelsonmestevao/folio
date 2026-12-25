defmodule Folio.AshTypescriptManifest do
  @moduledoc """
  What `mix ash.codegen` writes to the TypeScript client in `app/lib/`.
  """

  use AshTypescript.Manifest, otp_app: :folio
end
