defmodule FolioWeb.BookFileControllerTest do
  use FolioWeb.ConnCase, async: true

  import Folio.Fixtures

  alias Folio.Library

  setup do
    user = user()

    {:ok, book} =
      book_meta(file_name: "harbour.txt")
      |> Map.merge(%{
        pdf: file("%PDF-1.7 x"),
        cover: file(<<0xFF, 0xD8, 0xFF, 1>>),
        source: file("<script>alert(1)</script>"),
        map: file("{}")
      })
      |> Library.upload_book(actor: user)

    %{book: book, user: user}
  end

  for {name, type, file_name, bytes} <- [
        {"pdf", "application/pdf", "harbour.pdf", "%PDF-1.7 x"},
        {"cover", "image/jpeg", "harbour.jpg", <<0xFF, 0xD8, 0xFF, 1>>},
        {"source", "application/octet-stream", "harbour.txt", "<script>alert(1)</script>"},
        {"map", "application/json", "harbour.json", "{}"}
      ] do
    test "the #{name}, to anyone", %{conn: conn, book: book} do
      conn = get(conn, "/books/#{book.id}/#{unquote(name)}")

      assert response(conn, 200) == unquote(bytes)
      assert conn.state == :file

      assert [unquote(type) <> _] = get_resp_header(conn, "content-type")
      assert get_resp_header(conn, "x-content-type-options") == ["nosniff"]

      assert get_resp_header(conn, "cache-control") == ["public, max-age=31536000, immutable"]
      assert [csp] = get_resp_header(conn, "content-security-policy")
      assert csp =~ "default-src 'none'; sandbox"

      assert get_resp_header(conn, "content-disposition") ==
               [~s(attachment; filename="#{unquote(file_name)}")]

      # A cookie would keep caches from sharing it.
      assert get_resp_header(conn, "set-cookie") == []
    end
  end

  test "a file name can't break out of its header", %{conn: conn, user: user} do
    book = book(user, file_name: ~s(São "x"\r\nset-cookie: a=b;.pdf))
    conn = get(conn, "/books/#{book.id}/pdf")

    assert [disposition] = get_resp_header(conn, "content-disposition")
    assert disposition =~ ~r/\Aattachment; filename="[\w%.~-]+"; filename\*=utf-8''[\w%.~-]+\z/
    assert get_resp_header(conn, "set-cookie") == []
  end

  test "a source is offered as a text or an EPUB, whatever it was called", %{conn: conn} do
    for {bytes, name} <- [{"MZ a program", "setup.txt"}, {"PK\x03\x04 a zip", "setup.epub"}] do
      meta = Map.merge(book_meta(file_name: "setup.exe"), %{pdf: pdf(), source: file(bytes)})
      {:ok, book} = Library.upload_book(meta, actor: user())

      conn = get(conn, "/books/#{book.id}/source")

      assert get_resp_header(conn, "content-disposition") == [
               ~s(attachment; filename="#{name}")
             ]
    end
  end

  test "what isn't there is a 404 that no cache keeps", %{conn: conn, user: user} do
    book = book(user)

    for path <- [
          "#{book.id}/map",
          "#{Ash.UUID.generate()}/pdf",
          "nope/pdf",
          "..%2f..%2fetc/pdf",
          "%00/pdf"
        ] do
      conn = get(conn, "/books/" <> path)
      assert response(conn, 404)
      refute get_resp_header(conn, "cache-control") |> Enum.any?(&(&1 =~ "immutable"))
    end
  end

  test "a deleted book's files are gone", %{conn: conn, book: book, user: user} do
    Library.delete_book!(book, actor: user)
    assert conn |> get("/books/#{book.id}/pdf") |> response(404)
  end

  @tag :capture_log
  test "a file that is missing on disk is a 404", %{conn: conn, book: book} do
    {:ok, %{path: path}} = Library.book_file(book.id, :pdf)
    File.rm!(path)

    assert conn |> get("/books/#{book.id}/pdf") |> response(404)
  end
end
