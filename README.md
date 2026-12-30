# Pullquill

Pullquill turns lines you pick from your own novel into videos, carousels and graphics, all in one look, inside your browser.

You open the whole manuscript. You mark a line, and it plays as a finished video beside the page. Mark a few more, press **Fill my set**, and you have up to twelve posts with captions, in order, ready to download.

![The Lines screen with Jane Eyre open. A marked line is highlighted on the page, and beside it the same line plays as a video.](docs/images/lines.jpg)

- The words come straight from your book. They are compared with it again before a file is saved, and one different letter stops the save.
- With the whole book open, lines from the last quarter are flagged, because those are the ones most likely to spoil the ending.
- There is no watermark, no account and no price. A small credit to Pullquill is there if you want to add it, and it is off unless you do.
- Your manuscript stays on your device. Once the page has loaded, Pullquill works with the internet off.
- No AI reads your book, picks your words or makes your pictures. AI tools did help write the program code.
- The code is open source under the MIT license.

No real authors have used it yet. It has only been tested by software and by its makers. If something goes wrong with your book, please [open an issue](https://github.com/evlamo/pullquill/issues).

## Who it is for

Novelists who want to post quotes from their own book without learning a design program, and without handing the manuscript to anybody. It suits one book or a series of up to nine.

It makes quote posts, conversations, trope lists and series posts. It does not make covers, voices, music or stock photo scenes, and it never posts for you.

## Who should use something else

Several good tools do things Pullquill can't. We opened each of these pages on December 29, 2026. Prices and features change, so check the page before you decide.

| Use this | If you want | What its page said that day |
|---|---|---|
| [HookAlly](https://hookally.com/videos/book-quotes) | Many more templates, or wide video as well as tall. You paste a quote and pick a template. | Quote videos are made on your device. You can preview without an account and need a free one to export. The [free plan](https://hookally.com/pricing) puts a HookAlly watermark on videos. Paid plans remove it, from $15 a month, or $10 a month paid yearly. |
| [VoiceBookify](https://voicebookify.com/book-trailer-maker) | A trailer with a voice. You bring a cover, an audio clip and the lines of the script. | Free, with no sign-up and no watermark. Made in the browser in tall, square and wide sizes, up to 57.5 seconds of audio and a 2.5 second end card. |
| [Canva](https://www.canva.com/pricing/) | Full control of the design, photos, and one tool for everything from bookmarks to banners. | A free plan, and Pro at US$18 a month for one person. |
| [Book Brush](https://bookbrush.com/pricing/) | 3D book mockups, stock photos and cover tools made for authors. | Yearly plans at $149 and $246. The Trailer Creator is only in the $246 plan. |

Pullquill is the better fit when you want to work from the whole book, keep the words exact, be warned about late lines, and get a matching set without a mark on it.

## Quick start

### In a browser, nothing to install

The web version is at <https://evlamo.github.io/pullquill/>. A current Chrome, Edge or Safari on a computer is the best place to start.

1. Press **Try it with Jane Eyre** to look around with a public domain chapter, or **Open a chapter** to choose your own file. A whole book works too.
2. Drag across a line you love. On a phone, tap its first word, then its last. The line plays as a video.
3. Press **Download video**. On a phone, press **Get it** first. It lands in your downloads folder as an MP4, 1080 × 1920, without sound.

The [walk-through](docs/walkthrough.md) goes from there to a full set.

### On your own computer

You only need this if you want to change the code or run your own copy. You need [Node.js](https://nodejs.org/) 22.18 or newer.

```sh
git clone https://github.com/evlamo/pullquill.git
cd pullquill
npm install
npm run dev
```

Open the address it prints. [CONTRIBUTING.md](CONTRIBUTING.md) has the build and the tests.

## How it fits into an author's week

Most of the work happens once per book.

**One sitting, when the book is nearly done.** Open the manuscript and mark ten or so lines. If early readers have already highlighted some, paste those in and Pullquill finds them in the text. Choose a look and add your cover.

**The same day or the next.** Go to **Set** and press **Fill my set**. Watch each post, change what you don't like, choose a first day and a rhythm such as **Every 2 days**, then download the lot as one ZIP. At that rhythm twelve posts last a little over three weeks.

**The weeks after.** Open `what-to-post.txt`, take the next file, add a sound in the app where you post, and paste its caption from `captions.txt`. You don't need Pullquill open for this.

**When the book changes.** Use **Replace with a new edition**. Your marks are kept, and any line whose words changed is listed so you can mark it again.

## What it opens and what it makes

It opens Word (`.docx`), EPUB, plain text, Markdown and pasted text, up to 50 MB. It does not open PDF, `.doc`, RTF, Pages, Kindle, Scrivener or Vellum project files, and it tells you what to export instead.

| Kind | Size | File |
|---|---|---|
| Video | 1080 × 1920, 30 frames a second, silent | MP4, or WebM where the browser can't make MP4 |
| Carousel | 1080 × 1350 or 1080 × 1920, 2 to 10 slides | PNG, zipped when saved on a computer |
| Graphic | 1080 × 1350, 1080 × 1080, 1080 × 1920 or 1200 × 628 | PNG |

There are seven looks:

| Look | Made for | What it does |
|---|---|---|
| Marked Page | Any genre | A marker sweeps along the words at reading speed |
| Meet Cute | Contemporary romance and comedy | Phrases drop in with one small bounce |
| Slow Burn | Historical and dark romance | Words warm from ember to light |
| Thorn | Fantasy and romantasy | Briars grow around the words |
| Cold Open | Thriller and suspense | Hard cuts, one phrase at a time |
| Porch Light | Cozy mystery and small town | A window lights for each phrase |
| Far Signal | Science fiction | Letters arrive like a message |

Every setting is in the [reference](docs/reference.md).

## Limits

- Videos have no sound. Add it in the app where you post, and check that app's music rules for promotion.
- Backgrounds are drawn by code. You can't use your own photos, apart from the cover.
- A video can run 60 seconds at most, and a carousel can hold 10 slides.
- Right-to-left and Asian scripts are not supported.
- Some browsers can't make video at all. Pullquill checks when it opens and says so. Carousels and graphics still work there.
- The late line warning only knows where a line sits in the book. It can't tell what gives your ending away.
- **Show me some lines** is a simple word pattern. Expect to skip most of what it finds.
- Work is saved in one browser on one device. Nothing is copied anywhere else, so make a backup.

## Privacy

Pullquill has no server that receives your book. The page is a set of plain files, and everything after that happens in your browser. There are no accounts, statistics, tracking or cookies, and the page tells your browser to refuse any address but its own.

You can check this yourself. Load the page, turn off Wi-Fi, open your manuscript, mark a line and download the video. It all works.

Your manuscripts, marks and covers sit in this browser's storage. **Delete everything** in **Settings** removes them. The website that serves the page (GitHub Pages, for the web version) can see that your browser asked for the page, as any website can. It does not see your book.

A backup file contains your whole manuscript, so keep it private.

## Questions

**Can I use the results in paid ads?** Yes, for your own book. The lettering is under the SIL Open Font License 1.1, which allows it. The apps you post to have their own rules, mostly about music.

**Does it change my words?** No. It may break lines, join runs of spaces, stress a word with color or lettering, and add an outer quotation mark when you mark half a speech. The line tells you when a mark was added, and you can turn that off.

**Will it work on my phone?** Marking, editing and carousels do. Video depends on the phone's browser, and Pullquill tells you if yours can't.

**Can I plan posts for several books?** Yes. Each book has its own set. Books in a series share one look and can also have posts that show them together.

**What happens if I clear my browser data?** Your work goes with it. **Restore a backup** on the **Shelf** brings back whatever was in your last backup.

**Is the name a trademark?** We only did two quick searches for the name. That is not a legal check.

## Documentation

- [Walk-through](docs/walkthrough.md): from your manuscript to weeks of posts, no technical knowledge needed
- [Reference](docs/reference.md): every screen, setting, look, format and message
- [Troubleshooting](docs/troubleshooting.md): files that won't open, missing video, lost work
- [How it works inside](docs/how-it-works.md): for developers
- [Contributing](CONTRIBUTING.md), [security](SECURITY.md) and [changes](CHANGELOG.md)

## License

The code is under the MIT license, Copyright (c) 2026 Evan LaMontagne. The fonts are under the SIL Open Font License 1.1. Open source packages in the app keep their own licenses, which the build collects into `licenses.txt`. The sample chapters are from *Jane Eyre* and *Wuthering Heights*, both in the public domain.

What you make with Pullquill is yours.
