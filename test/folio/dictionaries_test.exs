defmodule Folio.DictionariesTest do
  # Not async: the site that stands in for the real one is shared
  use Folio.DataCase, async: false
  use Oban.Testing, repo: Folio.Repo

  import ExUnit.CaptureLog
  import Folio.Fixtures

  alias Folio.Dictionaries
  alias Folio.Dictionaries.Fetch
  alias Folio.Dictionaries.Files
  alias Folio.Dictionaries.Listing
  alias Folio.DictionarySite

  @id "w-aig"
  @size 4022 + 99_899

  setup do
    on_exit(fn ->
      DictionarySite.mend()
      File.rm_rf!(Path.join([Folio.Storage.Service.root(), "dictionaries", @id]))
    end)
  end

  defp add(id \\ @id), do: Dictionaries.add_dictionary(id, actor: user())
  defp fetch(options \\ []), do: perform_job(Fetch, %{id: @id}, options)

  test "somebody adds a dictionary, and the server fetches its files" do
    assert {:ok, %{state: :fetching, size: @size, edition: 1}} = add()
    assert_enqueued(worker: Fetch, args: %{id: @id})
    assert Dictionaries.file(@id, "1", "words") == {:error, :not_found}

    assert :ok = fetch()

    assert %{state: :ready, fetched: @size} = Dictionaries.get_dictionary!(@id)
    assert {:ok, words} = Dictionaries.file(@id, "1", "words")
    assert File.stat!(words).size == 4022
    assert {:ok, volume} = Dictionaries.file(@id, "1", "1")
    assert File.read!(volume) =~ ~r/\A%PDF/
  end

  test "nobody adds one without signing in" do
    assert {:error, %Ash.Error.Forbidden{}} = Dictionaries.add_dictionary(@id)
    refute_enqueued(worker: Fetch)
  end

  test "only what is in the list can be added" do
    for id <- ["w-none", "../w-aig", "https://example.com/"] do
      assert {:error, %Ash.Error.Invalid{}} = add(id)
    end

    refute_enqueued(worker: Fetch)
  end

  test "adding it again changes nothing, and starts nothing" do
    {:ok, _} = add()
    assert {:ok, %{state: :fetching}} = add()
    assert [_one] = all_enqueued(worker: Fetch)

    :ok = fetch()
    assert {:ok, %{state: :ready, fetched: @size}} = add()
    assert [%{id: @id}] = Dictionaries.list_dictionaries!()
  end

  test "a file of another size is refused, and nothing of it stays" do
    {:ok, dictionary} = add()
    DictionarySite.break(:cut)

    assert {:error, reason} = fetch(attempt: 1)
    assert reason =~ "size"
    assert %{state: :fetching} = Dictionaries.get_dictionary!(@id)
    assert Path.wildcard(Path.dirname(Files.path(dictionary, "words")) <> "/*") == []
  end

  test "after the last try it has failed, and can be added again" do
    {:ok, _} = add()
    DictionarySite.break(:down)
    assert {:error, _} = fetch(attempt: 4)
    assert %{state: :failed} = Dictionaries.get_dictionary!(@id)

    DictionarySite.mend()
    assert {:ok, %{state: :fetching}} = add()
    assert :ok = fetch()
    assert %{state: :ready} = Dictionaries.get_dictionary!(@id)
  end

  test "the list outlives the site it came from" do
    {:ok, first} = start_supervised({Listing, name: :first}, id: :first)
    assert [%{"id" => @id}] = Listing.all(first)

    DictionarySite.break(:down)
    {:ok, second} = start_supervised({Listing, name: :second}, id: :second)

    assert capture_log(fn -> assert [%{"id" => @id}] = Listing.all(second) end) =~ "503"
  end

  test "an entry that would lead somewhere else is left out" do
    entry = %{"id" => "w-x", "v" => 1, "words" => 10, "vols" => [10]}
    assert Listing.fine?(entry)

    assert Listing.fine?(
             Map.put(entry, "at", "https://proclus381.github.io/folio-dictionaries-2/")
           )

    for wrong <- [
          %{"id" => "../x"},
          %{"id" => "w-x\n"},
          %{"at" => "https://example.com/"},
          %{"at" => "https://proclus381.github.io.example.com/x/"},
          %{"at" => "https://proclus381.github.io/../x/"},
          %{"v" => "1"},
          %{"words" => -1},
          %{"vols" => []},
          %{"vols" => [600_000_000]}
        ] do
      refute Listing.fine?(Map.merge(entry, wrong)), inspect(wrong)
    end
  end
end
