defmodule FolioWeb.NotesLogTest do
  # Changes the level of the log, which is global.
  use FolioWeb.ConnCase, async: false

  import ExUnit.CaptureLog
  import Folio.Fixtures

  alias Folio.Annotations.Strokes

  @secret "NEVERMORE"

  setup %{conn: conn} do
    user = user()
    level = Logger.level()
    on_exit(fn -> Logger.configure(level: level) end)
    %{conn: sign_in(conn, user), user: user, book: book(user())}
  end

  defp run(conn, path, action, book, input, more \\ %{}) do
    body = %{"action" => action, "input" => Map.put(input, "bookId", book.id)}

    conn
    |> put_req_header("content-type", "application/json")
    |> post(path, body |> Map.merge(more) |> Jason.encode!())
  end

  # The log of `fun`, with everything in it
  defp log(fun) do
    level = Logger.level()

    capture_log(fn ->
      Logger.configure(level: :debug)
      fun.()
      Logger.configure(level: level)
    end)
  end

  test "what people draw is not in the log, packed or not", %{conn: conn, book: book} do
    good = [stroke(%{"t" => @secret})]
    bad = [stroke(%{"t" => @secret, "extra" => @secret})]

    log =
      log(fn ->
        for path <- ["/rpc/notes", "/rpc/run"], strokes <- [good, bad], page <- [1, 99] do
          put = %{"page" => page, "strokes" => strokes, "baseVersion" => "none"}
          run(conn, path, "put_mark", book, put, %{"fields" => ["version"]})

          marks = [%{"page" => page + 1, "strokes" => strokes}]
          run(conn, path, "import_notes", book, %{"marks" => marks})
        end

        assert %{"data" => [%{"strokes" => ^good}, %{"strokes" => ^good}]} =
                 conn
                 |> run("/rpc/run", "list_marks", book, %{}, %{"fields" => ["strokes"]})
                 |> json_response(200)
      end)

    # There is a log, with other queries in it.
    assert log =~ "/rpc/notes"
    assert log =~ ~s(FROM "books")

    {:ok, strokes} = Ash.Type.cast_input(Strokes, good)
    {:ok, packed} = Ash.Type.dump_to_native(Strokes, strokes)
    refute log =~ @secret
    # As a query in the log would show it
    refute log =~ packed |> inspect(limit: :infinity) |> String.slice(2, 40)
    refute log =~ ~s(INTO "marks")
  end

  test "the name of a bookmark is not in the log", %{conn: conn, book: book} do
    fields = %{"fields" => ["page", "name"]}

    log =
      log(fn ->
        for page <- [1, 99], name <- [@secret, @secret <> "\0"] do
          put = %{"page" => page, "name" => name}
          run(conn, "/rpc/run", "put_bookmark", book, put, fields)
          run(conn, "/rpc/run", "import_notes", book, %{"bookmarks" => [put]})
          run(conn, "/rpc/notes", "import_notes", book, %{"bookmarks" => [put]})
        end

        filter = Map.put(fields, "filter", %{"name" => %{"eq" => @secret}})

        assert %{"data" => [%{"name" => @secret}]} =
                 conn
                 |> run("/rpc/run", "list_bookmarks", book, %{}, filter)
                 |> json_response(200)

        run(conn, "/rpc/run", "delete_bookmark", book, %{"page" => 1})
      end)

    assert log =~ "put_bookmark"
    assert log =~ ~s(FROM "books")
    refute log =~ @secret
  end
end
