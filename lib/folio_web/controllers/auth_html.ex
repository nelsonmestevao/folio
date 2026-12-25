defmodule FolioWeb.AuthHTML do
  @moduledoc """
  The page that says a sign-in failed. It is a whole HTML document with no
  JavaScript, because the root layout loads the reader.
  """
  use FolioWeb, :html

  embed_templates "auth_html/*"
end
