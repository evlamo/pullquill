# Third-party software, fonts and texts

Pullquill's own code is under the MIT license in `LICENSE`. What follows is not ours. Everything is used unmodified, and each license allows it to be used, bundled and shared the way Pullquill does.

## In the app

These packages end up in the files that `npm run build` writes. The build also collects their full license texts in `licenses.txt`, which the app links to under How it works.

| Package | Version | License | Source |
| --- | --- | --- | --- |
| React, React DOM | 19.3.1 | MIT | https://github.com/facebook/react |
| Scheduler | 0.28.0 | MIT | https://github.com/facebook/react |
| Zustand | 5.1.1 | MIT | https://github.com/pmndrs/zustand |
| idb | 8.0.4 | ISC | https://github.com/jakearchibald/idb |
| fflate | 0.8.4 | MIT | https://github.com/101arrowz/fflate |
| Mediabunny | 1.66.8 | MPL 2.0 | https://github.com/Vanilagy/mediabunny |

The Mozilla Public License 2.0 covers Mediabunny's own files only. It asks that people who get the app can find the source of those files, which is at the address above. Anyone who changes Mediabunny's files has to share those changes under the same license. It does not reach Pullquill's code.

## Fonts

All fonts are under the SIL Open Font License 1.1. It allows bundling, and use in pictures and videos of any kind, paid promotion included. It does not allow selling the font files by themselves. The files come from the Fontsource packages, version 5.3.1 (Bricolage Grotesque 5.3.2). The build copies them to `fonts/`, with the license text of each family beside it as `OFL.txt`.

| Family | Source |
| --- | --- |
| Big Shoulders | https://github.com/xotypeco/big_shoulders |
| Bricolage Grotesque | https://github.com/ateliertriay/bricolage |
| Caprasimo | https://github.com/docrepair-fonts/caprasimo-fonts |
| Grenze | https://github.com/Omnibus-Type/Grenze |
| Grenze Gotisch | https://github.com/Omnibus-Type/Grenze-Gotisch |
| IM Fell Double Pica | https://fonts.google.com/specimen/IM+Fell+Double+Pica |
| Literata | https://github.com/googlefonts/literata |
| Martian Mono | https://github.com/evilmartians/mono |
| Young Serif | https://github.com/noirblancrouge/YoungSerif |

## Books

*Jane Eyre* by Charlotte Bronte (1847) and *Wuthering Heights* by Emily Bronte (1847) are in the public domain. The app holds one chapter of each as its sample. The tests hold both whole novels. The texts were taken from plain text editions, with the notes of the publisher of the file removed.

The covers of the samples are drawn by Pullquill's own code. The film and pictures on the front page were made with Pullquill from the samples.

## Only for development

These are not part of the built app: TypeScript, Playwright (Apache 2.0), Vite, Vitest, the React plugin for Vite, fast-check, fontkit and the type packages (MIT), fake-indexeddb (Apache 2.0) and axe-core (MPL 2.0). `package-lock.json` lists every package with its exact version.
