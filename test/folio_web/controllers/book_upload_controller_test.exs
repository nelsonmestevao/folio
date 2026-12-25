defmodule FolioWeb.BookUploadControllerTest do
  use FolioWeb.ConnCase, async: true

  import Folio.Fixtures

  alias Folio.Library
  alias Folio.Library.Book

  @pdf "%PDF-1.7 a book"
  @jpeg <<0xFF, 0xD8, 0xFF, 0xE0>> <> "a picture"
  @boundary "----folio"

  setup %{conn: conn} do
    user = user()
    %{conn: conn, signed_in: sign_in(conn, user), user: user}
  end

  # As the browser names them
  defp meta(attrs \\ %{}) do
    Map.merge(
      %{
        "title" => "The Lamps",
        "author" => "",
        "pages" => 12,
        "aspect" => 0.7,
        "pageW" => 420,
        "pageH" => 600,
        "fileName" => "lamps.pdf",
        "outline" => [%{"title" => "One", "page" => 1, "depth" => 0}],
        "look" => %{
          "cloth" => "#7c1d25",
          "ink" => "#efebe2",
          "accent" => "#d9ab5f",
          "spineStyle" => "serif",
          "type" => 2,
          "motif" => "rings",
          "coverMode" => "cloth",
          "material" => "cloth"
        },
        "coverV" => 2
      },
      attrs
    )
  end

  defp form(parts) do
    IO.iodata_to_binary([
      for {name, body} <- parts do
        body = if is_map(body), do: Jason.encode!(body), else: body

        [
          "--#{@boundary}\r\n",
          ~s(content-disposition: form-data; name="#{name}"; filename="x.exe"\r\n),
          "content-type: text/html\r\n\r\n",
          body,
          "\r\n"
        ]
      end,
      "--#{@boundary}--\r\n"
    ])
  end

  defp send_form(conn, parts) when is_list(parts), do: send_form(conn, form(parts))

  defp send_form(conn, body) do
    conn
    |> put_req_header("content-type", "multipart/form-data; boundary=#{@boundary}")
    |> put_req_header("accept", "*/*")
    |> post("/books", body)
  end

  defp count, do: Ash.count!(Book, authorize?: false)

  defp temporary_files do
    {:ok, path} = Plug.Upload.random_file("probe")
    files = path |> Path.dirname() |> Path.join("book-*") |> Path.wildcard()
    Plug.Upload.delete(path)
    files
  end

  test "a book with all its files", %{signed_in: conn, user: user} do
    text = %{"style" => "novel", "choice" => %{"size" => 3}, "sheet" => nil}

    conn =
      send_form(conn, [
        {"meta", meta(%{"text" => text, "size" => 5})},
        {"pdf", @pdf},
        {"cover", @jpeg},
        {"source", "Once."},
        {"map", ~s({"lines":[]})}
      ])

    assert %{"id" => id} = json_response(conn, 201)
    book = Library.get_book!(id)

    assert book.uploader_id == user.id
    assert book.size == byte_size(@pdf)
    assert %{page_w: 420.0, cover_v: 2, look: %{cover_mode: :cloth}} = book
    assert book.text.choice.size == 3

    for {name, bytes} <- [pdf: @pdf, cover: @jpeg, source: "Once.", map: ~s({"lines":[]})] do
      assert {:ok, %{path: path}} = Library.book_file(id, name)
      assert File.read!(path) == bytes
    end
  end

  test "meta can be a plain field", %{signed_in: conn} do
    body =
      "--#{@boundary}\r\ncontent-disposition: form-data; name=\"meta\"\r\n\r\n" <>
        Jason.encode!(meta()) <> "\r\n" <> form([{"pdf", @pdf}])

    assert conn |> send_form(body) |> json_response(201)
  end

  describe "who may upload" do
    test "not someone who is signed out", %{conn: conn} do
      conn = send_form(conn, [{"meta", meta()}, {"pdf", @pdf}])

      assert %{"errors" => [_]} = json_response(conn, 401)
      assert count() == 0
    end

    test "not without the CSRF token, which counts as signed out", %{signed_in: conn} do
      conn =
        conn
        |> put_private(:plug_skip_csrf_protection, false)
        |> send_form([{"meta", meta()}, {"pdf", @pdf}])

      assert json_response(conn, 401)
      assert count() == 0
      # The session itself lives on.
      assert conn.resp_cookies == %{}
    end

    test "a token in the form is not enough, one in the header is", %{signed_in: conn} do
      conn = conn |> put_private(:plug_skip_csrf_protection, false) |> get("/")
      [token] = conn |> html_response(200) |> csrf_token()
      parts = [{"_csrf_token", token}, {"meta", meta()}, {"pdf", @pdf}]

      assert conn |> recycle_strict() |> send_form(parts) |> json_response(401)

      assert conn
             |> recycle_strict()
             |> put_req_header("x-csrf-token", token)
             |> send_form(tl(parts))
             |> json_response(201)
    end

    defp csrf_token(html),
      do:
        html
        |> LazyHTML.from_document()
        |> LazyHTML.query("meta[name=csrf-token]")
        |> LazyHTML.attribute("content")

    defp recycle_strict(conn),
      do: conn |> recycle() |> put_private(:plug_skip_csrf_protection, false)
  end

  test "a text again is a 409, however it is typeset", %{signed_in: conn} do
    parts = &[{"meta", meta()}, {"pdf", "%PDF-1.7 " <> &1}, {"source", "Twice."}]
    %{"id" => id} = conn |> send_form(parts.("small")) |> json_response(201)

    assert conn |> send_form(parts.("large")) |> json_response(409) == %{"id" => id}
  end

  test "the same file again is a 409 with the book that is here", %{signed_in: conn, conn: other} do
    parts = [{"meta", meta()}, {"pdf", @pdf}]
    %{"id" => id} = conn |> send_form(parts) |> json_response(201)

    assert conn |> send_form(parts) |> json_response(409) == %{"id" => id}
    assert other |> sign_in(user()) |> send_form(parts) |> json_response(409) == %{"id" => id}
    assert count() == 1
  end

  describe "too large" do
    test "a part over its own limit", %{signed_in: conn} do
      large = @jpeg <> String.duplicate("x", 5 * 1024 * 1024)

      # Whatever comes after it is read too, so the browser gets the answer.
      parts = [{"cover", large}, {"meta", meta()}, {"pdf", @pdf}]
      conn = send_form(conn, parts)

      assert %{"errors" => [%{"field" => "cover", "message" => "is larger than 5 MB"}]} =
               json_response(conn, 413)

      assert get_resp_header(conn, "connection") == []
      assert count() == 0
    end

    test "meta over 1 MB", %{signed_in: conn} do
      meta = Jason.encode!(meta(%{"title" => String.duplicate("x", 1024 * 1024)}))

      assert %{"errors" => [%{"field" => "meta"}]} =
               conn |> send_form([{"meta", meta}, {"pdf", @pdf}]) |> json_response(413)
    end

    test "a body that says it is over all limits, before it is read", %{signed_in: conn} do
      conn =
        conn
        |> put_req_header("content-length", "300000000")
        |> send_form([{"meta", meta()}, {"pdf", @pdf}])

      assert json_response(conn, 413)
      assert get_resp_header(conn, "connection") == ["close"]
      assert count() == 0
    end

    test "too many parts", %{signed_in: conn} do
      assert conn |> send_form(List.duplicate({"x", "x"}, 50)) |> json_response(413)
    end
  end

  describe "wrong" do
    defp fields(conn), do: Enum.map(json_response(conn, 422)["errors"], & &1["field"])

    test "a renamed .exe", %{signed_in: conn} do
      conn = send_form(conn, [{"meta", meta()}, {"pdf", "MZ" <> <<0x90>>}])

      assert json_response(conn, 422) == %{
               "errors" => [%{"field" => "pdf", "message" => "is not a PDF"}]
             }

      assert count() == 0
    end

    test "a cover that is not a JPEG", %{signed_in: conn} do
      parts = [{"meta", meta()}, {"pdf", @pdf}, {"cover", "<svg onload=alert(1)>"}]
      assert conn |> send_form(parts) |> fields() == ["cover"]
    end

    test "a missing part", %{signed_in: conn} do
      assert conn |> send_form([{"meta", meta()}]) |> fields() == ["pdf"]
      assert conn |> send_form([{"pdf", @pdf}]) |> fields() == ["meta"]
      assert conn |> send_form([]) |> fields() == ["meta"]
    end

    test "a part that comes twice, or that nobody asked for", %{signed_in: conn} do
      parts = [{"meta", meta()}, {"pdf", @pdf}]

      assert conn |> send_form(parts ++ [{"pdf", @pdf}]) |> fields() == ["pdf"]
      assert conn |> send_form(parts ++ [{"virus", "x"}]) |> json_response(422)
      assert count() == 0
    end

    test "a file that meta names", %{signed_in: conn} do
      for path <- ["/etc/passwd", %{"path" => "/etc/passwd"}] do
        parts = [{"meta", meta(%{"source" => path})}, {"pdf", @pdf}]
        assert conn |> send_form(parts) |> fields() == ["meta"]
      end
    end

    for {what, body} <- [
          {"not JSON", "{"},
          {"a list", "[]"},
          {"bytes that aren't UTF-8", <<"{\"title\":\"", 0xFF, "\"}">>}
        ] do
      test "meta that is #{what}", %{signed_in: conn} do
        parts = [{"meta", unquote(body)}, {"pdf", @pdf}]
        assert conn |> send_form(parts) |> fields() == ["meta"]
      end
    end

    test "says which field, in the browser's words", %{signed_in: conn} do
      for {attrs, field} <- [
            {%{"look" => %{"cloth" => "red", "coverMode" => "cloth"}}, "look.cloth"},
            {%{"pageW" => -1}, "pageW"},
            {%{"fileName" => nil}, "fileName"},
            {%{"outline" => [%{"title" => "a"}, %{"title" => "b", "page" => 0}]},
             "outline.1.page"},
            {%{"onLoad" => 1}, "onLoad"},
            {%{"fingerprint" => String.duplicate("a", 64)}, "fingerprint"}
          ] do
        parts = [{"meta", meta(attrs)}, {"pdf", @pdf}]
        assert field in (conn |> send_form(parts) |> fields())
      end
    end

    # Ash takes seconds for each of these: it makes an error for every key.
    test "a shape that is too large, with one error for all of it", %{signed_in: conn} do
      keys = Map.new(1..51, &{"k#{&1}", 1})
      look = meta()["look"]
      text = %{"style" => "novel"}

      for attrs <- [
            keys,
            %{"look" => Map.merge(look, keys)},
            %{"text" => Map.merge(text, keys)},
            %{"text" => Map.put(text, "choice", keys)},
            %{"text" => Map.put(text, "sheet", keys)},
            %{"text" => Map.put(text, "suits", List.duplicate("!", 401))},
            %{"outline" => [Map.put(keys, "title", "One")]},
            %{"outline" => List.duplicate(%{"x" => 1}, 401)},
            # Each entry is small, but not all of them together
            %{"outline" => List.duplicate(Map.new(1..40, &{"k#{&1}", 1}), 400)},
            %{String.duplicate("aB", 5_000) => 1},
            %{"title" => String.duplicate("x", 10_001)},
            %{"aspect" => 10 ** 400},
            %{"pageW" => -(10 ** 400)}
          ] do
        parts = [{"meta", meta(attrs)}, {"pdf", @pdf}]
        assert conn |> send_form(parts) |> fields() == ["meta"]
      end

      assert count() == 0
    end

    test "but not the largest that a real book has", %{signed_in: conn} do
      title = String.duplicate("\u{1F4D6}", 1000)
      outline = List.duplicate(%{"title" => title, "page" => 1, "depth" => 1}, 200)
      small = List.duplicate(%{"title" => "One", "page" => 1, "depth" => 1}, 200)

      text = %{
        "kind" => "epub",
        "title" => title,
        "subtitle" => title,
        "author" => title,
        "year" => 1890,
        "lang" => "en",
        "suits" => List.duplicate("novel", 40),
        "best" => "novel",
        "notes" => 3,
        "style" => "novel",
        "front" => 4,
        "choice" => %{"size" => 3, "head" => true},
        "sheet" => %{"type" => "laid"}
      }

      meta = meta(%{"title" => title, "outline" => outline ++ small, "text" => text})
      assert conn |> send_form([{"meta", meta}, {"pdf", @pdf}]) |> json_response(201)
    end

    test "an outline that holds anything but lines", %{signed_in: conn} do
      for outline <- [["x"], [[1]], "x", [nil], 7, %{"title" => "x"}, %{"0" => "x"}, %{}] do
        parts = [{"meta", meta(%{"outline" => outline})}, {"pdf", @pdf}]
        assert conn |> send_form(parts) |> json_response(422)
      end
    end

    test "a body that stops halfway", %{signed_in: conn} do
      body = form([{"meta", meta()}, {"pdf", @pdf}])

      for size <- [0, 10, 200, byte_size(body) - 30] do
        assert conn |> send_form(binary_part(body, 0, size)) |> json_response(422)
      end

      assert count() == 0
    end

    test "a body that isn't a form", %{signed_in: conn} do
      for type <- ["application/json", "text/plain", "multipart/form-data"] do
        assert conn
               |> put_req_header("content-type", type)
               |> post("/books", "{}")
               |> json_response(422)
      end
    end
  end

  defmodule Recorder do
    @moduledoc "Plug's test connection, that tells how the body is read."
    def read_req_body(state, opts) do
      send(self(), {:read, opts})
      Plug.Adapters.Test.Conn.read_req_body(state, opts)
    end
  end

  # The server gives up when it can't read `read_length` bytes in `read_timeout`.
  test "a slow connection is waited for", %{conn: conn} do
    conn = %{
      Plug.Adapters.Test.Conn.conn(conn, :post, "/books", form([{"pdf", @pdf}]))
      | req_headers: [{"content-type", "multipart/form-data; boundary=#{@boundary}"}]
    }

    {adapter, state} = conn.adapter
    assert adapter == Plug.Adapters.Test.Conn
    conn = %{conn | adapter: {Recorder, state}}

    FolioWeb.BookUpload.read(conn, fn _conn, form -> assert {:ok, _} = form end)
    FolioWeb.BookUpload.discard(conn)

    reads = for {:read, opts} <- Process.info(self(), :messages) |> elem(1), do: opts
    assert reads != []
    assert Enum.all?(reads, &(&1[:read_length] <= 65_536))
  end

  test "null bytes in a PDF's titles are dropped", %{signed_in: conn} do
    meta = meta(%{"title" => "A\0B", "outline" => [%{"title" => "\0C"}]})
    %{"id" => id} = conn |> send_form([{"meta", meta}, {"pdf", @pdf}]) |> json_response(201)

    assert %{title: "AB", outline: [%{title: "C"}]} = Library.get_book!(id)
  end

  test "other routes take no files", %{conn: conn} do
    conn =
      conn
      |> put_req_header("content-type", "multipart/form-data; boundary=#{@boundary}")
      |> post("/rpc/run", form([{"action", "x"}, {"file", "x"}]))

    assert %Plug.Conn.Unfetched{} = conn.body_params
  end

  test "no temporary file is left, whatever happens", %{signed_in: conn} do
    for parts <- [
          [{"meta", meta()}, {"pdf", @pdf}],
          [{"meta", meta()}, {"pdf", "MZ"}],
          [{"virus", "x"}],
          binary_part(form([{"pdf", @pdf}]), 0, 110)
        ] do
      send_form(conn, parts)
    end

    # Other tests upload at the same time, so only this process' files count.
    own = for {_, path} <- :ets.lookup(Plug.Upload.Path, self()), do: path
    assert Enum.filter(temporary_files(), &(&1 in own)) == []
  end
end
