import { useEffect, useState } from 'react'
import { deleteEverything, saveSettings, toast, useStore } from '../../store/store.ts'
import { BackupButtons, saveBackup } from '../backup.tsx'
import { Button, Check, Choice, Dialog, Field, once } from '../bits.tsx'
import { weekNote } from '../engine.ts'
import { bytes } from '../phone.tsx'
import { go } from '../router.tsx'

export default function Settings() {
  const s = useStore((x) => x.settings)
  const doc = useStore((x) => x.doc)
  const [used, setUsed] = useState<{ usage: number; kept: boolean } | null>(null)
  const [wiping, setWiping] = useState(false)

  useEffect(() => {
    void (async () => {
      const e = await navigator.storage?.estimate?.().catch(() => null)
      const kept = (await navigator.storage?.persisted?.().catch(() => false)) ?? false
      if (e) setUsed({ usage: e.usage ?? 0, kept })
    })()
  }, [doc])

  return (
    <main className="plain settings" id="main">
      <h1>Settings</h1>
      <section>
        <h2>New books start with</h2>
        <Field label="Pen name" value={s.pen} maxLength={120} onChange={(e) => void saveSettings({ pen: e.target.value })} />
        <Field label="Website, or where to read" value={s.website} maxLength={200} hint="Goes in captions. Nothing is sent to it." onChange={(e) => void saveSettings({ website: e.target.value })} />
        <Field label="Short line on the end card" value={s.note} maxLength={60} placeholder="Out March 3" onChange={(e) => void saveSettings({ note: e.target.value })} />
      </section>
      <section>
        <h2>On screen</h2>
        <Choice label="Text size of the book page" value={s.textSize} options={[{ id: 0, name: 'Small' }, { id: 1, name: 'Medium' }, { id: 2, name: 'Large' }]} onChange={(textSize) => void saveSettings({ textSize })} />
        <Check label="Show app buttons over video previews" note="A rough outline of what the apps cover. It is approximate, and never in the file." checked={s.overlay} onChange={(overlay) => void saveSettings({ overlay })} />
      </section>
      <section>
        <h2>Credit</h2>
        <Check label="Add a small credit to Pullquill" note="One short line at the foot of every video, slide and graphic. It is off unless you turn it on, and nothing else depends on it." checked={s.credit} onChange={(credit) => void saveSettings({ credit })} />
      </section>
      <section>
        <h2>Your work</h2>
        <p>Everything is in this browser, on this device. {used && `It uses about ${bytes(used.usage)}. `}{weekNote() || (used && (used.kept ? 'The browser has agreed not to clear it.' : 'The browser may clear it if the disk runs very low, so keep a backup.'))}</p>
        <BackupButtons />
      </section>
      <section>
        <h2>Delete everything</h2>
        <p>Removes every book, mark, cover and setting from this browser. It can’t be undone. Files you downloaded are not touched.</p>
        <Button className="danger" onClick={() => setWiping(true)}>Delete everything</Button>
      </section>
      {wiping && (
        <Dialog title="Delete everything?" onClose={() => setWiping(false)}>
          <p>{Object.keys(doc.books).length} {Object.keys(doc.books).length === 1 ? 'book' : 'books'} will be gone from this browser for good.</p>
          <div className="row">
            <Button className="danger" onClick={() => void deleteEverything().then(() => { setWiping(false); go('/'); toast('Everything was deleted from this browser.') })}>Delete it all</Button>
            <Button onClick={once(() => void saveBackup())}>Make a backup first</Button>
            <Button onClick={() => setWiping(false)}>Keep it</Button>
          </div>
        </Dialog>
      )}
    </main>
  )
}
