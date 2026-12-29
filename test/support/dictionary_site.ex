defmodule Folio.DictionarySite do
  @moduledoc """
  Stands in for the site that the dictionaries come from. It has one of them, small
  and real: the Creole English of Antigua and Barbuda, from Wiktionary (CC BY-SA 4.0,
  test/support/dictionaries/NOTICE.txt).

  `break/1` makes it answer wrongly: `:down`, or `:cut` for files that end too soon.
  """

  @behaviour Plug

  import Plug.Conn

  @root Path.expand("dictionaries", __DIR__)

  def break(how), do: Application.put_env(:folio, __MODULE__, how)
  def mend, do: Application.delete_env(:folio, __MODULE__)

  @impl true
  def init(options), do: options

  @impl true
  def call(%{path_info: [_site | path]} = conn, _options) do
    case {Application.get_env(:folio, __MODULE__), path} do
      {:down, _path} -> send_resp(conn, 503, "down")
      {_, ["index.json"]} -> conn |> put_resp_content_type("application/json") |> give(path)
      {:cut, _path} -> send_resp(conn, 200, "too short")
      _ -> give(conn, path)
    end
  end

  defp give(conn, path) do
    file = Path.join([@root | path])
    if File.regular?(file), do: send_file(conn, 200, file), else: send_resp(conn, 404, "")
  end
end
