defmodule Folio.Library.Book.Text do
  @moduledoc """
  How a book was made from a text or an EPUB: what the file says about itself,
  and how it was typeset. `saidOf` in `app/engine/textbook.js` puts it together.
  """

  use Ash.Resource, data_layer: :embedded, extensions: [AshTypescript.Resource]

  alias Folio.Library.Book.Text
  alias Folio.Library.PlainText
  alias Folio.Library.Word

  typescript do
    type_name "BookText"
  end

  actions do
    defaults [:read, :destroy, create: :*, update: :*]
  end

  attributes do
    attribute :kind, Word, public?: true
    attribute :title, PlainText, public?: true, constraints: [max_length: 1000]
    attribute :subtitle, PlainText, public?: true, constraints: [max_length: 1000]
    attribute :author, PlainText, public?: true, constraints: [max_length: 1000]
    attribute :year, :integer, public?: true, constraints: [min: -10_000, max: 10_000]
    attribute :lang, PlainText, public?: true, constraints: [max_length: 40]

    attribute :suits, {:array, Word}, public?: true, constraints: [max_length: 40]

    attribute :best, Word, public?: true
    attribute :notes, :integer, public?: true, constraints: [min: 0, max: 1_000_000]
    attribute :style, Word, allow_nil?: false, public?: true
    attribute :front, :integer, public?: true, constraints: [min: 0, max: 100_000]
    attribute :choice, Text.Choice, public?: true
    attribute :sheet, Text.Sheet, public?: true
  end
end
