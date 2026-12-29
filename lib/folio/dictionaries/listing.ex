defmodule Folio.Dictionaries.Listing do
  @moduledoc """
  Which dictionaries there are. The list comes from `Folio.Dictionaries.Source` once
  a day, when somebody asks for it, and stays on disk for when that site is away.

  What it says ends up in paths and addresses, so an entry that looks wrong is left out.
  """

  use GenServer

  alias Folio.Dictionaries.Files
  alias Folio.Dictionaries.Source
  alias Folio.Storage

  require Logger

  @day to_timeout(day: 1)
  # After the site gave no answer
  @soon to_timeout(minute: 5)
  # Bytes. The largest one, English, has 190 MB.
  @largest 500_000_000

  def start_link(options) do
    GenServer.start_link(__MODULE__, nil, name: Keyword.get(options, :name, __MODULE__))
  end

  @doc "All entries that can be used."
  def all(server \\ __MODULE__), do: GenServer.call(server, :all, 30_000)

  @doc "The one with this id, or nil."
  def get(id, server \\ __MODULE__), do: Enum.find(all(server), &(&1["id"] == id))

  @impl true
  def init(nil), do: {:ok, %{dicts: nil, until: now()}}

  @impl true
  def handle_call(:all, _from, state) do
    state = if state.until <= now(), do: ask(state), else: state
    {:reply, state.dicts || [], state}
  end

  defp ask(state) do
    case Source.list() do
      {:ok, dicts} ->
        dicts = Enum.filter(dicts, &fine?/1)
        write(dicts)
        %{state | dicts: dicts, until: now() + @day}

      {:error, reason} ->
        Logger.warning("The list of dictionaries could not be fetched: #{reason}")
        %{state | dicts: state.dicts || read(), until: now() + @soon}
    end
  end

  @doc "Can this entry be trusted with a path and an address?"
  def fine?(%{"id" => id, "v" => edition, "words" => words, "vols" => [_ | _] = volumes} = entry)
      when is_binary(id) and is_integer(edition) and edition > 0 do
    id =~ ~r/\A[a-z][a-z0-9-]{0,40}\z/ and Source.ours?(entry["at"]) and
      Enum.all?([words | volumes], &(is_integer(&1) and &1 > 0)) and
      Files.size(entry) <= @largest
  end

  def fine?(_entry), do: false

  # A fixed place in the storage folder
  # sobelow_skip ["Traversal.FileModule"]
  defp write(dicts) do
    File.mkdir_p!(Path.dirname(path()))
    File.write!(path(), Jason.encode!(dicts))
  end

  # A fixed place in the storage folder
  # sobelow_skip ["Traversal.FileModule"]
  defp read do
    with {:ok, text} <- File.read(path()), {:ok, dicts} <- Jason.decode(text) do
      dicts
    else
      _ -> nil
    end
  end

  defp path, do: Path.join([Storage.Service.root(), "dictionaries", "index.json"])
  defp now, do: System.monotonic_time(:millisecond)
end
