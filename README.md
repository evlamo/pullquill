# Pullquill

Mark a line in your own novel and get a finished video of it, ready to post. Mark a few more and Pullquill makes up to twelve matching videos, carousels and graphics, all in your browser.

**[Try it now](https://evlamo.github.io/pullquill/)** with a chapter of *Jane Eyre*. There is nothing to install and no account.

![The Lines screen with Jane Eyre open. A marked line is highlighted on the page, and beside it the same line plays as a video.](docs/images/lines.jpg)

## What is interesting inside

- **The words can't drift.** A marked line is saved as a start and an end position, and its words are read from the book each time they are drawn. Before a file is saved, the words in the finished layout are compared with the book, and one different letter stops the save.
- **The video is made on your device.** Each frame is drawn on a canvas and encoded with WebCodecs, in a worker where the browser allows it. The finished file is opened again and its size, frames and length are checked.
- **What you preview is what you get.** One drawing function takes a scene and a time in milliseconds. The preview, the pictures and the video frames all come from it.
- **Your book stays with you.** There is no server side. The browser refuses requests from the page to any other address, and the page keeps working with the internet off.
- **It warns about spoilers.** With the whole book open, lines from the last quarter are flagged before you post them. A late line you retype, or meet again in a new edition, is still asked about.

It is TypeScript and React, built to plain files. No AI reads your book, picks your words or makes your pictures. AI tools did help write the program code. [How it works inside](docs/how-it-works.md) has the rest.

**No real authors have used it yet.** It has only been tested by software and by its makers, and the browser tests run in Chromium only. Safari, Firefox and real phones are not tested. If something goes wrong with your book, please [open an issue](https://github.com/evlamo/pullquill/issues).

## Quick start

### In a browser

Open <https://evlamo.github.io/pullquill/>, best in a current Chrome or Edge on a computer.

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

## What it opens and what it makes

It makes quote posts, conversations, trope lists and series posts, each with a caption built only from what you typed and what is in your book. There is no watermark and no price. It does not make covers, voices, music or stock photo scenes, and it never posts for you.

It opens Word (`.docx`), EPUB, plain text, Markdown and pasted text, up to 50 MB. It does not open PDF, `.doc`, RTF, Pages, Kindle, Scrivener or Vellum project files, and it tells you what to export instead.

| Kind | Size | File |
|---|---|---|
| Video | 1080 × 1920, 30 frames a second, silent | MP4, or WebM where the browser can't make MP4 |
| Carousel | 1080 × 1350 or 1080 × 1920, 2 to 10 slides | PNG, zipped when saved on a computer |
| Graphic | 1080 × 1350, 1080 × 1080, 1080 × 1920 or 1200 × 628 | PNG |

There are seven looks, made for different genres. A series of up to nine books shares one. The [reference](docs/reference.md) lists the looks and every setting.

## Limits

- Videos have no sound. Add it in the app where you post, and check that app's music rules for promotion.
- Backgrounds are drawn by code. You can't use your own photos, apart from the cover.
- A video can run 60 seconds at most, and a carousel can hold 10 slides.
- Right-to-left and Asian scripts are not supported.
- Some browsers can't make video at all. Pullquill checks when it opens and says so. Carousels and graphics still work there.
- The late line warning only knows where a line sits in the book. It can't tell what gives your ending away.
- **Show me some lines** is a simple word pattern. Expect to skip most of what it finds.
- Exact only means the words match the file you opened. Lines you retype are marked as your wording.
- Work is saved in one browser on one device. Nothing is copied anywhere else, so make a backup.
- Safari, and nearly every browser on an iPhone or iPad, may clear that work by itself. [WebKit writes](https://webkit.org/tracking-prevention/) that it deletes what a site's scripts stored "after 7 days of no user interaction with the website". Sites on the home screen are exempt. We read that on December 30, 2026 and have not tried it. Back up after every sitting there.

## Privacy

No server receives your book. There are no accounts, statistics, tracking or cookies.

You can check this yourself. Load the page, turn off Wi-Fi, open your manuscript, mark a line and download the video. It all works.

Your manuscripts, marks and covers sit in this browser's storage. **Delete everything** in **Settings** removes them. If you delete a book or add a new edition, the old manuscript stays in storage for **Undo**, and so does the cover, until you next open Pullquill with no other tab open. The website that serves the page (GitHub Pages, for the web version) can see that your browser asked for the page, as any website can. It does not see your book.

A backup file contains your whole manuscript, so keep it private.

## Who should use something else

Several good tools do things Pullquill can't. We opened each of these pages on December 29, 2026. Prices and features change, so check the page before you decide.

| Use this | If you want | What its page said that day |
|---|---|---|
| [HookAlly](https://hookally.com/videos/book-quotes) | Many more templates, or wide video as well as tall. You paste a quote and pick a template. | Quote videos are made on your device. You can preview without an account and need a free one to export. The [free plan](https://hookally.com/pricing) puts a HookAlly watermark on videos. Paid plans remove it, from $15 a month, or $10 a month paid yearly. |
| [VoiceBookify](https://voicebookify.com/book-trailer-maker) | A trailer with a voice. You bring a cover, an audio clip and the lines of the script. | Free, with no sign-up and no watermark. Made in the browser in tall, square and wide sizes, up to 57.5 seconds of audio and a 2.5 second end card. |
| [Canva](https://www.canva.com/pricing/) | Full control of the design, photos, and one tool for everything from bookmarks to banners. | A free plan, and Pro at US$18 a month for one person. |
| [Book Brush](https://bookbrush.com/pricing/) | 3D book mockups, stock photos and cover tools made for authors. | Yearly plans at $149 and $246. The Trailer Creator is only in the $246 plan. |

Pullquill is the better fit when you want to work from the whole book, keep the words exact, be warned about late lines, and get a matching set without a mark on it.

## Questions

**Can I use the results in paid ads?** Yes, for your own book. The lettering is under the SIL Open Font License 1.1, which allows it. The apps you post to have their own rules, mostly about music.

**Does it change my words?** No. It may break lines, join runs of spaces, stress a word with color or lettering, and add an outer quotation mark when you mark half a speech. The line tells you when a mark was added, and you can turn that off.

**Will it work on my phone?** Marking, editing and carousels are made to. Video depends on the phone's browser, and Pullquill tells you if yours can't.

## Documentation

- [Walk-through](docs/walkthrough.md): from your manuscript to weeks of posts, no technical knowledge needed
- [Reference](docs/reference.md): every screen, setting, look, format and message
- [Troubleshooting](docs/troubleshooting.md): files that won't open, missing video, lost work
- [How it works inside](docs/how-it-works.md): for developers
- [Contributing](CONTRIBUTING.md), [security](SECURITY.md) and [changes](CHANGELOG.md)

## License

The code is under the MIT license, Copyright (c) 2026 Evan LaMontagne. The fonts are under the SIL Open Font License 1.1. Open source packages in the app keep their own licenses, which the build collects into `licenses.txt`. The sample chapters are from *Jane Eyre* and *Wuthering Heights*, both in the public domain.

What you make with Pullquill is yours. We only did two quick searches for the name, which is not a legal check.
