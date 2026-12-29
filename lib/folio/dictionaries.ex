defmodule Folio.Dictionaries do
  @moduledoc """
  Dictionaries to look words up in, shared by everyone.

  `Folio.Dictionaries.Listing` says which there are. Someone who is signed in adds
  one, and then the server downloads its files (`Folio.Dictionaries.Fetch`).
  """

  use Ash.Domain,
    otp_app: :folio,
    extensions: [AshAdmin.Domain, AshTypescript.Rpc]

  alias Folio.Dictionaries.Dictionary
  alias Folio.Dictionaries.Files
  alias Folio.Dictionaries.Listing

  admin do
    show? true
  end

  typescript_rpc do
    resource Dictionary do
      rpc_action :list_dictionaries, :list
      rpc_action :add_dictionary, :add
    end
  end

  resources do
    resource Dictionary do
      define :list_dictionaries, action: :list
      define :get_dictionary, action: :read, get_by: [:id]
      define :add_dictionary, action: :add, args: [:id]
      define :note_progress, action: :progress, args: [:fetched]
      define :finish_dictionary, action: :finish
      define :fail_dictionary, action: :fail
    end
  end

  @doc """
  Every dictionary there is, in the words of the list. One that the server has is
  described as it was when it was added, so that it fits its files.
  """
  def all do
    kept = Map.new(list_dictionaries!(), &{&1.id, &1.entry})
    listed = Map.new(Listing.all(), &{&1["id"], &1})
    listed |> Map.merge(kept) |> Map.values() |> Enum.sort_by(& &1["id"])
  end

  @doc """
  Where a file of a dictionary is: `"words"`, or the number of a volume. Everyone
  may read them, also while the others are still on their way.
  """
  def file(id, edition, part) do
    with {:ok, dictionary} <- get_dictionary(id),
         true <- to_string(dictionary.edition) == edition,
         {^part, size} <- List.keyfind(Files.parts(dictionary.entry), part, 0),
         path = Files.path(dictionary, part),
         true <- Files.whole?(path, size) do
      {:ok, path}
    else
      _ -> {:error, :not_found}
    end
  end
end
