defmodule Folio.Dictionaries.Files do
  @moduledoc """
  The files of a dictionary on disk: its words, and its volumes, which are PDFs.

  They are in the storage folder, under `dictionaries/<id>/<edition>/`. The id and
  the edition come from `Folio.Dictionaries.Listing`, which checks them.
  """

  alias Folio.Storage

  @doc "The parts of a dictionary with their sizes in bytes, the words first."
  def parts(%{"words" => words, "vols" => volumes}) do
    [{"words", words} | Enum.with_index(volumes, &{to_string(&2 + 1), &1})]
  end

  @doc "How many bytes all of it has."
  def size(entry), do: entry |> parts() |> Enum.sum_by(&elem(&1, 1))

  @doc "What a part is called where it comes from, and on our disk."
  def name("words"), do: "words.bin"
  def name(volume), do: volume <> ".pdf"

  def content_type("words"), do: "application/gzip"
  def content_type(_volume), do: "application/pdf"

  def path(%{id: id, edition: edition}, part) do
    Path.join([Storage.Service.root(), "dictionaries", id, to_string(edition), name(part)])
  end

  @doc "Is the file there, with all its bytes?"
  def whole?(path, size), do: match?({:ok, %{type: :regular, size: ^size}}, File.stat(path))
end
