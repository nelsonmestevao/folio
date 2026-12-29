# Dictionaries beside the book

Approved on 2026-12-29. This is the first of five parts brought over from
`proclus381/folio`. The others are reading fixes, typesetting, the catalogue and
the shelf. Each gets its own design.

## Why

A reader who meets an unknown word should find it without leaving the book. The
original has this. Folio needs it with its own server, shared books and strict
Content-Security-Policy.

## What a reader gets

- **Look up** in the bar beside selected words. The dictionary slides in under the
  book, open at the entry, even from an inflected form.
- Its pages turn and zoom, and words in it can be looked up. A tap on the book puts
  the dictionary away.
- Folio guesses the language from the text around the word. If several dictionaries
  fit, it asks once and remembers the choice in the browser.
- **Dictionaries**, a button of its own: type a word, see which dictionaries there
  are, or search the whole text of one that lies there alone.
- On a phone the dictionary comes in above or below the page, whichever is nearer
  to the word.

## Rules

- Dictionaries are shared, like books. Anyone may use one that the server has.
- Only a signed-in person may add one. They see its size first.
- The server downloads it once, in the background, and only from the original's
  list. A request names a dictionary by its id, never by an address.
- The browser keeps a copy of what it used.
- The page still loads only from our own server.

## Not in this part

Notes in dictionaries, dictionaries on the shelf, and adding your own dictionary.

## Approaches

1. **The server keeps them (picked).** Costs disk, up to 1.1 GB for all 415. Works
   when the original's site is gone, and keeps the security rule as it is.
2. **Each browser fetches them from the original's site.** No disk, but readers
   contact a stranger's site and the security rule must be loosened.

## Left to the builder

How files are stored and checked, how progress is shown, and how much of the
original's code is ported as it is.
