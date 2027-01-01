import { useRef, useState } from 'react'
import { saveFile, today } from '../kit/export.ts'
import type { Doc } from '../store/model.ts'
import { clearToast, toast, undo, useStore } from '../store/store.ts'
import { Button, Dialog, once } from './bits.tsx'

export async function saveBackup(): Promise<void> {
  const { makeBackup } = await import('../store/backup.ts')
  try {
    const missing: string[] = []
    saveFile(await makeBackup((what) => missing.push(what)), `pullquill-backup-${today()}.zip`)
    if (missing.length) {
      const list = missing.join('; ')
      const what = list.length > 110 ? `${missing.length === 1 ? '1 item' : `${missing.length} items`} listed in READ-ME.txt` : list
      toast(`This backup is not complete. Check what won’t come back: ${what}. Keep the originals.`, { bad: true })
    } else toast('Your browser is saving the backup. Check your downloads.')
  } catch {
    toast('No backup was made. Keep this tab open. Check browser storage and try again.', { bad: true })
  }
}

export function BackupButtons() {
  const input = useRef<HTMLInputElement>(null)
  /** `made` is the shelf as the restore left it. After any other change Undo would take back that one, so the button goes. */
  const [says, setSays] = useState<{ text: string; bad: boolean; made?: Doc; count?: string } | null>(null)
  const [ask, setAsk] = useState<{ titles: string[]; more: string[]; made?: string; answer: (yes: boolean) => void } | null>(null)
  const doc = useStore((s) => s.doc)
  const answer = (yes: boolean) => { ask?.answer(yes); setAsk(null) }
  const restore = async (f?: File) => {
    if (!f) return
    // An older message would lie over the note below.
    clearToast()
    const { restoreBackup } = await import('../store/backup.ts')
    const r = await restoreBackup(f, (titles, more, made) => new Promise((done) => setAsk({ titles, more, made, answer: done })))
    if (!r.ok) return setSays({ bad: r.says !== 'Nothing was changed.', text: r.says })
    const { doc: made, storage } = useStore.getState()
    const count = storage !== 'ok' ? 'Opened in this tab only.' : r.books ? `${r.books} ${r.books === 1 ? 'book' : 'books'} restored.` : ''
    setSays({ made, count, bad: !!r.notes, text: [count, ...(r.notes ?? [])].join(' ').trim() })
  }
  return (
    <>
      <div className="row tight">
        <Button icon="down" onClick={once(() => void saveBackup())}>Back up</Button>
        <Button icon="open" onClick={() => input.current?.click()}>Restore a backup</Button>
      </div>
      <input ref={input} type="file" accept=".zip,application/zip" className="hide" tabIndex={-1} aria-label="Choose a backup" onChange={(e) => { void restore(e.target.files?.[0]); e.target.value = '' }} />
      {says && (
        <div className={`note ${says.bad ? 'bad' : ''}`}>
          {says.text.length > 320
            ? <details><summary>{says.count} Check the full backup note</summary><p style={{ overflowWrap: 'anywhere' }}>{says.text}</p></details>
            : <p role={says.bad ? 'alert' : 'status'}>{says.text}</p>}
          {says.made === doc && <div className="row tight"><Button small onClick={() => { undo(); setSays(null) }}>Undo</Button></div>}
        </div>
      )}
      {ask && (
        <Dialog title={ask.made ? `Restore the backup from ${ask.made}?` : 'Restore this backup?'} onClose={() => answer(false)}>
          {ask.titles.length > 0 && <p>{ask.titles.map((t) => `“${t}”`).join(' and ')} here {ask.titles.length === 1 ? 'is' : 'are'} not the same as in this backup. Later marks stay. Later posts and captions go.</p>}
          {ask.more.map((m) => <p style={{ overflowWrap: 'anywhere' }} key={m}>{m}</p>)}
          <p>Undo brings back what’s here now. Use it before reloading or saving in another tab.</p>
          <div className="row"><Button main onClick={() => answer(false)}>Keep what is here</Button><Button onClick={() => answer(true)}>Restore backup</Button></div>
        </Dialog>
      )}
    </>
  )
}
