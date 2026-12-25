defmodule FolioWeb.BookRpcTest do
  use FolioWeb.ConnCase, async: true

  import Folio.Fixtures

  defp run(conn, params), do: conn |> post(~p"/rpc/run", params) |> json_response(200)

  @fields ~w(id title author pages aspect pageW pageH size fileName fingerprint coverV cut from rtl
             insertedAt uploaderId canEdit) ++
            [
              %{"look" => ~w(cloth ink accent spineStyle type motif coverMode material)},
              %{"outline" => ~w(title page depth)},
              %{
                "text" =>
                  ~w(kind title subtitle author year lang suits best notes style front) ++
                    [%{"choice" => ~w(size)}, %{"sheet" => ~w(type)}]
              }
            ]

  test "everyone lists every book, with all it has", %{conn: conn} do
    user = user()
    title = "<img src=x onerror=alert(1)>"
    text = %{style: "novel", choice: %{size: 3}}
    %{id: id, size: size, fingerprint: fingerprint} = book(user, title: title, text: text)
    list = %{"action" => "list_books", "fields" => @fields}

    assert %{"success" => true, "data" => [book]} = run(conn, list)

    assert %{
             "id" => ^id,
             "title" => ^title,
             "pageW" => 420.0,
             "size" => ^size,
             "fingerprint" => ^fingerprint,
             "canEdit" => false,
             "look" => %{"cloth" => "#7c1d25", "coverMode" => "cloth", "motif" => "rings"},
             "outline" => [%{"title" => "One", "page" => 1, "depth" => 0}, _],
             "text" => %{"style" => "novel", "choice" => %{"size" => 3}, "sheet" => nil}
           } = book

    assert book["uploaderId"] == user.id

    assert %{"data" => [%{"canEdit" => true}]} = conn |> sign_in(user) |> run(list)
    assert %{"data" => [%{"canEdit" => false}]} = conn |> sign_in(user()) |> run(list)

    get = %{"action" => "get_book", "getBy" => %{"id" => id}, "fields" => ["title"]}
    assert run(conn, get) == %{"success" => true, "data" => %{"title" => title}}
  end

  test "only the uploader renames and deletes", %{conn: conn} do
    user = user()
    %{id: id} = book(user)

    rename = %{
      "action" => "update_book",
      "identity" => id,
      "input" => %{"title" => "New"},
      "fields" => ["title"]
    }

    delete = %{"action" => "delete_book", "identity" => id}

    for conn <- [conn, sign_in(conn, user())], params <- [rename, delete] do
      assert %{"success" => false, "errors" => [%{"type" => type}]} = run(conn, params)
      assert type in ["forbidden", "not_found"]
    end

    conn = sign_in(conn, user)
    assert %{"success" => true, "data" => %{"title" => "New"}} = run(conn, rename)

    # A null byte is an error that says so, not a crash.
    assert %{"success" => false, "errors" => [%{"fields" => ["title"]}]} =
             run(conn, put_in(rename, ["input", "title"], "a\0b"))

    assert %{"success" => false} = run(conn, put_in(rename, ["input", "size"], 1))

    assert %{"success" => true} = run(conn, delete)
    assert %{"success" => false} = run(conn, rename)
    assert %{"data" => []} = run(conn, %{"action" => "list_books", "fields" => ["id"]})
  end

  # Anyone may call this, signed in or not, and Ash takes seconds for some of these.
  test "a request that is too large is refused before Ash sees it", %{conn: conn} do
    keys = Map.new(1..51, &{"k#{&1}", 1})
    list = %{"action" => "list_books", "fields" => ["id"]}
    update = %{"action" => "update_book", "identity" => "x", "fields" => ["id"]}

    for params <- [
          Map.merge(list, keys),
          Map.put(list, "filter", keys),
          Map.put(list, "filter", %{"or" => List.duplicate(%{"title" => %{"eq" => "a"}}, 401)}),
          Map.put(list, "sort", Enum.map_join(1..2_000, ",", fn _ -> "title" end)),
          Map.put(update, "input", keys),
          Map.put(update, "input", %{"title" => String.duplicate("x", 10_001)}),
          Map.put(update, "input", %{"title" => 10 ** 400})
        ] do
      conn =
        conn
        |> put_req_header("content-type", "application/json")
        |> post(~p"/rpc/run", Jason.encode!(params))

      assert %{"success" => false, "errors" => [%{"type" => "too_large"}]} =
               json_response(conn, 413)
    end
  end

  test "nothing else can be asked for", %{conn: conn} do
    user = user()
    book(user)
    conn = sign_in(conn, user)

    for field <- [
          "archivedAt",
          %{"uploader" => ["email"]},
          %{"paperTrailVersions" => ["id"]},
          %{"attachments" => ["id"]}
        ] do
      assert %{"success" => false} =
               run(conn, %{"action" => "list_books", "fields" => [field]})
    end

    for action <- ["upload", "create_book", "attach_pdf"] do
      assert %{"success" => false} = run(conn, %{"action" => action, "fields" => ["id"]})
    end
  end
end
