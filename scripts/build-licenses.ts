/** Gathers the license texts of the open source code inside the app into one file. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'

const USED = ['react', 'react-dom', 'scheduler', 'zustand', 'idb', 'fflate', 'mediabunny']
const out = ['Pullquill includes this open source software, unmodified.', 'The fonts and their licenses are in the folder fonts, one OFL.txt for each family.', '']
for (const name of USED) {
  const dir = `node_modules/${name}`
  if (!existsSync(dir)) throw new Error(`${name} is not installed`)
  const pkg = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as { version: string; license?: string; homepage?: string; repository?: { url?: string } | string }
  const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f))
  const from = pkg.homepage ?? (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) ?? ''
  out.push('='.repeat(72), `${name} ${pkg.version}   ${pkg.license ?? ''}   ${from}`, '='.repeat(72), '', file ? readFileSync(`${dir}/${file}`, 'utf8').trim() : `License: ${pkg.license}`, '')
}
writeFileSync('public/licenses.txt', out.join('\n'))
