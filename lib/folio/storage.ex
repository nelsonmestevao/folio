defmodule Folio.Storage do
  @moduledoc """
  The files of books, on disk through AshStorage. Nothing outside the server
  reads these records: every policy check refuses them, and `Folio.Library`
  goes around it.
  """

  use Ash.Domain, otp_app: :folio

  resources do
    resource Folio.Storage.Attachment
    resource Folio.Storage.Blob
  end
end
