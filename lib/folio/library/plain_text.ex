defmodule Folio.Library.PlainText do
  @moduledoc """
  Text from a stranger's book: a string without null bytes, which Postgres can't
  store. It is not HTML, whatever is in it: the page has to show it as text.
  """

  use Ash.Type.NewType,
    subtype_of: :string,
    constraints: [match: {Spark.Regex, :cache, [~S/\A[^\x00]*\z/, "u"]}]
end
