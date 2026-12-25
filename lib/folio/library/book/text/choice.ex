defmodule Folio.Library.Book.Text.Choice do
  @moduledoc """
  What a person picked for the typesetting. Nothing means that the style decides.
  `lookFor` in `app/engine/type/styles.js` reads it.
  """

  use Ash.Resource, data_layer: :embedded, extensions: [AshTypescript.Resource]

  alias Folio.Library.Word

  typescript do
    type_name "BookTextChoice"
  end

  actions do
    defaults [:read, :destroy, create: :*, update: :*]
  end

  attributes do
    attribute :style, Word, public?: true
    attribute :type, Word, public?: true

    # Steps on a slider
    for name <- [:size, :lead, :wide] do
      attribute name, :integer, public?: true, constraints: [min: 0, max: 20]
    end

    for name <- [:easy, :even, :spaced, :endnotes, :head, :hyphens] do
      attribute name, :boolean, public?: true
    end
  end
end
