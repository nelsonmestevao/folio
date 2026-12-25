defmodule FolioWeb.NotesControllerTest do
  use FolioWeb.ConnCase, async: true

  import Folio.Fixtures

  alias Folio.Annotations.Strokes

  setup %{conn: conn} do
    user = user()
    %{conn: conn, signed_in: sign_in(conn, user), user: user, book: book(user(), pages: 500)}
  end

  defp notes(conn, body) do
    body = if is_binary(body), do: body, else: Jason.encode!(body)
    conn |> put_req_header("content-type", "application/json") |> post(~p"/rpc/notes", body)
  end

  defp put_mark(book, page, strokes, base \\ "none") do
    %{
      "action" => "put_mark",
      "input" => %{
        "bookId" => book.id,
        "page" => page,
        "strokes" => strokes,
        "baseVersion" => base
      },
      "fields" => ["version"]
    }
  end

  defp import_notes(book, marks, bookmarks \\ []) do
    %{
      "action" => "import_notes",
      "input" => %{"bookId" => book.id, "marks" => marks, "bookmarks" => bookmarks}
    }
  end

  defp run(conn, action, book, more) do
    params = Map.merge(%{"action" => action, "input" => %{"bookId" => book.id}}, more)
    conn |> post(~p"/rpc/run", params) |> json_response(200)
  end

  defp marks(conn, book, more \\ %{}) do
    fields = %{"fields" => ["page", "strokes"]}

    assert %{"success" => true, "data" => marks} =
             run(conn, "list_marks", book, Map.merge(fields, more))

    for %{"page" => page, "strokes" => strokes} <- marks, do: {page, strokes}
  end

  # Close to the 5 MB that a page may have
  defp full_page do
    {:ok, %{json: one}} = Ash.Type.cast_input(Strokes, [stroke()])
    List.duplicate(stroke(), div(Strokes.max_bytes() - 1, byte_size(one) - 1))
  end

  test "saves a page, and gives the same strokes back", %{signed_in: conn, book: book} do
    strokes = [stroke(), stroke(%{"tool" => "yellow", "t" => "“Nevermore”"})]

    assert %{"success" => true, "data" => %{"version" => version}} =
             conn |> notes(put_mark(book, 3, strokes)) |> json_response(200)

    assert %{"success" => true} =
             conn |> notes(put_mark(book, 1, [stroke()])) |> json_response(200)

    assert marks(conn, book) == [{1, [stroke()]}, {3, strokes}]
    assert marks(conn, book, %{"filter" => %{"page" => %{"in" => [3]}}}) == [{3, strokes}]

    assert %{"data" => [_, %{"version" => ^version}]} =
             run(conn, "list_marks", book, %{"fields" => ["version"]})

    assert conn |> notes(put_mark(book, 3, [], version)) |> json_response(200) ==
             %{"success" => true, "data" => %{"version" => "none"}}

    assert marks(conn, book) == [{1, [stroke()]}]
  end

  test "strokes based on an old version are a conflict", %{signed_in: conn, book: book} do
    assert %{"success" => true} =
             conn |> notes(put_mark(book, 1, [stroke()])) |> json_response(200)

    for strokes <- [[stroke(%{"tool" => "pink"})], []] do
      assert %{"success" => false, "errors" => [error]} =
               conn |> notes(put_mark(book, 1, strokes)) |> json_response(200)

      assert %{"type" => "conflict", "fields" => ["baseVersion"], "message" => _} = error
    end

    assert marks(conn, book) == [{1, [stroke()]}]

    # Without a version it is a mistake of the client's, and no conflict.
    {_, put} = pop_in(put_mark(book, 2, [stroke()])["input"]["baseVersion"])

    assert %{"success" => false, "errors" => [%{"type" => "required"}]} =
             conn |> notes(put) |> json_response(200)
  end

  test "a full page goes in and out, and one that is larger doesn't", ctx do
    %{signed_in: conn, book: book} = ctx
    full = full_page()

    assert %{"success" => true} = conn |> notes(put_mark(book, 1, full)) |> json_response(200)
    assert marks(conn, book) == [{1, full}]

    marks = [%{"page" => 1, "strokes" => full}, %{"page" => 2, "strokes" => full}]
    [_, second] = marks

    assert %{"success" => true} =
             conn |> notes(import_notes(book, [second])) |> json_response(200)

    assert %{"success" => false, "errors" => [%{"fields" => ["strokes"], "message" => message}]} =
             conn |> notes(put_mark(book, 3, [stroke() | full])) |> json_response(200)

    assert message =~ "5 MB"

    # Two of them are over what one request may have.
    assert conn |> notes(import_notes(book, marks)) |> json_response(413)
    assert length(marks(conn, book)) == 2
  end

  test "imports a page of many strokes, and bookmarks", %{signed_in: conn, book: book} do
    long = stroke(%{"pts" => List.duplicate(0.5, 10_000)})
    marks = for page <- 1..400, do: %{"page" => page, "strokes" => [stroke()]}
    marks = List.replace_at(marks, 0, %{"page" => 1, "strokes" => [long]})
    bookmarks = for page <- 1..400, do: %{"page" => page, "name" => "Page #{page}"}

    assert %{"success" => true} =
             conn |> notes(import_notes(book, marks, bookmarks)) |> json_response(200)

    assert [{1, [^long]} | rest] = marks(conn, book)
    assert length(rest) == 399

    assert %{"data" => [%{"page" => 1, "name" => "Page 1"} | _]} =
             run(conn, "list_bookmarks", book, %{"fields" => ["page", "name"]})
  end

  test "signed out is refused, whatever is sent", %{conn: conn, signed_in: signed_in, book: book} do
    for body <- [put_mark(book, 1, [stroke()]), put_mark(book, 1, full_page()), "nonsense"] do
      assert %{"success" => false, "errors" => [%{"type" => "unauthorized"}]} =
               conn |> notes(body) |> json_response(401)
    end

    # A wrong CSRF token counts as signed out.
    assert signed_in
           |> put_private(:plug_skip_csrf_protection, false)
           |> notes(put_mark(book, 1, [stroke()]))
           |> json_response(401)

    assert marks(signed_in, book) == []
  end

  test "a body that is announced as too large is not read", %{conn: conn, signed_in: signed_in} do
    for {conn, status} <- [{conn, 401}, {signed_in, 413}] do
      conn = conn |> put_req_header("content-length", "100000000") |> notes("{}")
      assert json_response(conn, status)
      assert get_resp_header(conn, "connection") == ["close"]
    end
  end

  test "JSON that takes much memory once it is decoded is refused", %{signed_in: conn} do
    assert conn |> notes(String.duplicate("[", 5_000_000)) |> json_response(413)
  end

  test "only strokes may be large", %{signed_in: conn, book: book} do
    keys = Map.new(1..51, &{"k#{&1}", 1})
    put = put_mark(book, 1, [stroke()])
    page = %{"page" => 1, "strokes" => [stroke()]}

    for body <- [
          Map.merge(put, keys),
          update_in(put["input"], &Map.merge(&1, keys)),
          put_in(put["input"]["name"], String.duplicate("x", 10_001)),
          Map.put(put, "filter", List.duplicate(1, 401)),
          import_notes(book, List.duplicate(page, 401)),
          import_notes(book, [Map.merge(page, keys)]),
          import_notes(book, [], List.duplicate(%{"page" => 1}, 401)),
          import_notes(book, Map.new(1..51, &{"#{&1}", page}))
        ] do
      assert %{"success" => false, "errors" => [%{"type" => "too_large"}]} =
               conn |> notes(body) |> json_response(413)
    end
  end

  test "strokes that aren't are one error", %{signed_in: conn, book: book} do
    many = List.duplicate(%{"k" => 1}, 100_000)

    for strokes <- [many, [Map.new(1..100_000, &{"k#{&1}", 1})], "x", %{}, nil] do
      assert %{"success" => false, "errors" => [_]} =
               conn |> notes(put_mark(book, 1, strokes)) |> json_response(200)

      assert %{"success" => false, "errors" => [_]} =
               conn
               |> notes(import_notes(book, [%{"page" => 1, "strokes" => strokes}]))
               |> json_response(200)
    end
  end

  test "takes these two actions only", %{signed_in: conn, book: book} do
    for body <- [
          %{"action" => "list_books", "fields" => ["id"]},
          %{"action" => ["put_mark"]},
          %{},
          [],
          "",
          "{",
          "[" <> String.duplicate("9", 2_000_000) <> "]",
          "\xFF"
        ] do
      assert %{"success" => false} = conn |> notes(body) |> json_response(400)
    end

    # The same strict limits as before hold on the other route.
    body = Jason.encode!(put_mark(book, 1, [stroke(%{"pts" => List.duplicate(0.5, 402)})]))

    assert conn
           |> put_req_header("content-type", "application/json")
           |> post(~p"/rpc/run", body)
           |> json_response(413)
  end

  test "signed out reads no notes, and has none", %{conn: conn, book: book} do
    for action <- ["list_marks", "list_bookmarks"] do
      assert %{"success" => false, "errors" => [%{"type" => "forbidden"}]} =
               run(conn, action, book, %{"fields" => ["page"]})
    end

    assert %{"success" => false, "errors" => [%{"type" => "forbidden"}]} =
             conn
             |> post(~p"/rpc/run", %{"action" => "list_all_bookmarks", "fields" => ["page"]})
             |> json_response(200)

    counts = %{
      "action" => "list_books",
      "fields" => ["markedPages", "bookmarkCount"]
    }

    assert conn |> post(~p"/rpc/run", counts) |> json_response(200) == %{
             "success" => true,
             "data" => [%{"markedPages" => 0, "bookmarkCount" => 0}]
           }
  end

  test "bookmarks, and nothing about their owner", %{signed_in: conn, user: user, book: book} do
    put = %{
      "input" => %{"bookId" => book.id, "page" => 4, "name" => "<b>"},
      "fields" => ["page", "name"]
    }

    list = %{"fields" => ["page", "name"]}
    delete = %{"input" => %{"bookId" => book.id, "page" => 4}}
    bookmark = %{"page" => 4, "name" => "<b>"}

    assert %{"data" => ^bookmark} = run(conn, "put_bookmark", book, put)
    assert %{"data" => [^bookmark]} = run(conn, "list_bookmarks", book, list)

    assert %{"data" => [%{"bookmarkCount" => 1, "markedPages" => 0}]} =
             run(
               conn,
               "list_books",
               book,
               %{"fields" => ["bookmarkCount", "markedPages"]} |> Map.put("input", %{})
             )

    all = %{"action" => "list_all_bookmarks", "fields" => ["bookId", "page", "name"]}

    assert conn |> post(~p"/rpc/run", all) |> json_response(200) |> Map.fetch!("data") ==
             [Map.put(bookmark, "bookId", book.id)]

    assert %{"success" => false} =
             conn
             |> post(~p"/rpc/run", %{all | "fields" => ["userId"]})
             |> json_response(200)

    for field <- ["userId", "size", %{"user" => ["email"]}] do
      assert %{"success" => false} = run(conn, "list_marks", book, %{"fields" => [field]})
    end

    assert %{"success" => false} =
             run(conn, "put_bookmark", book, put_in(put, ["input", "userId"], user.id))

    assert %{"success" => true} = run(conn, "delete_bookmark", book, delete)
    assert %{"data" => []} = run(conn, "list_bookmarks", book, list)
  end
end
