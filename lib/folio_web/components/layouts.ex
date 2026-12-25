defmodule FolioWeb.Layouts do
  @moduledoc """
  The HTML document around every page of the app.
  """
  use FolioWeb, :html

  embed_templates "layouts/*"
end
