defmodule Folio.Library.Word do
  @moduledoc """
  The name of something in the engine, like a style, a typeface or a paper in
  `app/engine/type/styles.js`: up to 40 letters, digits and dashes.
  """

  use Ash.Type.NewType,
    subtype_of: :string,
    constraints: [match: {Spark.Regex, :cache, [~S/\A[a-zA-Z0-9-]{1,40}\z/, ""]}]
end
