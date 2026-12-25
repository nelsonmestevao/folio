defmodule Folio.Library.Book.OutlineEntry do
  @moduledoc """
  A line of a book's contents, as `readOutline` in `app/engine/pdfdoc.js` finds
  it. A line that leads nowhere has no page.
  """

  use Ash.Resource, data_layer: :embedded, extensions: [AshTypescript.Resource]

  typescript do
    type_name "BookOutlineEntry"
  end

  actions do
    defaults [:read, :destroy, create: :*, update: :*]
  end

  validations do
    # Not only for the title, which is required anyway. For a list of records with
    # no validations, Ash takes a shortcut that drops unknown keys in silence.
    validate present(:title)
  end

  attributes do
    attribute :title, Folio.Library.PlainText,
      allow_nil?: false,
      public?: true,
      constraints: [max_length: 1000]

    attribute :page, :integer, public?: true, constraints: [min: 1, max: 100_000]

    attribute :depth, :integer,
      allow_nil?: false,
      public?: true,
      default: 0,
      constraints: [min: 0, max: 10]
  end
end
