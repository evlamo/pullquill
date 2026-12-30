# Changelog

What changed in Pullquill, newest first.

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
