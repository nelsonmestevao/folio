# Design

How Folio looks and behaves. Follow it for every change to the interface, and change it here when the look changes.

## The idea

The books are the interface. A canvas draws the shelf and the open book, and everything else stays small, quiet and out of the way. Show a choice as a picture of the thing itself, not as a word about it: the pens in the tray, the lights, the papers, the covers.

## Colour

Use the tokens in `assets/css/engine.css`, never a new colour.

| Token | Use |
| --- | --- |
| `--bg` | The wall behind the books |
| `--fg` | Text, icons, and the outline of what is chosen |
| `--panel` | Panels, popovers and bars |
| `--raised` | What lies on a panel, like the chosen tab |
| `--fill`, `--fill2` | A quiet fill, and a stronger one |
| `--text2` | Quiet text |
| `--rest` | The fine edge and short shadow under the bars and tray |
| `--lift` | The deeper shadow under a panel, popover or message |
| `--flag` | Bookmarks in the menus and panels, and buttons that delete |

- The bookmarks that stick out of a book have the colour of its binding, on the shelf and while it is open.
- `--bg` and `--fg` change with the wall that the reader picks and with the light in the room. `app/engine/palette.ts` sets them.
- The other tokens follow from those two, or change with `data-theme` and `data-night` on the body. Check a change on the light wall, on the black one and at night.

## Type

- The interface uses the system's font, `--ui`, at 16px.
- `--serif` is only for the title of a book and for its text. The canvas draws the large titles over the shelf.
- A panel's title is 20px, a section's title 15px and quiet text 14px. Titles are semibold.
- Numbers that change in place are tabular.

## Shapes

- The buttons in the bar are 46px high with round ends. A button with words, `.btn`, is 44px high with a radius of 14px. `.main` is the one main action, and `.red` deletes.
- Icons are drawn with one line in the colour of the text, on a grid of 24 by 24. They come from `app/components/icon.tsx`. Use one only for a sign that everyone knows.
- Every button without words has a name for screen readers, and a title that shows on hover.
- What is chosen has an outline in `--fg`, a chosen tab lies on `--raised`, and a chosen pen stands up in the tray. Never show a choice by colour alone.

## Panels, popovers and dialogs

- **A panel** (`panel.tsx`) holds what belongs to a book, a shelf or the settings. It is 392px wide, slides in from the side of its button, and leaves only a small margin on a phone.
- **A popover** (`popover.tsx`) holds a few quick choices. It opens beside its button and stays 10px from the edge of the screen. One is open at a time.
- **A dialog** (`sheet.tsx`) is for what needs all the attention: adding files, and the question before a backup's books are shared.
- **Deleting asks first,** in the same place (`confirm.tsx`). The red button names what goes, and the focus starts on the button that keeps it.
- A field saves when you leave it. There is no button for saving.

## On the shelf

- On phones, keep the shelf name and account at the top. Books, Arrange, Add and More sit at the bottom with a word under each picture. More holds Light and room and Settings.
- Below the selected cover, show Read and About. When you return to a book, show Continue with the printed page number, or Continue reading if space is short. Tapping the cover still opens it.
- About shows the file length and the percentage read separately. If the contents and marks have loaded and both are empty, go straight to the book’s settings.
- On an empty shelf, say who can see the books and notes. Offer sign-in to guests, and file and folder choices to people who can add books.
- Search books and the slash key focus the same field. Arrow keys choose a result. Enter and Open read it. Clicking its title shows the cover on the shelf.
- A search can be cleared in one tap. If nothing matches, show what was typed and a way back to all books.
- While choosing several books, keep the filter and the number of matches in view. Say how many books you can select. Before deletion, list the chosen books and say who loses them.
- Show the shelf for loose files before adding them. Picking another shelf applies to the whole batch. A folder keeps its own shelf and sections. Ask before leaving out files that are still waiting for a decision.

## Toasts

- A toast (`toast.tsx`) says what just happened, in a sentence or two that wrap, so all of it can be read. Only the name beside a progress line is cut short. There is one at a time, and it never takes the focus.
- It stays for about two seconds. An error stays longer, so there is time to read it, and "Loading" stays until the book is there.
- It can show progress, and offer one action, such as "Sign in".
- When something must be done, don't use a toast: say it in the panel.

## While reading

- On a phone, More holds Settings and the account. Keep the warning for unsaved notes on the button. Label the page number in the tray.
- Name each tab in words. Keep All books beside the tabs. When there are no notes, say how to make one or sign in. Say when notes are still loading or unavailable.
- The room starts with large pictures of the lights. When one is on, make the pictures smaller and name its controls. Leave room to see the light on the book.
- Turn to a page only when the whole entry matches. Say how to correct it beside the field. A PDF page number in brackets works even when the printed number is different.
- While sliding or typing, show the page, its chapter and any bookmark. Let go of the slider or press Enter to turn there.
- The bar and the tray fade after about three seconds, and come back when the reader needs them. They stay while a panel or a popover is open, or the pointer is on them.
- They make room at once when a stroke begins.
- Small boxes follow five rules:
  1. One is open at a time. Opening another closes it and keeps its work. Opening a note closes the contents.
  2. It stands beside what opened it. It never covers those words, and never lies under a panel.
  3. It has at most six controls. The rest wait behind a button with a name, in the same box. Only a tool's settings may show more.
  4. A tap outside closes it and does nothing else. No page turns, and the tool in hand leaves no mark. Escape goes back one step, and then closes it.
  5. A question takes the place of the controls. A toast never asks.
- While a note is typed they stay away. The page comes closer and the controls stand beside the note.
- Page turns, typing and post-its make a sound only when Book sounds is on in Settings. This choice stays in the browser.

## The tray and its tools

- Read comes first: no tool in hand, so a tap or a swipe turns the page. Select comes next, and then the tools that write.
- A tap takes a tool up, and a second tap opens its settings. Holding it does so at once. Read or Escape puts it away.
- A narrow screen has room for six: Read, Select, the highlighter, the Underliner, the tool used last, and More tools with the rest.

## Selecting words

- Drag over words with a mouse to select them. A mouse still turns the page from blank paper and the edges, but a word at the edge comes first.
- With a finger, hold a word first, because a swipe turns the page. Then drag on, or let go and tap the last word.
- Select does it at once for a mouse, a finger or a pen, and turns no page. Drag over words, or tap the first and the last one. It works without an account.
- A finger covers the word it is on, so show that word above it.
- The bar beside the words says in words what it can do to them: Highlight, Underline, Add Post-it and Look up. Copy and Find are icons. On a phone it stands low, over the tray. There Look up is an icon, and Copy and Find are behind More.

## Dictionaries

- A dictionary is a book too, and looks like one. Look up brings it in from the side of the page's outer edge, open at the word. The book moves over just far enough and stays on top. On a phone held upright the dictionary comes above or below, whichever is nearer to the word.
- A tap on the book puts it away, and turns no page. Escape and the × do the same.
- Folio guesses the language from the words around. It asks only when several dictionaries fit or none is here, and only once for each language. The question takes the place of the buttons beside the word, and offers at most four.
- A dictionary that the server doesn't have says how large it is, and that it is added for everyone. A ring shows how far it is, and it opens by itself at the word.
- A word that is held in the dictionary leads on to that one, and Back returns. If the dictionary doesn't have it, say so.
- The Dictionaries button opens a panel with every one of them, those that are here first, and a field for a word. On a phone it is in More, and over a book Look up leads there.
- With no book open, a dictionary has the desk to itself and can be searched like a book.
- Press D with a word selected to look it up.

## Underlined words

- The Underliner draws a line under the words you drag along, or under the one word you tap. It has the highlighter’s six colours. On blank paper it does nothing, and on a scan without words it says why.
- A line stands alone until it gets a note. After you draw one, a small bar waits beside it: Add Post-it, Colour and Remove. It never takes the focus, and the next line can start at once.
- A Post-it made from a line has the line’s colour. Tap a line to open its note. A line without one shows its bar.
- The line stays when its note is deleted, and the question says so. Remove or the eraser takes a line away, and Remove offers Undo.

## Typed notes

- The typewriter writes on blank paper, including gaps in the print. Point to see the caret. Over print it finds the nearest space. Drag a note to see how its words fit. If there is no room for all of them, the note stays where it was.
- Type to the edge of the blank space. Press Shift+Enter to start a new line sooner. When a note moves to a wider space, the words spread out again and the breaks you made stay put.
- Select words in the book and choose Add Post-it. The words in the book get an underline in the Post-it’s colour. Moving, resizing or folding it leaves the underline in place.
- Choose the typewriter (Courier Prime) or handwriting (Caveat), from 5 to 18 points. Notes start at 7 points on the page and 9 on a post-it. Inside a note, underlines follow the ink in black, blue, red or green. Post-its use the highlighter’s six colours. Each tool remembers its own ink.
- Type and select words directly on the paper. One row of buttons (`note-controls.tsx`) stays clear of the note while there is room beside, over or under it: Colour, Letters, Resize, Fold, Delete and Done. A phone keeps Resize and Fold behind More.
- Colour, Letters, More and the bin open in the place of the row, with a way back. A colour you pick brings the row back. Letters stays open while you try things.
- With a tool in hand, a tap on a Post-it or its line opens the note. A stroke there still writes.
- Drag the diagonal arrow to resize a Post-it. It grows to fit its words. Drag the Post-it itself to move it.
- Press T to place a note. Tab finds the next blank space, the arrows move the caret and Enter starts the note. N opens the next note in view. Use Ctrl or Command with B, I or U for bold, italic or underline. These styles can be combined on selected words or the whole note.
- Press S to select a word. Left and right move by a word. Hold Shift to extend the selection. Enter adds a Post-it, H highlights the words and U underlines them.
- What can be dragged also moves with the arrow keys.
- A folded post-it is a small tab in its colour. A tap opens it.
- The eraser rubs out ink, lines without a note and words typed on the page. It leaves Post-its and their lines alone: the bin deletes them.
- The bin asks in the place of the controls. The question shows the note's first words, and the focus starts on Keep note. After that, a toast offers Undo until something else is done.

## Touch and small screens

- What you tap is at least 44px each way on a touch screen. Make the area larger with `::before` or `::after`, not the button. `test/e2e/touch_test.exs` checks it.
- Hover effects go inside `@media (hover: hover)`. Nothing may show only on hover.
- Below 640px the bar is tighter. Keep clear of the notch and the home bar with `--t`, `--b`, `--l` and `--r`.
- With `prefers-reduced-motion`, things change at once and don't slide.

## Focus and keys

- What opens takes the focus. When it closes, the focus goes back to the button that opened it.
- Tab goes round inside a popover. Menus, tabs and groups of choices use the arrow keys.
- Escape leaves a field first, and closes what is open the next time.
- Shortcuts work on the whole window. A dialog keeps all keys for itself, and a field or a menu keeps all but Escape: `app/engine/keys.ts` has the rules.
- Everything works with the keyboard, and the focus always shows.
- The pages are pictures on a canvas. `page-text.tsx` holds the words of the open ones as real text, out of sight, for screen readers. It says the page numbers once the pages lie still, and it says when a page has no words.

## Words

- Short, plain and in sentence case: "Sign in to add books", "Your notes are still on their way".
- Say what happened and what to do next, never a code: "Your books could not be loaded."
- Use the words of a library: book, shelf, section, page, bookmark, note. Not "document", "item" or "annotation".
- A button says what it does: "Sign in", not "OK".
