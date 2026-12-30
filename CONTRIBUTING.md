# Contributing

Bug reports, fixes and reports from real authors are all welcome. The most useful thing right now is a manuscript that doesn't open well, described without sharing the manuscript itself.

## Reporting a problem

[Open an issue](https://github.com/evlamo/pullquill/issues) with the browser and version, computer or phone, what you pressed, and the exact message. Issues are public, so don't attach a manuscript or a backup. A short made up text that shows the same problem works best.

For a security problem, follow [SECURITY.md](SECURITY.md) instead.

## Setting up

You need [Node.js](https://nodejs.org/) 22.18 or newer.

```sh
git clone https://github.com/evlamo/pullquill.git
cd pullquill
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app with live reload and prints its address |
| `npm run build` | Checks types and writes the static site to `dist/` |
| `npm run preview` | Serves the built site at `http://localhost:4352/pullquill/`, the way a static host would. Run the build first |
| `npm test` | Unit tests |
| `npm run e2e` | Builds, then runs the browser tests |
| `npm run check` | Both sets of tests |
| `npm run typecheck` | Checks types only |
| `npm run home` | Makes the front page's film and pictures again. Run it after changing a look |

The browser tests need Chromium once:

```sh
npx playwright install chromium
```

They run one at a time and take a while. Run the unit tests as you work and the browser tests before you open a pull request.

To see a change to a look, `node scripts/sheets.ts` draws samples of every look into `shots/`, which Git ignores.

[How it works inside](docs/how-it-works.md) explains the folders and the path from a file to a video.

## Rules worth knowing before a change

- **The book is never edited, and its words are never copied.** A line holds positions, and the words are read from the book. The check in `src/render/make.ts` that compares the drawing with the book must stay on every path to a file.
- **Nothing leaves the browser.** No analytics, no remote fonts, no calls to other servers. A feature that needs one doesn't fit here.
- **The preview and the file use the same drawing code.** Don't add a clock or a random number to it.
- **Grammar lives in one place,** `src/scene/grammar.ts`. Card ends, rows and stress all ask there.
- **Work is never lost silently.** Every change can be undone, old backups must still open, and a failure says what happened.
- **Short windows count.** A laptop at 200% zoom is 640 × 400, and at least 160 pixels of the book has to show there.
- **Everything works with a keyboard** and has a name for screen readers.

## Pull requests

Keep each one to a single change, and say what you saw before and after. Add a test that fails without your fix. If you change how a look draws, include a picture.

If you add a package, a font or a text, its license has to allow it to be shared. Sample books must be in the public domain.

Interface text and docs use plain words and no em dashes. Don't claim something was tested unless it was.

By contributing you agree that your work is released under the MIT license.
