defmodule Folio.Library.Book.Text.Sheet do
  @moduledoc "The paper that a typesetting style asks for."

  use Ash.Resource, data_layer: :embedded, extensions: [AshTypescript.Resource]

  typescript do
    type_name "BookTextSheet"
  end

  actions do
    defaults [:read, :destroy, create: :*, update: :*]
  end

  attributes do
    attribute :type, Folio.Library.Word, allow_nil?: false, public?: true
  end
end
