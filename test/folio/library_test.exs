defmodule Folio.LibraryTest do
  use Folio.DataCase, async: true

  import Folio.Fixtures

  alias Folio.Library
  alias Folio.Library.Book
  alias Folio.Storage

  setup do
    %{user: user()}
  end

  defp upload(meta, files, user) do
    meta |> Map.merge(Map.new(files)) |> Library.upload_book(actor: user)
  end

  # What the upload says is wrong, by field
  defp problems({:error, %Ash.Error.Invalid{errors: errors}}),
    do: Enum.map(errors, &(Map.get(&1, :field) || Map.get(&1, :input)))

  defp count, do: Ash.count!(Book, authorize?: false)

  describe "who may do what" do
    test "everyone sees every book, signed in or not", %{user: user} do
      book = book(user)

      for actor <- [nil, user, user()] do
        assert book.id in Enum.map(Library.list_books!(actor: actor), & &1.id)
        assert {:ok, %{title: "The Lamps"}} = Library.get_book(book.id, actor: actor)
      end
    end

    test "nobody uploads signed out" do
      refute Ash.can?({Book, :upload}, nil)
      assert {:error, _} = upload(book_meta(), [pdf: pdf()], nil)
      assert count() == 0
    end

    test "the uploader is the one who asks, whatever they say", %{user: user} do
      meta = book_meta(uploader_id: user().id)

      assert problems(upload(meta, [pdf: pdf()], user)) == [:uploader_id]
      assert book(user).uploader_id == user.id
    end

    test "only the uploader may rename or delete a book", %{user: user} do
      book = book(user)

      for actor <- [nil, user()] do
        assert {:error, %Ash.Error.Forbidden{}} =
                 Library.update_book(book, %{title: "Mine"}, actor: actor)

        assert {:error, %Ash.Error.Forbidden{}} = Library.delete_book(book, actor: actor)
      end

      assert {:ok, %{title: "New", author: ""}} =
               Library.update_book(book, %{title: "New", author: ""}, actor: user)

      assert :ok = Library.delete_book(book, actor: user)
      assert {:error, _} = Library.get_book(book.id, actor: user)
    end

    test "only the title and the author can change", %{user: user} do
      book = book(user)

      for change <- [%{look: book_look()}, %{fingerprint: "x"}, %{size: 1}, %{uploader_id: nil}] do
        assert {:error, %Ash.Error.Invalid{}} = Library.update_book(book, change, actor: user)
      end
    end

    test "can_edit is for the uploader only", %{user: user} do
      book = book(user)

      for {actor, can_edit} <- [{user, true}, {user(), false}, {nil, false}] do
        assert %{can_edit: ^can_edit} =
                 Library.get_book!(book.id, actor: actor, load: [:can_edit])
      end
    end

    test "nobody reads the records of files or old versions of a deleted book", %{user: user} do
      book = book(user)
      [%{id: blob_id} | _] = blobs(book)
      Library.delete_book!(book, actor: user)

      assert {:error, %Ash.Error.Forbidden{}} = Ash.read(Storage.Attachment, actor: user)

      assert {:error, %Ash.Error.Forbidden{}} =
               Ash.read(Storage.Blob, actor: user, page: [limit: 1])

      assert {:error, _} = Ash.get(Storage.Blob, blob_id, actor: user)

      assert Book.Version |> Ash.Query.filter(version_source_id == ^book.id) |> Ash.read!() == []
    end
  end

  defp sha256(bytes), do: :sha256 |> :crypto.hash(bytes) |> Base.encode16(case: :lower)

  describe "the fingerprint" do
    test "is the SHA-256 of the PDF, or of the source when there is one", %{user: user} do
      {:ok, book} = upload(book_meta(), [pdf: file("%PDF-1.7 one")], user)
      assert book.fingerprint == sha256("%PDF-1.7 one")

      {:ok, book} = upload(book_meta(), [pdf: file("%PDF-1.7 two"), source: file("two")], user)
      assert book.fingerprint == sha256("two")
    end

    test "is the server's to say, not the uploader's", %{user: user} do
      for key <- [:fingerprint, "fingerprint"] do
        meta =
          Map.new(book_meta(), fn {name, value} ->
            {if(is_binary(key), do: to_string(name), else: name), value}
          end)

        file = {if(is_binary(key), do: "pdf", else: :pdf), pdf()}

        assert problems(upload(Map.put(meta, key, sha256("x")), [file], user)) == [key]
      end

      assert count() == 0
    end

    test "tells apart two files with the same title", %{user: user} do
      assert book(user).title == book(user).title
      assert count() == 2
    end
  end

  describe "the same file again" do
    test "is the book that is here already, for anyone", %{user: user} do
      pdf = pdf()
      {:ok, %{id: id}} = upload(book_meta(), [pdf: pdf], user)

      assert {:error, {:already_here, ^id}} = upload(book_meta(title: "x"), [pdf: pdf], user)
      assert {:error, {:already_here, ^id}} = upload(book_meta(), [pdf: pdf], user())
      assert count() == 1
    end

    test "is also the same text, typeset another way", %{user: user} do
      text = file("Once upon a midnight dreary")
      {:ok, %{id: id}} = upload(book_meta(), [pdf: pdf(), source: text], user)

      assert {:error, {:already_here, ^id}} =
               upload(book_meta(pages: 20), [pdf: pdf(), source: text], user)
    end

    test "is a new book once the first is deleted", %{user: user} do
      pdf = pdf()
      {:ok, %{id: id} = book} = upload(book_meta(), [pdf: pdf], user)
      Library.delete_book!(book, actor: user)

      assert {:ok, %{id: new}} = upload(book_meta(), [pdf: pdf], user)
      assert new != id
      assert {:ok, _} = Library.book_file(new, :pdf)
    end
  end

  describe "the files" do
    test "are kept byte for byte, with what they are", %{user: user} do
      bytes = "%PDF-1.7\n" <> :crypto.strong_rand_bytes(200_000)
      {:ok, book} = upload(book_meta(size: nil) |> Map.delete(:size), [pdf: file(bytes)], user)

      assert book.size == byte_size(bytes)
      assert {:ok, %{path: path}} = Library.book_file(book.id, :pdf)
      assert File.read!(path) == bytes

      assert [blob] = blobs(book)
      assert blob.content_type == "application/pdf"
      assert blob.checksum == Base.encode64(:erlang.md5(bytes))
      assert Path.basename(path) == blob.key
    end

    test "that a book doesn't have are not found", %{user: user} do
      book = book(user)

      assert {:error, :not_found} = Library.book_file(book.id, :map)
      assert {:error, :not_found} = Library.book_file(book.id, :uploader)
      assert {:error, :not_found} = Library.book_file("../../etc/passwd", :pdf)
      assert {:error, :not_found} = Library.book_file(Ash.UUID.generate(), :pdf)
    end

    test "of a deleted book stay on disk, but nobody gets them", %{user: user} do
      book = book(user)
      {:ok, %{path: path}} = Library.book_file(book.id, :pdf)
      Library.delete_book!(book, actor: user)

      assert File.exists?(path)
      assert {:error, :not_found} = Library.book_file(book.id, :pdf)
    end

    test "have to begin as what they are", %{user: user} do
      exe = file("MZ" <> <<0x90, 0>>)

      assert problems(upload(book_meta(), [pdf: exe], user)) == [:pdf]
      assert problems(upload(book_meta(), [pdf: file("")], user)) == [:pdf]
      assert problems(upload(book_meta(), [pdf: file(" %PDF-1.7")], user)) == [:pdf]
      assert problems(upload(book_meta(), [pdf: pdf(), cover: exe], user)) == [:cover]
      assert problems(upload(book_meta(), [pdf: pdf(), map: exe], user)) == [:map]
      # All empty texts would count as the same book.
      assert problems(upload(book_meta(), [pdf: pdf(), source: file("")], user)) == [:source]
      assert problems(upload(book_meta(), [], user)) == [:pdf]
      assert count() == 0
    end

    test "have to be under their limit", %{user: user} do
      # Holes, so they take no room on disk
      for {name, start, limit} <- [
            {:pdf, "%PDF-", 200},
            {:cover, <<0xFF, 0xD8, 0xFF>>, 5},
            {:source, "x", 50},
            {:map, "{", 20}
          ] do
        %{path: path} = file = file(start)
        File.open!(path, [:read, :write], &:file.pwrite(&1, limit * 1024 * 1024, "x"))

        assert problems(upload(book_meta(), Keyword.put([pdf: pdf()], name, file), user)) ==
                 [name]
      end
    end

    test "a path is not a file", %{user: user} do
      assert {:error, _} = upload(book_meta(), [pdf: "/etc/passwd"], user)
    end
  end

  describe "what the browser says about a book" do
    test "is kept", %{user: user} do
      text = %{
        kind: "epub",
        title: "Harbour",
        subtitle: "",
        author: "",
        year: 1890,
        lang: "en",
        suits: ["gutenberg"],
        best: "novel",
        notes: 3,
        style: "novel",
        front: 4,
        choice: %{size: 3, even: false},
        sheet: %{type: "laid"}
      }

      {:ok, %{id: id}} = upload(book_meta(text: text, rtl: true, from: 3), [pdf: pdf()], user)
      book = Library.get_book!(id)

      assert %{rtl: true, from: 3, cut: 3, cover_v: 2, page_h: 600.0} = book

      assert %{style: "novel", choice: %{size: 3, even: false}, sheet: %{type: "laid"}} =
               book.text

      assert %{cloth: "#7c1d25", motif: :rings, cover_mode: :cloth} = book.look
      assert [%{title: "One", page: 1}, %{title: "Nowhere", page: nil, depth: 1}] = book.outline
    end

    test "HTML in a title is only text", %{user: user} do
      title = ~s|<script>alert("1")</script>|
      book = book(user, title: title, outline: [%{title: title}])

      assert %{title: ^title, outline: [%{title: ^title}]} = Library.get_book!(book.id)
    end

    test "a colour has to be a hex colour", %{user: user} do
      for colour <- [
            "red",
            "#12345",
            "#1234567",
            "#7c1d25;background:url(//evil)",
            "url(x)",
            "#7c1d25\n;x",
            "",
            nil,
            7
          ],
          key <- [:cloth, :ink, :accent] do
        meta = book_meta(look: book_look(%{key => colour}))
        assert {:error, %Ash.Error.Invalid{}} = upload(meta, [pdf: pdf()], user)
      end

      assert {:ok, _} = upload(book_meta(look: book_look(cloth: "#Abc")), [pdf: pdf()], user)
    end

    for {what, attrs} <- [
          {"an unknown key in the look", %{look: {:look, %{"onload" => "x"}}}},
          {"an unknown cover mode", %{look: {:look, %{cover_mode: "video"}}}},
          {"an unknown key in the text", %{text: %{style: "novel", html: "x"}}},
          {"an unknown key in the choice", %{text: %{style: "novel", choice: %{css: "x"}}}},
          {"a style that isn't a word", %{text: %{style: ~s(a" onclick="x)}}},
          {"an unknown key in the outline", %{outline: [%{title: "One", url: "javascript:1"}]}},
          {"an outline with too many lines", %{outline: List.duplicate(%{title: "x"}, 401)}},
          {"an outline that isn't a list", %{outline: "x"}},
          {"a look that isn't a map", %{look: ["#fff"]}},
          {"a title that is a map", %{title: %{"a" => 1}}},
          {"a text that is a number", %{text: 7}},
          {"an unknown field", %{"admin" => true}},
          {"no title", %{title: " "}},
          {"a title that is too long", %{title: String.duplicate("x", 1001)}},
          {"a title with a null byte", %{title: "a\0b"}},
          {"no pages", %{pages: 0}},
          {"a shape without width", %{aspect: 0}},
          {"a page number too large for the database", %{cut: 10 ** 30}}
        ] do
      test "#{what} is refused", %{user: user} do
        attrs =
          case unquote(Macro.escape(attrs)) do
            %{look: {:look, look}} -> %{look: book_look(look)}
            attrs -> attrs
          end

        meta = Map.merge(book_meta(), attrs)

        assert {:error, %Ash.Error.Invalid{}} = upload(meta, [pdf: pdf()], user)
        assert count() == 0
      end
    end
  end

  test "changes are written down, with who made them", %{user: user} do
    book = book(user)
    Library.update_book!(book, %{title: "New"}, actor: user)
    Library.delete_book!(book, actor: user)

    versions =
      Book.Version
      |> Ash.Query.filter(version_source_id == ^book.id)
      |> Ash.Query.sort(:version_inserted_at)
      |> Ash.read!(authorize?: false)

    assert Enum.map(versions, & &1.version_action_name) == [:upload, :update, :destroy]
    assert Enum.all?(versions, &(&1.user_id == user.id))
    assert Enum.at(versions, 1).changes["title"] == "New"
  end

  test "only the uploader reads the old versions of a book", %{user: user} do
    book = book(user)
    Library.update_book!(book, %{title: "New"}, actor: user)

    read = fn actor ->
      Book.Version
      |> Ash.Query.filter(version_source_id == ^book.id)
      |> Ash.read!(actor: actor)
      |> length()
    end

    assert read.(user) == 2
    assert read.(user()) == 0
    assert read.(nil) == 0
  end

  test "a word is short and has only letters, digits and dashes" do
    {:ok, constraints} = Ash.Type.init(Folio.Library.Word, [])
    cast = &Ash.Type.cast_input(Folio.Library.Word, &1, constraints)

    assert cast.("old-style-2") == {:ok, "old-style-2"}
    for word <- ["a b", ~s(a"), String.duplicate("a", 41)], do: assert({:error, _} = cast.(word))
  end

  defp blobs(book) do
    Storage.Attachment
    |> Ash.Query.filter(book_id == ^book.id)
    |> Ash.read!(authorize?: false, load: :blob)
    |> Enum.map(& &1.blob)
  end
end
