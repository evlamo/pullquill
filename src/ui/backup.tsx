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
    if (missing.length) toast(`This backup is not complete: ${missing.join(' and ')} could not be read from this browser. Keep your own copy of the file. Everything else is in the backup.`, { bad: true })
    else toast('Your browser is saving the backup. Check your downloads.')
  } catch {
    toast('The backup could not be made. Close other tabs to free some memory, then try again.', { bad: true })
  }
}

export function BackupButtons() {
  const input = useRef<HTMLInputElement>(null)
  /** `made` is the shelf as the restore left it. After any other change Undo would take back that one, so the button goes. */
  const [says, setSays] = useState<{ text: string; bad: boolean; made?: Doc } | null>(null)
  const [ask, setAsk] = useState<{ titles: string[]; more: string[]; answer: (yes: boolean) => void } | null>(null)
  const doc = useStore((s) => s.doc)
  const answer = (yes: boolean) => { ask?.answer(yes); setAsk(null) }
  const restore = async (f?: File) => {
    if (!f) return
    // An older message would lie over the note below.
    clearToast()
    const { restoreBackup } = await import('../store/backup.ts')
    const r = await restoreBackup(f, (titles, more) => new Promise((done) => setAsk({ titles, more, answer: done })))
    setSays(r.ok ? { made: useStore.getState().doc, bad: !!r.notes, text: [`${r.books} ${r.books === 1 ? 'book' : 'books'} restored.`, ...(r.notes ?? [])].join(' ') } : { bad: r.says !== 'Nothing was changed.', text: r.says })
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
          <p role={says.bad ? 'alert' : 'status'}>{says.text}</p>
          {says.made === doc && <div className="row tight"><Button small onClick={() => { undo(); setSays(null) }}>Undo</Button></div>}
        </div>
      )}
      {ask && (
        <Dialog title="Go back to the backup?" onClose={() => answer(false)}>
          {ask.titles.length > 0 && <p>{ask.titles.map((t) => `“${t}”`).join(' and ')} here {ask.titles.length === 1 ? 'is' : 'are'} not the same as in this backup. Going back puts the details, cover, look, marks, posts and captions as they were in the backup{ask.more.length ? ', except for what is said below' : ''}. Lines you marked since then stay. Posts and captions you made since then go.</p>}
          {ask.more.map((m) => <p key={m}>{m}</p>)}
          <div className="row"><Button main onClick={() => answer(false)}>Keep what is here</Button><Button onClick={() => answer(true)}>Go back to the backup</Button></div>
        </Dialog>
      )}
    </>
  )
}
