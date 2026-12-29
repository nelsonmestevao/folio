# Data model

What Folio keeps, where it keeps it, and who may do what with it.

## Where things are

| Place | What is there |
| --- | --- |
| **Postgres** | Books, people, sessions, marks and bookmarks, and which dictionaries the server has |
| **The server's disk** (`STORAGE_PATH`) | The files of each book: PDF, cover, source text and line map. The files of each dictionary: its words and its volumes |
| **The browser's `localStorage`** | How things look, your shelves, your place in each book, and which dictionaries you chose |
| **The browser's IndexedDB** | Notes that the server does not have yet, pages that were drawn before, and the parts of dictionaries that you opened |

What is in the browser stays in that browser. The server never sees it, except the
notes that wait to be sent.

## Resources

```mermaid
erDiagram
    User ||--o{ UserIdentity : "signs in with"
    User ||--o{ Book : uploads
    User ||--o{ Mark : draws
    User ||--o{ Bookmark : sets
    Book ||--o{ Mark : "has, by page"
    Book ||--o{ Bookmark : "has, by page"
    Book ||--o{ BookVersion : "had before"
    Book ||--o{ Attachment : has
    Attachment }o--|| Blob : "points to"
```

| Resource | What it is |
| --- | --- |
| `Folio.Library.Book` | A book on the shared shelf: its title, author, pages, contents, first look, and how it was typeset |
| `Folio.Library.Book.Version` | What a change to a book changed, and who made it |
| `Folio.Storage.Attachment` | Says which file of a book a blob is: `pdf`, `cover`, `source` or `map` |
| `Folio.Storage.Blob` | A file on the disk: its random name, size and checksum |
| `Folio.Annotations.Mark` | All that one person drew and typed on one page of a book |
| `Folio.Annotations.Bookmark` | A page that one person marked, with a name if they gave it one |
| `Folio.Dictionaries.Dictionary` | A dictionary that the server has or is fetching, its edition, and how far it is |
| `Folio.Accounts.User` | A person: email, name and picture, as Google gave them |
| `Folio.Accounts.UserIdentity` | The Google account that belongs to a person |
| `Folio.Accounts.Token` | A session, so that it can be ended |

## Who may do what

Ash policies enforce this on the server. The page only hides what would be refused.

| | Not signed in | Signed in | The one who added the book |
| --- | --- | --- | --- |
| Read a book and its files | yes | yes | yes |
| Add a book | no | yes | yes |
| Rename a book, or take it off the shelf | no | no | yes |
| Read a book's old versions | no | no | yes |
| Read and change marks and bookmarks | no | only their own | only their own |
| Read a dictionary | yes | yes | yes |
| Add a dictionary, for everyone | no | yes | yes |
| Read a person's details | no | only their own | only their own |

Someone with the password of `/sysadmin` sees books and people there, but no notes.
Someone who can read the database can read the notes too: they are not encrypted.

## Good to know

- **One file, one book.** `fingerprint` is the hash of the file. Someone who adds a
  file that is on the shelf already gets the book that is there.
- **Removing a book archives it.** Nobody can reach it or its notes any more, but
  its row, its notes and its files stay. The same file can be added again, as a new
  book.
- **Bookmarks have a page number, not a spread.** Which pages lie side by side
  depends on how the leaves are laid, and that is up to the browser.
- **Marks have a version.** A save names the version it was based on. If the page
  has changed since, the browser gets the newer strokes, joins both, and tries
  again. `reconcile` in `app/lib/marks.ts` has the rule.
- **A typed note is a stroke too,** with `type` as its tool: its words, its ink and
  the box it stands in. A Post-it has a `paper` colour. Its `anchor` keeps the
  selected lines, each with a page offset, a box and a direction. The underline
  takes its colour from the Post-it. Older Post-its have no anchor. An app from before typed
  notes would drop them, so a save has to say `knows_typed` to change a page that
  has some.
- **A line under words is a stroke with `under` as its tool.** It has a colour and the
  same `anchor` as a Post-it, and no note. When it gets a note, the Post-it takes its
  place and keeps the `anchor`. When that note is deleted, the line comes back. A save
  has to say `knows_lines` to change a page that has some, for the same reason.
- **There is a limit to strokes:** 100 MB for each person in each book.
- **A book's files never change,** so browsers may keep them for a year.
- **A dictionary comes from one place only.** `Folio.Dictionaries.Listing` asks the
  site of the dictionaries for its list, and only what is in there can be added. A job
  (`Folio.Dictionaries.Fetch`) downloads the files and checks their size. After four
  failed tries it is marked as failed, and somebody can add it again.
- **An added dictionary stays.** It can't be removed in the interface, and a newer
  edition isn't fetched.

## When a person has to go

Nothing in Folio deletes a person. The database refuses it too, as long as the person
has added a book, even one that is off the shelf, or changed one: `books.uploader_id`
and `books_versions.user_id` point to them. Decide first who gets the books. Then, in
the database:

```sql
BEGIN;
UPDATE books SET uploader_id = 'new owner' WHERE uploader_id = 'the person';
UPDATE books_versions SET user_id = NULL WHERE user_id = 'the person';
DELETE FROM tokens WHERE subject = 'user?id=the person';
DELETE FROM users WHERE id = 'the person';
COMMIT;
```

Both are ids from `users`. The last step also deletes the person's marks, bookmarks
and Google account. Their id stays in `books_versions.changes`, without a name.

If the books have to go too, take them down first (README.md, "Taking a book down").
They still need an owner: their rows stay.

## In the browser

| Where | Name | What |
| --- | --- | --- |
| `localStorage` | `folio.book.<id>` | One book: your place, its shelf and order, your paper and look for it, and what was measured on its pages |
| `localStorage` | other `folio.*` | Settings: the light, the paper, the binding, the tools, the names of your shelves |
| IndexedDB | `folio-notes` | Marks and bookmarks that wait to be sent |
| IndexedDB | `folio-pages`, `folio-text` | Drawn pages and their text. They can be made again |

Clearing the site's data loses your settings, your place in each book, and notes
that have not been sent.
