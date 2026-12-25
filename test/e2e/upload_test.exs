defmodule FolioWeb.E2E.UploadTest do
  @moduledoc "Books on their way to the server, and backups."
  use FolioWeb.E2ECase, async: true

  import Folio.Fixtures

  # A page of an open book, with the place of each of its letters.
  @page_words """
  const wordsOn = (n) => new Promise((resolve) => {
    const now = folio.reader.text.words(n, resolve);
    if (now) resolve(now);
  });
  """

  # Highlights the longest line of page 8, and says what it reads.
  @highlight """
  (async () => {
    #{@page_words}
    const { ink } = folio.reader;
    const t = await wordsOn(8);
    const line = t.lines.reduce((a, b) => (b.b - b.a > a.b - a.a ? b : a));
    const y = line.base - 0.29 * line.h;
    const words = t.str.slice(line.a, line.b);
    ink.marks.set(8, [{
      tool: "yellow", tip: "chisel", c: [255, 240, 130], a: 0.8, w: 0.02, t: words,
      pts: [t.xs[line.a], y, t.xe[line.b - 1], y], wf: [1, 1],
    }]);
    ink.save(8);
    return words;
  })()
  """

  # What the highlights in the open book lie on.
  @highlighted """
  (async () => {
    #{@page_words}
    let out = "";
    for (const [n, strokes] of [...folio.reader.ink.marks].sort((a, b) => a[0] - b[0])) {
      const t = await wordsOn(n);
      const lineOf = (s) =>
        t.lines.reduce((a, b) => {
          const off = (l) => Math.abs(l.base - 0.29 * l.h - s.pts[1]);
          return off(b) < off(a) ? b : a;
        });
      for (const s of [...strokes].sort((a, b) => a.pts[1] - b.pts[1])) {
        const xs = s.pts.filter((_, i) => i % 2 === 0);
        const line = lineOf(s);
        for (let i = line.a; i < line.b; i++) {
          const mid = (t.xs[i] + t.xe[i]) / 2;
          if (mid > Math.min(...xs) && mid < Math.max(...xs)) out += t.str[i];
        }
      }
    }
    return out;
  })()
  """

  @as_base64 """
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.readAsDataURL(window.kept);
  })
  """

  # Uploads fail as they do without a connection: all of them, or all but the first.
  @no_uploads """
  void (XMLHttpRequest.prototype.send = function () {
    setTimeout(() => this.onerror(new ProgressEvent("error")));
  })
  """
  @one_upload """
  void (() => {
    const { send } = XMLHttpRequest.prototype;
    let sent = 0;
    XMLHttpRequest.prototype.send = function (body) {
      if (sent++ === 0) send.call(this, body);
      else setTimeout(() => this.onerror(new ProgressEvent("error")));
    };
  })()
  """

  setup %{conn: conn} do
    user = user()
    %{user: user, conn: conn |> sign_in(user) |> visit(~p"/") |> stop_drawing()}
  end

  test "the same file is on the shelf only once", %{conn: conn} do
    file = own_text()

    conn
    |> add_file(file)
    |> assert_has("#toast.on", text: "1 added")
    |> add_file(file)
    |> assert_has("#uploads [role=status]", text: "1 already here")

    assert [_] = Folio.Library.list_books!()
  end

  test "a file that someone added meanwhile is already here", context do
    file = own_text()

    context
    |> second_browser()
    |> sign_in(user())
    |> visit(~p"/")
    |> add_file(file)
    |> assert_has("#toast.on", text: "1 added")

    # This page has the old list: the server says so.
    context.conn
    |> evaluate("folio.metas.length", &assert(&1 == 0))
    |> add_file(file)
    |> assert_has("#uploads [role=status]", text: "1 already here")

    assert [_] = Folio.Library.list_books!()
  end

  test "a file that is no book is named, and stays out", %{conn: conn} do
    path = Path.join(System.tmp_dir!(), "notes-#{System.unique_integer([:positive])}.pdf")
    File.write!(path, "This is not a PDF.")
    on_exit(fn -> File.rm(path) end)

    conn
    |> add_file(path)
    |> assert_has("#uploads li", text: Path.basename(path))
    |> assert_has("#uploads li[data-stage=failed]", text: "Folio can’t read this file.")
    |> choose_file("#file-input", "../e2e_case.ex")
    |> assert_has("#uploads li[data-stage=unfit]", text: "e2e_case.ex")
    |> refute_has("#uploads .main", text: "Add")

    assert [] = Folio.Library.list_books!()
  end

  test "a text is set in the style that you choose", %{conn: conn} do
    conn
    |> choose_file("#file-input", own_text())
    |> assert_has("#uploads", text: "Everyone who opens Folio will see this book")
    |> assert_has("#uploads", text: "once a book is added, this can’t be changed")
    # Its own first page: as it suits the text best, in the six styles of today, and in the
    # five old manners that suit it.
    |> assert_has("#uploads .styles canvas", count: 12)
    |> click("#uploads [role=radio]", "Essay")
    |> assert_has("#uploads [role=radio][aria-checked=true]", text: "Essay")
    |> start_upload()
    |> assert_has("#toast.on", text: "1 added")

    assert [%{text: %{style: "essay"}}] = Folio.Library.list_books!()
  end

  test "a PDF asks for no style, and a file can be left out", %{conn: conn} do
    conn
    |> choose_file("#file-input", ["lamps.pdf", own_text()])
    |> assert_has("#uploads .styles")
    |> click("#uploads li:nth-child(2) button")
    |> refute_there("#uploads .styles")
    |> assert_has("#uploads .main", text: "Add 1 book")
    |> press("body", "Escape")
    |> click("#uploads .btn", "Leave it out")
    |> refute_there("#uploads")

    assert [] = Folio.Library.list_books!()
  end

  test "closing asks before it leaves out what is chosen", %{conn: conn} do
    conn
    |> choose_file("#file-input", ["lamps.pdf", own_text()])
    |> assert_has("#uploads li", count: 2)
    |> press("#uploads-title", "Escape")
    |> assert_has("#uploads [role=alert]", text: "Leave them out?")
    |> assert_has("#uploads button:focus", text: "Keep choosing")
    # Twice in a row: the browser would close the dialog by itself.
    |> press("#uploads button:focus", "Escape")
    |> refute_has("#uploads [role=alert]")
    |> assert_has("#uploads-title:focus")
    |> press("#uploads-title", "Escape")
    |> click("#uploads .btn", "Keep choosing")
    |> refute_has("#uploads [role=alert]")
    |> assert_has("#uploads li", count: 2)
    |> click("#uploads [aria-label=Close]")
    |> click("#uploads .btn", "Leave them out")
    |> refute_there("#uploads")

    assert [] = Folio.Library.list_books!()
  end

  test "loose files go to the shelf that is picked, also those chosen later", %{conn: conn} do
    pick = fn conn, name ->
      evaluate(conn, """
      (() => {
        const select = document.querySelector("#up-shelf");
        select.value = [...select.options].find((x) => x.text === "#{name}").value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      })()
      """)
    end

    conn
    |> wait_until("folio.metas.length === 0")
    |> evaluate("void (folio.createShelf('Sea'), folio.createShelf('Land'))")
    |> choose_file("#file-input", own_text())
    |> assert_has("#uploads label", text: "Add to shelf")
    |> evaluate("[...document.querySelector('#up-shelf').options].map((x) => x.text)", fn names ->
      assert names == ["No shelf", "Sea", "Land"]
    end)
    |> pick.("Land")
    |> assert_has("#uploads li", text: "Land", count: 1)
    |> choose_file("#file-input", own_text())
    |> assert_has("#uploads li", text: "Land", count: 2)
    |> start_upload()
    |> assert_has("#toast.on", text: "2 added to “Land”")
    |> evaluate("folio.metas.map((m) => m.shelfName)", &assert(&1 == ["Land", "Land"]))
  end

  test "the shelf in view is picked first, and no shelf can be picked instead", %{conn: conn} do
    conn
    |> wait_until("folio.metas.length === 0")
    |> choose_file("#file-input", "lamps.pdf")
    |> start_upload()
    |> wait_until("folio.metas.length === 1")
    |> evaluate("""
    void (() => {
      const sea = folio.createShelf("Sea");
      Object.assign(folio.metas[0], {shelf: sea.id, shelfName: sea.name});
      folio.setArrangement({group: "shelves"});
      folio.goToShelf(sea);
    })()
    """)
    |> assert_has("#bar-name", text: "Sea")
    |> choose_file("#file-input", own_text())
    |> wait_until("document.querySelector('#up-shelf')?.selectedOptions[0].text === 'Sea'")
    |> evaluate("""
    (() => {
      const select = document.querySelector("#up-shelf");
      select.value = "";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()
    """)
    |> refute_has("#uploads li", text: "Sea")
    |> start_upload()
    |> assert_has("#toast.on", text: "1 added")
    |> evaluate("folio.metas.filter((m) => !m.shelf).length", &assert(&1 == 1))
  end

  test "a folder that is dropped becomes a shelf, and its subfolders sections", %{conn: conn} do
    dir = Path.join(System.tmp_dir!(), "sea-#{System.unique_integer([:positive])}")
    on_exit(fn -> File.rm_rf!(dir) end)

    for name <- ["one.txt", "north/two.txt", "north/deep/three.txt", "north/picture.png"] do
      path = Path.join(dir, name)
      File.mkdir_p!(Path.dirname(path))
      File.write!(path, "#{name}\n\nA text in #{dir}.\n")
    end

    conn
    |> wait_until("folio.metas.length === 0")
    |> drop(dir)
    |> assert_has("#uploads li", count: 3)
    |> assert_has("#uploads li", text: "#{Path.basename(dir)} / north", count: 2)
    |> refute_there("#up-shelf")
    |> start_upload()
    |> assert_has("#toast.on", text: "3 added to “#{Path.basename(dir)}”")
    |> evaluate("folio.metas.map((m) => [m.fileName, m.shelfName, m.section]).sort()", fn books ->
      shelf = Path.basename(dir)

      assert [["one.txt", ^shelf, nil], ["three.txt", ^shelf, _], ["two.txt", ^shelf, "north"]] =
               books
    end)
  end

  test "a backup brings a book back with its notes", %{conn: conn, user: user} do
    conn |> add_file(own_text()) |> open_book() |> draw(0.4) |> bookmark()
    old = with_notes(user, 1)

    conn
    |> back_up()
    |> close_and_remove()
    |> evaluate("void folio.bringBack(window.kept)")
    |> click("#restore .main", "Add 1 book")

    eventually(fn -> wait_until(conn, "!window.kept && folio.metas.length === 1") end)
    # The settings came along, so the page loaded anew. It still says what came back.
    assert_has(conn, "#toast.on", text: "1 added")
    new = with_notes(user, 1)
    assert new.id != old.id
    assert new.fingerprint == old.fingerprint
  end

  describe "before a backup's books are added for everyone" do
    setup %{conn: conn, user: user} do
      mine = own_text()

      conn
      |> add_file(mine)
      |> assert_has("#toast.on", text: "1 added")
      |> evaluate("localStorage.setItem('folio.trial', 'mine')")

      other = user()
      theirs = real_book(other, title: "Not mine")

      conn
      |> visit(~p"/")
      |> stop_drawing()
      |> wait_until("folio.metas.length === 2")
      |> evaluate("void (folio.metas.find((m) => !m.canEdit).openedAt = Date.now())")

      backup = backup_of(conn)
      [book] = Enum.filter(Folio.Library.list_books!(), &(&1.uploader_id == user.id))
      %{backup: backup, mine: book, theirs: theirs, other: other}
    end

    # As if it were another browser
    defp forget_all(conn) do
      conn
      |> evaluate("localStorage.clear()")
      |> visit(~p"/")
      |> stop_drawing()
      |> wait_until("folio.metas")
    end

    test "it asks, and says how many and whose", context do
      %{conn: conn, user: user, backup: backup, mine: mine, theirs: theirs, other: other} =
        context

      Folio.Library.delete_book!(mine, actor: user)
      Folio.Library.delete_book!(theirs, actor: other)

      conn
      |> forget_all()
      |> bring_back(backup)
      |> assert_has("#restore", text: "Everyone who opens Folio will see 2 books")
      |> assert_has("#restore", text: "Your notes stay yours")
      |> assert_has("#restore", text: "1 of them was added by someone else")

      assert [] = Folio.Library.list_books!()

      conn |> click("#restore .main", "Add 2 books") |> assert_has("#toast.on", text: "2 added")
      assert [_, _] = Folio.Library.list_books!()
    end

    test "someone who says no still gets the rest", context do
      %{conn: conn, user: user, backup: backup, mine: mine} = context
      Folio.Library.delete_book!(mine, actor: user)

      conn
      |> forget_all()
      |> bring_back(backup)
      |> assert_has("#restore", text: "1 book")
      |> refute_has("#restore", text: "someone else")
      |> click("#restore .btn", "Only what is mine")
      |> assert_has("#toast.on", text: "1 not added")
      |> evaluate("localStorage.getItem('folio.trial')", &assert(&1 == "mine"))
      |> wait_until("folio.metas.length === 1 && folio.metas[0].openedAt > 0")

      assert [%{title: "Not mine"}] = Folio.Library.list_books!()
    end

    test "someone who closes the question gets nothing", context do
      %{conn: conn, user: user, backup: backup, mine: mine} = context
      Folio.Library.delete_book!(mine, actor: user)

      conn
      |> forget_all()
      |> bring_back(backup)
      |> assert_has("#restore")
      |> press("#restore", "Escape")
      |> refute_there("#restore")
      |> evaluate("localStorage.getItem('folio.trial')", &assert(&1 == nil))
      # (the next one has its turn)
      |> bring_back(backup)
      |> assert_has("#restore")

      assert [_] = Folio.Library.list_books!()
    end

    test "it asks nothing when all of them are here", %{conn: conn, backup: backup} do
      conn
      |> forget_all()
      |> bring_back(backup)
      |> assert_has("#toast.on", text: "2 already here", timeout: 10_000)
      |> refute_there("#restore")
    end
  end

  test "bringing a backup back asks to sign in before it asks for the file", %{conn: conn} do
    conn
    |> clear_cookies()
    |> visit(~p"/")
    |> assert_has("#account a")
    |> evaluate("folio.pickBackup()")
    |> assert_has("#toast.on a", text: "Sign in")
  end

  describe "a text that is set in another way" do
    # Highlights a line, saves a backup, and adds the same text again in another way.
    setup %{conn: conn, user: user} do
      file = own_text()

      conn
      |> set_like("novel")
      |> add_file(file)
      |> open_book()
      |> wait_until("folio.reader.ink.ready && folio.reader.text.doc")
      |> evaluate(@highlight, &send(self(), {:words, &1}))
      |> evaluate("folio.reader.jumpTo(folio.reader.spreadWith(8))")
      |> let_it_play()
      |> bookmark()

      assert_received {:words, words} when byte_size(words) > 20
      old = with_notes(user, 1)

      backup = backup_of(conn)

      conn
      |> close_and_remove()
      |> set_like("typescript")
      |> add_file(file)
      |> assert_has("#toast.on", text: "1 added")

      %{words: words, old: old, backup: backup}
    end

    test "gets the notes of an old backup, by the same words", context do
      %{conn: conn, user: user, words: words, old: old, backup: backup} = context

      # Nothing was opened here yet, so the settings come along, and the page loads anew.
      bring_back(conn, old_form(backup))
      eventually(fn -> wait_until(conn, "!window.kept && folio.metas.length === 1") end)

      new = with_notes(user, 1)
      assert new.text.style != old.text.style

      conn
      |> visit("/?book=#{new.id}")
      |> assert_has("body[data-mode=reading]")
      |> stop_drawing()
      |> let_it_play()
      |> wait_until("folio.reader.ink.ready && folio.reader.text.doc")
      |> evaluate(@highlighted, &assert(letters(&1) == letters(words)))
    end

    test "says so when the backup doesn't know where its words were", context do
      %{conn: conn, user: user, backup: backup} = context
      broken = change_backup(backup, fn name, bytes -> if map?(name), do: "{", else: bytes end)

      conn
      |> bring_back(broken)
      |> assert_has("#toast.on", text: "it is set in another way here")

      [book] = Folio.Library.list_books!()
      assert [] = Folio.Annotations.list_marks!(book.id, actor: user)
    end

    test "comes back as it was when it is gone, and is known by its text without a map",
         context do
      %{conn: conn, user: user, old: old, backup: backup} = context
      broken = change_backup(backup, fn name, bytes -> if map?(name), do: "{", else: bytes end)

      conn
      |> close_and_remove()
      |> evaluate("void (window.kept = true)")
      |> bring_back(broken)
      |> click("#restore .main", "Add 1 book")

      # (the settings come along, and the page loads anew)
      eventually(fn -> wait_until(conn, "!window.kept && folio.metas.length === 1") end)
      assert with_notes(user, 1).fingerprint == old.fingerprint
    end
  end

  test "a backup that someone tampered with brings no HTML along", %{conn: conn} do
    evil = ~s("><img class=evil>)
    conn |> add_file(own_text()) |> assert_has("#toast.on", text: "1 added")

    bad =
      conn
      |> backup_of()
      |> change_library(fn book ->
        book
        |> Map.put("outline", [%{title: "One", page: evil, depth: 0}])
        |> Map.put("bookmarks", [evil])
        |> put_in(["look", "cloth"], evil)
      end)

    conn
    |> close_and_remove()
    # (a shelf of your own: the page doesn't load anew for the settings)
    |> evaluate("void folio.shelves.push({ id: 'x', name: 'X' })")
    |> bring_back(bad)
    |> click("#restore .main", "Add 1 book")
    |> assert_has("#toast.on", text: "1 added")
    |> evaluate("void folio.ui.openDetails(folio.metas[0])")
    |> assert_has("#d-outline li", text: "One")
    |> refute_there(".evil")
    |> evaluate("[folio.metas[0].outline[0].page, folio.metas[0].bookmarks ?? []]", fn kept ->
      assert kept == [nil, []]
    end)
    |> evaluate("folio.metas[0].look.cloth", &assert(&1 =~ ~r/^#[0-9a-f]{6}$/i))
  end

  describe "a text that someone else added meanwhile, set in another way" do
    # The page has a list without it: it was read before.
    setup %{conn: conn, user: user} = context do
      file = own_text()

      conn
      |> before_each_page(cut_rpc(["list_books"], false))
      |> visit(~p"/")
      |> stop_drawing()
      |> set_like("novel")
      |> add_file(file)
      |> open_book()
      |> wait_until("folio.reader.ink.ready && folio.reader.text.doc")
      |> evaluate(@highlight, &send(self(), {:words, &1}))
      |> evaluate("folio.reader.jumpTo(folio.reader.spreadWith(8))")
      |> let_it_play()
      |> bookmark()

      assert_received {:words, words}
      with_notes(user, 1)
      backup = backup_of(conn)
      close_and_remove(conn)

      context
      |> second_browser()
      |> sign_in(user())
      |> visit(~p"/")
      |> stop_drawing()
      |> set_like("typescript")
      |> add_file(file)
      |> assert_has("#toast.on", text: "1 added")

      evaluate(conn, "void folio.shelves.push({ id: 'x', name: 'X' })")
      %{words: words, backup: backup}
    end

    test "gets the notes of a backup by the same words", context do
      %{conn: conn, user: user, words: words, backup: backup} = context

      conn
      |> evaluate("folio.metas.length", &assert(&1 == 0))
      |> bring_back(backup)
      |> click("#restore .main", "Add 1 book")
      |> assert_has("#toast.on", text: "already here")
      |> wait_until("folio.metas[0].text.style === 'typescript'")

      book = with_notes(user, 1)

      conn
      |> visit("/?book=#{book.id}")
      |> assert_has("body[data-mode=reading]")
      |> stop_drawing()
      |> let_it_play()
      |> wait_until("folio.reader.ink.ready && folio.reader.text.doc")
      |> evaluate(@highlighted, &assert(letters(&1) == letters(words)))
    end

    test "gets none while the list can't be read, and the reader is told", context do
      %{conn: conn, user: user, backup: backup} = context

      conn
      |> evaluate("void (window.cut = true)")
      |> bring_back(backup)
      |> click("#restore .main", "Add 1 book")
      |> assert_has("#toast.on", text: "The list of books could not be read")

      assert [book] = Folio.Library.list_books!()
      assert [] = Folio.Annotations.list_marks!(book.id, actor: user)
      assert [] = Folio.Annotations.list_bookmarks!(book.id, actor: user)
    end
  end

  test "a backup holds the books that are yours, and not everyone's", %{conn: conn} do
    real_book(user(), title: "Not mine")

    conn
    |> visit(~p"/")
    |> stop_drawing()
    |> wait_until("folio.metas.length === 1")
    |> evaluate("folio.backUp()")
    |> assert_has("#toast.on", text: "No book here is yours to save yet")
    |> add_file(own_text())
    |> assert_has("#toast.on", text: "1 added")
    |> back_up()
    |> assert_has("#toast.on", text: "1 book saved")
    |> evaluate("folio.ui.openSettings()")
    |> assert_has("#panel", text: "the books that you added, opened here or wrote in")
    |> assert_has("#st-keep", text: "notes that wait to be sent")
  end

  describe "without the server" do
    test "an upload says what was not sent, and it can be tried again", %{conn: conn} do
      names = [own_text(), own_text(), own_text()]

      conn
      |> evaluate("void (window.realSend = XMLHttpRequest.prototype.send)")
      |> evaluate(@no_uploads)
      |> add_file(names)
      |> assert_has("#uploads [role=status]", text: "3 not added")
      |> assert_has("#uploads li", text: "The server could not be reached")
      |> assert_has("#uploads li", text: "Not sent: the server could not be reached.", count: 2)
      |> evaluate("void (XMLHttpRequest.prototype.send = window.realSend)")
      |> click_button("Try again")
      |> assert_has("#toast.on", text: "3 added")
      |> refute_there("#uploads")

      assert [_, _, _] = Folio.Library.list_books!()
    end

    test "a book that was added stays, with what is known of it here, though the list fails",
         %{conn: conn, user: user} do
      conn
      |> before_each_page(cut_rpc(["list_books"], false))
      |> visit(~p"/")
      |> stop_drawing()
      |> wait_until("folio.metas.length === 0")
      |> evaluate("void (window.cut = true)")
      |> add_file(own_text())
      |> assert_has("#toast.on", text: "1 added")
      |> wait_until("folio.shelf.entries.length === 1")
      |> evaluate("""
      void folio.updateMeta(Object.assign(folio.metas[0], { section: "Sea", order: 7 }))
      """)
      |> evaluate("void (window.cut = false)")
      |> visit(~p"/")
      |> wait_until("folio.metas[0].section === 'Sea' && folio.metas[0].order === 7")

      assert [%{uploader_id: id}] = Folio.Library.list_books!()
      assert id == user.id
    end

    test "a restore that stops halfway shows the books that came back", %{conn: conn} do
      conn
      |> add_file([own_text(), own_text()])
      |> assert_has("#toast.on", text: "2 added")
      |> back_up()
      |> evaluate("folio.removeBooks([...folio.metas])")
      |> wait_until("folio.metas.length === 0")
      |> evaluate(@one_upload)
      |> evaluate("void folio.bringBack(window.kept)")
      |> click("#restore .main", "Add 2 books")
      |> assert_has("#toast.on", text: "The server could not be reached")
      |> wait_until("folio.shelf.entries.length === 1")
    end
  end

  test "an ended session is noticed when a book is added", %{conn: conn} do
    conn
    |> wait_until("folio.metas.length === 0")
    |> clear_cookies()
    |> add_file(own_text())
    |> assert_has("#uploads", text: "Sign in again to add books")
    |> assert_has("#uploads a[href^='/auth/user/google']")

    assert [] = Folio.Library.list_books!()
  end

  # Drops a file or a folder on the page, as from the system's own window.
  defp drop(conn, path) do
    unwrap(conn, fn %{context_id: context_id, page_id: page_id} ->
      send = fn guid, method, params ->
        answer =
          PlaywrightEx.Connection.send(
            PlaywrightEx.Supervisor.Connection,
            %{guid: guid, method: method, params: params},
            5_000
          )

        refute Map.has_key?(answer, :error)
        answer
      end

      %{result: %{session: %{guid: session}}} =
        send.(context_id, :newCDPSession, %{page: %{guid: page_id}})

      for type <- ["dragEnter", "dragOver", "drop"] do
        send.(session, :send, %{
          method: "Input.dispatchDragEvent",
          params: %{
            type: type,
            x: 600,
            y: 300,
            data: %{items: [], files: [path], dragOperationsMask: 1}
          }
        })
      end
    end)
  end

  defp set_like(conn, style),
    do: evaluate(conn, "localStorage.setItem('folio.type.v1', '{\"style\":\"#{style}\"}')")

  defp bookmark(conn) do
    conn
    |> evaluate("document.querySelector('#rb-bookmark').click()")
    |> assert_has("#rb-bookmark[aria-pressed=true]")
  end

  defp letters(text), do: String.replace(text, ~r/[^\p{L}\p{N}]/u, "")

  defp map?(name), do: String.starts_with?(name, "texts/")

  # As Folio wrote it before there was a server: maps with numbers for keys, and
  # another kind of fingerprint.
  defp old_form(backup) do
    backup
    |> change_library(&Map.put(&1, "fingerprint", "0badc0de:1234"))
    |> change_backup(fn name, bytes ->
      if map?(name) do
        %{"places" => places, "lines" => lines} = Jason.decode!(bytes)
        Jason.encode!(%{places: by_number(places), lines: Enum.map(lines, &by_number/1)})
      else
        bytes
      end
    end)
  end

  defp by_number(list), do: list |> Enum.with_index() |> Map.new(fn {x, i} -> {i, x} end)

  defp backup_of(conn) do
    conn |> back_up() |> evaluate(@as_base64, &send(self(), {:backup, Base.decode64!(&1)}))
    assert_received {:backup, backup}
    backup
  end

  # Changes what a backup says of each book.
  defp change_library(backup, change) do
    change_backup(backup, fn
      "library.json", json ->
        json
        |> Jason.decode!()
        |> Map.update!("books", &Enum.map(&1, change))
        |> Jason.encode!()

      _name, bytes ->
        bytes
    end)
  end

  defp change_backup(backup, change) do
    {:ok, files} = :zip.unzip(backup, [:memory])

    files =
      for {name, bytes} <- files, do: {name, name |> to_string() |> change.(bytes)}

    {:ok, {_, changed}} = :zip.zip(~c"backup.zip", files, [:memory])
    changed
  end

  defp bring_back(conn, backup) do
    path = Path.join(System.tmp_dir!(), "folio-#{System.unique_integer([:positive])}.zip")
    File.write!(path, backup)
    on_exit(fn -> File.rm(path) end)
    choose_file(conn, "#backup-input", path)
  end

  # The file would go to the downloads. It stays in the page instead.
  defp back_up(conn) do
    conn
    |> evaluate("void (folio.giveFile = async (file) => { window.kept = file; return true; })")
    |> evaluate("folio.backUp()")
    |> wait_until("window.kept?.size > 0")
  end

  defp close_and_remove(conn) do
    conn
    |> evaluate("void folio.removeBook(folio.metas[0])")
    |> let_it_play()
    |> wait_until("folio.metas.length === 0")
  end

  # The one book on the shelf, once it has this many marked pages and a bookmark.
  defp with_notes(user, pages) do
    eventually(fn ->
      assert [book] = Folio.Library.list_books!()
      assert ^pages = length(Folio.Annotations.list_marks!(book.id, actor: user))
      assert [_] = Folio.Annotations.list_bookmarks!(book.id, actor: user)
      book
    end)
  end
end
