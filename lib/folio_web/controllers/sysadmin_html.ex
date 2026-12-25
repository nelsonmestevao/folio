defmodule FolioWeb.SysadminHTML do
  @moduledoc """
  The start page rendered by `FolioWeb.SysadminController`. It is a whole HTML
  document with no JavaScript, because the root layout loads the reader.
  """
  use FolioWeb, :html

  embed_templates "sysadmin_html/*"

  attr :name, :string, required: true
  attr :href, :string, required: true
  slot :inner_block, required: true

  defp tool(assigns) do
    ~H"""
    <li>
      <a href={@href} class="block px-4 py-3 text-inherit no-underline hover:bg-black/5">
        <span class="font-medium">{@name}</span>
        <span class="block text-sm opacity-70">{render_slot(@inner_block)}</span>
      </a>
    </li>
    """
  end
end
