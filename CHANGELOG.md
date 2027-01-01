# Changelog

What changed in Pullquill, newest first.

## 1.1.2

Before updating from 1.1.1, back up and close other Pullquill tabs. An old tab can still overwrite settings or remove files needed for Undo.

### Fixed

- One missing or damaged manuscript no longer stops a whole backup from being restored. The other books come back, and a note names the one that is not whole. If that book is already on your shelf, it stays as it is, with its look and its series, and your settings stay too.
- A backup with a card split by hand, or with a break moved or removed, can be restored. Before, it was refused. Backups made by version 1.1.1 with such a break can be restored too.
- If the browser no longer has a manuscript when a backup is made, that is said at once and again when you restore. Such a backup never takes the place of a book that has its manuscript here.
- Captions, lines and settings come back from a backup as long as they were. Before, long ones lost their end without a word.
- A restore writes all its changes together or none. If work was already confined to this tab, check the note before closing it.
- Pullquill tries the finished backup before offering it. If something would not come back, the page and `READ-ME.txt` name it. New backups also tie each manuscript to its book and edition.
- A post left out of its set by a restore in 1.1.1 comes back at the end, with a note. **A line from each** keeps its place even before you mark any lines. After a move or deletion it uses the books still in the series. Its automatic caption now quotes the lines the post shows. A caption you wrote stays as you wrote it.
- Lines pasted together keep their order even if they arrive in the same millisecond. This can matter when a series post picks its first line.
- New editions no longer take the place of texts needed by **Undo**. When a book returns, Pullquill checks its files and names any it could not recover. A mark whose words no longer match shows its own words.
- Word and EPUB files with a bad text checksum are refused. A missing chapter file in the EPUB reading order is named. A chapter file can have a name without an extension. If the reading order or contents point to a page the EPUB does not list, check the warning for its name or code.
- The warning about full storage stays until the text that did not fit is stored. If a manuscript was never stored, you are told at the next start which book it is.
- A late line is still asked about after you retype it, paste it in your own words, bring in a new edition, or add a book to its series.
- Downloads check for edits before packing a set. An unreadable manuscript or cover stops the download. Repeated edits can stop it too.
- A post says **saved** only after its file was handed over, and only while a file made now would look the same: words, look, cover, names and credit. Posts saved with version 1.1.1 or before have no note of what was drawn, so they don't say it until you save them again.
- Changing one setting leaves the others alone. Backups read the stored shelf, including other tabs’ captions. An unreadable shelf no longer produces an empty safety copy.
- Marking a suggested line no longer scrolls the list of suggestions away.
- A Word file with tracked changes says that it was read as if you had accepted them all. The note was written before but never shown.

### Changed

- The update bar in 1.1.1 has no backup reminder. From 1.1.2 on, the bar asks you to write in one tab, back up and close other Pullquill tabs before updating.
- On the shelf, look under **Backup** for **Repairs on opening**. If the browser can read your books but cannot save a repair, you can still see the repaired shelf and back up now.
- The restore question shows the backup date when known, different manuscripts, settings and order. If another tab changes the shelf, Pullquill checks again. Use **Undo** before reloading or editing elsewhere.
- **Paste lines** says how many lines were not read when you paste over 200, and tells you if you close it while a line still waits for an answer.
- Notes after a download say what is known: your browser is saving the file, so check your downloads. On a phone, the note for a set says that it is a ZIP.
- The app and the docs recommend Chrome or Edge, because Safari is not tested. In Safari and other browsers built on WebKit, the Shelf and Settings say that saved work may be cleared after 7 days without a visit.
- The Set screen says how many different captions the posts have, marks the repeats, and points out a first day that has passed.
- A note by the download button says when a video, carousel or graphic does not name your book.
- **Replace with a new edition** is now called **Add chapters or a new edition**.
- The front page says at the top that Pullquill is free, with no account and no watermark. Links shared elsewhere have a title and a picture.

## 1.1.1, December 30, 2026

### Fixed

- When a pasted line stops inside a joined word, the comparison now shows the rest of the word that the book's version would add. Before, "half-an" could become "half-an-hour" without a word about it.
- A pasted line that leaves off the last words of a sentence is matched to that sentence more often. "I resumed my notice." offers "I resumed my notice of you." and no longer a different line that begins the same way.
- In Cold Open, the colored strip on the preview pictures runs all the way across.

### Changed

- The front page says which files open, and its rows of posts line up at any width.
- On a phone, the small preview in Pieces has an edge, so the large one no longer looks cut off behind it.
- The README is shorter and starts with what the tool does and how it is built.

## 1.1.0, December 29, 2026

The first public version. Pullquill was built as a paid tool and was never sold. It is now free and open source.

### Changed

- Every feature is open to everyone. Prices, checkout, unlock codes and the limit to one free chapter are gone.
- The credit to Pullquill is now optional and off unless you turn it on in **Settings**.
- A series can hold up to nine books. It was five.
- Pullquill is now a set of static files with no server.

### Fixed

- A pasted line that ends in a full stop is now found when the book has a comma or semicolon there and goes on. Before, it was often called "Not in your book", or a longer passage was offered.
- A backup can still be made when the browser blocks storage from the start.
- Data and program files, such as `.json` and `.csv`, are refused with a reason. They used to open as books.

### Kept

- Backups made with 1.0 still open. Unlock codes inside them are ignored.

## 1.0.0

The private version this project started from. It opened Word, EPUB, Markdown and text files, and made videos, carousels and graphics in seven looks, with sets of posts, captions and backups. It was not released.
