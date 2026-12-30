import { useEffect } from 'react'
import { fontNames } from '../../looks/fonts.ts'
import { asset } from '../../asset.ts'
import { Link, place } from '../router.tsx'

const SOFTWARE = [['React', 'MIT'], ['Zustand', 'MIT'], ['idb', 'ISC'], ['fflate', 'MIT'], ['Mediabunny, used unmodified', 'MPL 2.0']]

export default function How() {
  useEffect(() => { document.getElementById(place() ?? '')?.scrollIntoView() }, [])
  return (
    <main className="plain how" id="main">
      <h1>How it works</h1>
      <p className="lead">You pick a line. Your browser draws it, frame by frame, and saves the file. No server ever sees your book.</p>

      <section id="no-ai">
        <h2>No AI on your book</h2>
        <p className="claim">No AI reads your book, picks your words or makes your pictures.</p>
        <p>The looks are drawn by ordinary code, from shapes and open license lettering. “Show me some lines” is a simple word pattern: it counts words that carry feeling, contrast and length. It is wrong more often than right, and it never marks anything for you.</p>
      </section>
      <section id="made">
        <h2>How the software was made</h2>
        <p>AI tools helped write the software. They wrote program code, not your posts. There is no AI in the app you are using, and nothing in it calls one. We say so because you would want to know.</p>
        <p>The sample chapters are from two novels in the public domain, Jane Eyre and Wuthering Heights. Their covers were drawn by our own code.</p>
      </section>

      <section id="exact">
        <h2>What Exact means</h2>
        <p>The words, spelling, punctuation and capitals on screen are the ones in your book, in order. It is worked out again each time, from the book itself. Before a file is saved, the words the drawing placed are compared with the book once more, and a single different letter stops it.</p>
        <p>Five things may change, and none of them changes a word:</p>
        <ul>
          <li><b>Line breaks.</b> Between words, and after a long dash that is already there. A word with a hyphen is broken there only when it is too long for a row.</li>
          <li><b>Spaces.</b> Runs of spaces and line ends become one space.</li>
          <li><b>Italics.</b> Kept where the lettering has an italic, underlined where it has none.</li>
          <li><b>Stressed words.</b> Some words get a line under them, a color or another lettering. You can choose which ones in Pieces, or none.</li>
          <li><b>Outer quotation marks.</b> When you mark part of a speech, the missing mark is added in your book’s own style. The line always says so, and you can turn it off. When the rules can’t tell, nothing is changed and you are asked.</li>
        </ul>
        <p>Capitals are used only if you choose them, and then the line says “Shown in capitals”. A line you retype says “Your wording”, and a pasted line we can’t find says “Not in your book”. With no book open, lines say “Your words, not checked”. Tropes and hooks never say Exact.</p>
      </section>

      <section id="late">
        <h2>Late in the book</h2>
        <p>A line from the last quarter of the story, counted by letters, is flagged and waits at the end of your set. It is only a reminder. We can’t tell what gives your ending away, and with a single chapter open we can’t even tell what is late.</p>
      </section>

      <section id="time">
        <h2>Time and space on screen</h2>
        <p>Each card stays up for 1 second and another 0.32 seconds a word, and never less than 2.4 seconds. Slow adds a quarter, fast takes off a fifth. The end card stays 2.5 seconds. These figures are our own choice.</p>
        <p>On a tall video, words stay between 200 and 1500 pixels from the top and 120 in from each side, clear of the buttons most apps lay over it. No app publishes one fixed figure that we could find, so this is a cautious reading of several guides.</p>
      </section>

      <section id="nothing-sent">
        <h2>Check that nothing is sent</h2>
        <ol>
          <li>Open Pullquill and wait for the page to finish loading.</li>
          <li>Turn off your internet. Pull the cable, or switch off Wi-Fi.</li>
          <li>Open your chapter, mark a line and download the video. It all works.</li>
        </ol>
        <p>Or keep the internet on and watch: in your browser’s developer tools, open the Network panel and work as usual. You will see this app’s own files and nothing else.</p>
      </section>

      <section id="stored">
        <h2>What is stored, and where</h2>
        <p>Your manuscripts, marks and covers are kept in this browser, on this device. There is no account and no copy anywhere else. If you clear this site’s data, they are gone, so make a <Link to="/shelf">backup</Link>. Safari and nearly every browser on an iPhone or iPad are built on WebKit, which <a href="https://webkit.org/tracking-prevention/">writes</a> that it deletes what a site stored after 7 days without use of that site, unless the site is on your home screen. “Delete everything” in <Link to="/settings">Settings</Link> empties it.</p>
        <p>There are no statistics, no tracking and no cookies.</p>
      </section>

      <section id="files">
        <h2>What it opens, and what it can’t</h2>
        <p>Word (.docx), EPUB, plain text, Markdown and pasted text. In plain text and Markdown, the stars and lines around a word are read as italics or bold and left out. Bold is shown as ordinary text, from Word too. Tracked changes are read as if accepted. Comments, footnotes, headers and page numbers are left out. Web pages are not opened. PDF is not opened either, because it breaks lines and words apart and we could not promise your exact words. Right-to-left and Asian scripts are not supported yet.</p>
        <p>Videos are 1080 × 1920 at 30 frames a second, without sound. Add a sound in the app where you post, and check that app’s music rules for promotion.</p>
      </section>

      <section id="licenses">
        <h2>Lettering and licenses</h2>
        <p>You may use what you make for your book in any way, including paid promotion. The lettering is under the SIL Open Font License 1.1, which allows that.</p>
        <ul className="fonts">{fontNames().map((f) => <li key={f.key}>{f.name} <a href={asset(`fonts/${f.key}/OFL.txt`)}>license<span className="hide"> of {f.name}</span></a></li>)}</ul>
        <p>Open source software inside the app: {SOFTWARE.map(([n, l]) => `${n} (${l})`).join(', ')}. <a href={asset('licenses.txt')}>Full license texts</a></p>
      </section>
    </main>
  )
}
