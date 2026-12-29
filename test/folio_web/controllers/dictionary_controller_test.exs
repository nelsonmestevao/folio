defmodule FolioWeb.DictionaryControllerTest do
  # Not async: the files on disk are shared
  use FolioWeb.ConnCase, async: false
  use Oban.Testing, repo: Folio.Repo

  import Folio.Fixtures

  alias Folio.Dictionaries.Fetch

  @id "w-aig"
  @fields ~w(id edition state fetched size)

  setup do
    on_exit(fn ->
      File.rm_rf!(Path.join([Folio.Storage.Service.root(), "dictionaries", @id]))
    end)
  end

  defp add(conn) do
    call = %{"action" => "add_dictionary", "input" => %{"id" => @id}, "fields" => @fields}
    conn |> post(~p"/rpc/run", call) |> json_response(200)
  end

  test "everyone reads the list and what the server has", %{conn: conn} do
    assert %{"dicts" => [%{"id" => @id, "code" => "aig"}]} =
             conn |> get(~p"/dictionaries") |> json_response(200)

    assert %{"success" => true, "data" => %{"state" => "fetching"}} =
             conn |> sign_in(user()) |> add()

    :ok = perform_job(Fetch, %{id: @id})

    list = %{"action" => "list_dictionaries", "fields" => @fields}

    assert %{"data" => [%{"id" => @id, "state" => "ready", "edition" => 1}]} =
             conn |> post(~p"/rpc/run", list) |> json_response(200)

    words = get(conn, ~p"/dictionaries/#{@id}/1/words")
    assert byte_size(response(words, 200)) == 4022
    assert ["public, max-age=31536000, immutable"] = get_resp_header(words, "cache-control")
    assert [policy] = get_resp_header(words, "content-security-policy")
    assert policy =~ "default-src 'none'"
    assert conn |> get(~p"/dictionaries/#{@id}/1/1") |> response(200) =~ "%PDF"
  end

  test "somebody who is signed out can't add one", %{conn: conn} do
    assert %{"success" => false} = add(conn)
  end

  test "anything else is not found", %{conn: conn} do
    conn |> sign_in(user()) |> add()
    :ok = perform_job(Fetch, %{id: @id})

    for path <-
          ["w-aig/2/words", "w-aig/1/2", "w-aig/1/words.bin", "w-none/1/words"] ++
            ["..%2Fw-aig/1/words", "w-aig/..%2F1/words", "w-aig/1/..%2Fwords"] do
      assert conn |> get("/dictionaries/#{path}") |> response(404)
    end
  end
end
