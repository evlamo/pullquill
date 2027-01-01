# How it works inside

For developers. Pullquill is a TypeScript and React app that builds to static files. It has no server side. Reading files, storage, drawing and video encoding all happen in the browser.

## From a file to a video

```
manuscript file
  -> src/text     opened, turned into paragraphs, chapters and one long string
  -> src/store    a marked line is saved as a start and end position in that string
  -> src/scene    the words are read back from the book, split into cards and rows
  -> src/looks    one of seven looks decides colors, shapes and motion
  -> src/render   the same drawing code makes the preview, the PNG and the video frames
  -> src/kit      names, captions, dates, ZIP and the download
```

| Folder | What is in it |
|---|---|
| `src/text` | Reading Word, EPUB, Markdown and text. Chapters, sentences, quotation marks, matching pasted lines, suggestions |
| `src/scene` | Which words go on which card, for how long, which are stressed, and how rows are set |
| `src/looks` | The seven looks, their colors and fonts |
| `src/render` | Drawing, the video encoder and the worker it runs in |
| `src/store` | State, undo, the browser database and backups |
| `src/kit` | Filling a set, reasons a post can't be made, captions, file names, exports and the job queue |
| `src/ui` | Screens and shared parts |
| `src/samples` | The two public domain chapters and their covers |
| `scripts` | Build steps, and tools that take pictures of the app |
| `lab` | A page the browser tests use to measure drawings. It is not part of the built app |
| `tests` | Unit tests, browser tests and what they test with: two public domain novels and a backup from version 1.0 |

## The words

A line marked in the book holds a start and an end position. `showLine` in `src/text/shown.ts` reads the words from the book every time they are needed. A copy of the words is kept too, to find the line again in a new edition and to show what was lost. It is also where an outer quotation mark is added, in the style the book itself uses.

Before a file is saved, `makePiece` in `src/render/make.ts` asks the finished layout which words it placed (`placedWords`) and compares them with what the book says. Any difference throws an error and no file is written. This check runs for every piece with a line in it, so a layout bug can stop a download but can't put wrong words in one.

Tropes, hooks and retyped lines have no place in the book, and the app never calls them exact.

## Late lines

`src/text/book.ts` counts the letters of the story chapters, leaving out front and back matter. A line that starts past three quarters (`LATE_FROM`) is late, but only when the file is known to be the whole book. `guessScope` takes four or more story chapters, or more than 25,000 words, to mean a whole book. The author can correct it.

It is a position check and nothing more. It doesn't understand the story.

## Cards, rows and time

`src/scene/words.ts` splits text into words and scores each possible place to stop. `src/scene/grammar.ts` holds what small words do in a sentence, such as which ones should not end a card. Cards, rows and stress all ask that one file, so they agree on what belongs together.

`compose` in `src/scene/compose.ts` builds a scene, which is a plain description of cards with no drawing in it. The time a card stays up comes from its number of words.

Breaks belong to one piece. Stressed words belong to the line, so every piece made from it shows the same ones. Both are kept until the words themselves change.

## Drawing

`src/render/draw.ts` draws the state of a scene at a given millisecond. It uses no clock and no random numbers apart from a fixed seed, so the same time always gives the same picture. The preview and the file both call it, which is why they match.

Each look is one file that exports a `LookDef` (see `src/looks/kit.ts`): a palette, a function that paints the ground, a function that paints the words, and timing for how phrases arrive. `src/looks/index.ts` lists them.

## Video

`src/render/encode.ts` draws 30 frames a second to a canvas and encodes them with WebCodecs at 8 Mbit/s. [Mediabunny](https://mediabunny.dev/) writes the container. The choice of format is made when the app opens:

1. MP4 with H.264, if the browser can encode it
2. otherwise WebM with VP9
3. otherwise no video, and the app says so

Encoding runs in a worker. If a worker can't do it, it runs on the page. The finished file is opened again and its size, number of frames and length are checked before it is offered.

One worker is started for each video and closed afterwards, so memory doesn't grow over a long set.

## Storage

Everything is in an IndexedDB database called `pullquill`, through [idb](https://github.com/jakearchibald/idb). Manuscripts and covers are kept apart from the document that can be undone, which holds series, books, lines and pieces. Changes to that document go through `src/store/store.ts`. `commit()` saves a change and keeps up to 100 steps to undo, until a reload or a change in a second tab. `note()` saves what is no step to undo, such as a download or a book that was opened. `commitWhole()` is for a new edition and a restored backup: everything is stored first, in one transaction, and only then shown, so it is whole or did not happen. A manuscript or cover of a new book that fails to store is kept in memory and tried again with the next change, and the warning stays until it is stored.

Each manuscript is stored under its book and a number. One function, `nextEdition()`, gives out the numbers, and a number that is in storage, in memory or in a step to undo is never given to another text. The write itself checks this once more, in case a second tab was quicker. Manuscripts and covers that no book points to stay in storage, so that Undo finds them. They are removed when Pullquill is next opened and no other tab has it open.

A change is handed to the browser at once when no other tab is open, so closing the tab does not lose it. With a second tab, `save()` first looks up what that tab stored. If the tab is closed in that moment, or while a manuscript or cover is still being written, the page has the browser ask first. Browsers on phones may not ask.

Several tabs stay in step with a `BroadcastChannel`, settings included. A backup reads the settings from the database, so it has the newest ones.

A backup is a ZIP with `backup.json`, one JSON file for each manuscript and the cover pictures. `src/store/read.ts` reads it: each file is compared with its checksum in the ZIP (`src/text/crc.ts`), and each field of `backup.json` has to be what it should be, or the whole file is refused with the reason. Nothing is cut. Fields it doesn't know are left out. `src/store/backup.ts` then works out what would change, asks, and writes. Records keep their ids, so a book that is already on the shelf goes back to the copy in the backup, after a question if the two differ in any record, the manuscript, the cover or the order. Other books are left alone, apart from the series they share with a book in the backup, which is part of the question. A book that is here stays as it is, with its series and the settings, when its manuscript is damaged in the backup, or was not in it and is here. Otherwise the backup's settings replace the current ones, and the question names each one that differs.

## Hosting

The build in `dist/` is plain files, and any static host can serve it from any folder. Every address in it is relative (`base: './'` in `vite.config.ts`, and `src/asset.ts` for files from `public/`). Screens live after the `#` in the address, such as `#/shelf`, so a reload never asks the host for a page it doesn't have.

The build adds a Content Security Policy to the page. It lets the page load its own files and nothing else, so the browser refuses requests from the page to any other address. The page's rules do not bind a worker. Pullquill's own two, the one that makes video and the one for use without internet, ask for no other address. The development server leaves the policy out.

`npm run preview` serves `dist/` under `/pullquill/` to try the build.

The browser keeps saved work per origin, not per folder. Two apps on the same domain could read each other's data, so host your copy on a domain where you trust the other pages.

## Offline

`scripts/build-sw.ts` runs after the Vite build and writes `sw.js`, a service worker that lists every built file. The cache is named after a hash of those files. A new version waits until no file is being made, and the person presses **Use it now**.

The same script stops the build if the first load is over 350 KB compressed, not counting fonts.

## Tests

The unit tests in `tests/unit` cover reading files, matching, quotation marks, layout, captions and backups. The browser tests in `tests/e2e` run in Chromium only:

- `journey.spec.ts` runs at computer and phone size
- `computer.spec.ts` and `phone.spec.ts` cover what differs between them
- `keep.spec.ts` covers what must never be lost: manuscripts, backups, the storage warning and the late question
- `says.spec.ts` checks that the app says what it knows, such as captions that repeat and lines that were not read
- `drawing.spec.ts` uses the `lab` page to check that no look cuts, covers or shrinks words, that they stay readable on every background, and that one wrong letter stops every kind of file

Safari and Firefox are not covered by these tests. [CONTRIBUTING.md](../CONTRIBUTING.md) has the commands.

## Known weak spots

- The line suggestions use a word pattern and miss a lot.
- Who speaks in a conversation is guessed by alternating sides.
- Captions, moods and the late check know nothing about meaning.
- Text and labels are in English only.
