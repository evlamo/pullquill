/** Test manuscripts, made by script so nothing private is needed. */
import { strToU8, zipSync, type Zippable } from 'fflate'

export const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'

export function docx(body: string, extra: Zippable = {}, core = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    'word/styles.xml': strToU8(`<w:styles ${W}><w:style w:type="paragraph" w:styleId="Ttl1"><w:name w:val="heading 1"/></w:style><w:style w:type="character" w:styleId="Emphasis"><w:name w:val="Emphasis"/><w:rPr><w:i/></w:rPr></w:style></w:styles>`),
    'word/comments.xml': strToU8(`<w:comments ${W}><w:comment><w:p><w:r><w:t>A comment that must not appear</w:t></w:r></w:p></w:comment></w:comments>`),
    'word/header1.xml': strToU8(`<w:hdr ${W}><w:p><w:r><w:t>Page header</w:t></w:r></w:p></w:hdr>`),
    ...(core ? { 'docProps/core.xml': strToU8(core) } : {}),
    ...extra,
  })
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
export const run = (t: string, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`
export const para = (inner: string, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${inner}</w:p>`

/** A made-up chapter written for these tests. */
export const CHAPTER = [
  'The lighthouse had been dark for eleven years when Mara Venn came home to sell it.',
  '“You can’t sell a thing that’s still waiting for somebody,” Tobias said.',
  '“Watch me,” she said, and she turned the key.',
  'She had promised herself one night, no more, and she had never once kept a promise to herself.',
  '“You left without a word,” he said.',
  '“I left you every word I had. You never opened the letter.”',
  'The lamp came on by itself at midnight, and neither of them had touched it.',
]

export function wordChapter(): Uint8Array {
  return docx(
    para(run('Chapter One'), 'Ttl1') +
    para(run('The lighthouse had been ') + run('dark', '<w:i/>') + run(' for eleven years when Mara Venn came home to sell it.')) +
    CHAPTER.slice(1).map((t) => para(run(t))).join(''),
    {},
    '<cp:coreProperties xmlns:cp="a" xmlns:dc="b"><dc:title>The Keeper’s Light</dc:title><dc:creator>Orla Finch</dc:creator></cp:coreProperties>',
  )
}

export function epub(opts: { lock?: 'text' | 'font' } = {}): Uint8Array {
  const page = (title: string, body: string, type = 'bodymatter') => strToU8(`<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title><style>p{}</style></head><body epub:type="${type}">${body}</body></html>`)
  return zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'),
    ...(opts.lock ? { 'META-INF/encryption.xml': strToU8(`<encryption xmlns:enc="x"><enc:EncryptedData><enc:CipherData><enc:CipherReference URI="OEBPS/${opts.lock === 'text' ? 'c1.xhtml' : 'font.otf'}"/></enc:CipherData></enc:EncryptedData></encryption>`) } : {}),
    'OEBPS/content.opf': strToU8(`<package><metadata xmlns:dc="x"><dc:title>Salt &amp; Cinder</dc:title><dc:creator>Iris Vale</dc:creator></metadata><manifest>
      <item id="css" href="s.css" media-type="text/css"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
      <item id="cr" href="copy.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
      </manifest><spine><itemref idref="nav"/><itemref idref="cr"/><itemref idref="c1"/><itemref idref="c2"/></spine></package>`),
    'OEBPS/s.css': strToU8('.thought { font-style: italic; } .plain{color:red}'),
    'OEBPS/nav.xhtml': page('Contents', '<nav epub:type="toc"><ol><li><a href="c1.xhtml">One</a></li><li><a href="c2.xhtml">The Harbour</a></li></ol></nav>'),
    'OEBPS/copy.xhtml': page('Copyright', '<p>Copyright 2026 Iris Vale. All rights reserved.</p>'),
    'OEBPS/c1.xhtml': page('One', '<h2>Chapter One</h2><p>The caf&eacute; was <em>empty</em>. <span class="thought">He knew.</span></p><p>“Stay,” she said.<a epub:type="noteref" href="#n">1</a></p><aside epub:type="footnote"><p>A note that must not appear</p></aside>'),
    'OEBPS/c2.xhtml': page('Two', '<p>Snow fell on the harbour &mdash; quietly.</p>'),
  })
}
