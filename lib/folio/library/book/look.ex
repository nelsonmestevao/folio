defmodule Folio.Library.Book.Look do
  @moduledoc """
  How a book is bound, as `chooseLook` in `app/engine/textures.ts` picks it. It
  comes from the uploader's browser and is drawn in everyone's, so a colour has
  to be a hex colour and the rest a known word.
  """

  use Ash.Resource, data_layer: :embedded, extensions: [AshTypescript.Resource]

  @hex ~S/\A#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\z/

  typescript do
    type_name "BookLook"
  end

  actions do
    defaults [:read, :destroy, create: :*, update: :*]
  end

  attributes do
    for name <- [:cloth, :ink, :accent] do
      attribute name, :string do
        allow_nil? false
        public? true
        constraints match: {Spark.Regex, :cache, [@hex, ""]}
      end
    end

    attribute :spine_style, :atom, public?: true, constraints: [one_of: [:serif, :mono, :sans]]

    # The version of the lettering
    attribute :type, :integer, public?: true, constraints: [min: 0, max: 100]

    attribute :motif, :atom,
      public?: true,
      constraints: [one_of: [:rings, :grid, :waves, :stack, :orbit]]

    attribute :cover_mode, :atom,
      allow_nil?: false,
      public?: true,
      constraints: [one_of: [:image, :cloth]]

    attribute :material, :atom, public?: true, constraints: [one_of: [:cloth, :leather]]
  end
end
