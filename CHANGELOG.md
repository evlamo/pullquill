# Changelog

What changed in Pullquill, newest first.

## 1.1.2, December 30, 2026

This version is about not losing work and not posting a spoiler by accident. Work saved by earlier versions, and their backups, open as before.

### Fixed

- One missing or damaged manuscript no longer stops a whole backup from being restored. The other books come back, and a note names the one that is not whole. If that book is already on your shelf, it stays as it is, with its look and its series, and your settings stay too.
- A backup with a card split by hand, or with a break moved or removed, can be restored. Before, it was refused. Backups made by version 1.1.1 with such a break can be restored too.
- If the browser no longer has a manuscript when a backup is made, that is said at once and again when you restore. Such a backup never takes the place of a book that has its manuscript here.
- Captions, lines and settings come back from a backup as long as they were. Before, long ones lost their end without a word.
- A restore is stored in one step. If the browser has no room or refuses, nothing is changed and the page says why. Before, a part of it could be stored and another part lost.
- A manuscript or cover that changed inside the backup file, by even one letter, is found by its checksum and never takes the place of a good one. A cover that can't be drawn doesn't either. If the list of records in the file is damaged or holds something of the wrong kind, the whole file is refused.
- **Undo** always finds the manuscript that was there. Before, a new edition after an Undo or a restore could take the place of another one in storage.
- A Word or EPUB file that is damaged inside is refused. Before, it could open with changed words.
- **Undo** after deleting a book brings back its manuscript and cover, also when a second tab is open or the tab is closed right after. If a second tab is open and something is still being saved, the browser asks before the tab closes. The files of a deleted book, and older editions, stay in this browser until Pullquill is opened again with no other tab open. **Delete everything** removes them at once.
- The warning about full storage stays until the text that did not fit is stored. If a manuscript was never stored, you are told at the next start which book it is.
- A late line is still asked about after you retype it, paste it in your own words, bring in a new edition, or add a book to its series.
- The ZIP of a set holds the posts as they are on the screen. Before, a post changed or removed while the files were being made went in as it was.
- A post says **saved** only after its file was handed over, and only while a file made now would look the same: words, look, cover, names and credit. Posts saved with version 1.1.1 or before have no note of what was drawn, so they don't say it until you save them again.
- Settings changed in two tabs no longer undo each other, and a backup holds the newest ones from any tab.
- Marking a suggested line no longer scrolls the list of suggestions away.
- A Word file with tracked changes says that it was read as if you had accepted them all. The note was written before but never shown.

### Changed

- Restoring a backup asks first when a book on your shelf is not the same as in the backup, and says so when its manuscript is a different one. It also names each setting and each order of books that would change, as it is here and as it is in the backup. The note afterwards has **Undo**, which brings back all of it, settings too.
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
