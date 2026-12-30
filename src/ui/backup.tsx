import { useRef, useState } from 'react'
import { saveFile, today } from '../kit/export.ts'
import { toast } from '../store/store.ts'
import { Button, once } from './bits.tsx'

export async function saveBackup(): Promise<void> {
  const { makeBackup } = await import('../store/backup.ts')
  try {
    saveFile(await makeBackup(), `pullquill-backup-${today()}.zip`)
    toast('Backup saved to your downloads.')
  } catch {
    toast('The backup could not be made. Close other tabs to free some memory, then try again.', { bad: true })
  }
}

export function BackupButtons() {
  const input = useRef<HTMLInputElement>(null)
  const [says, setSays] = useState<{ text: string; bad: boolean } | null>(null)
  const restore = async (f?: File) => {
    if (!f) return
    const { restoreBackup } = await import('../store/backup.ts')
    const r = await restoreBackup(f)
    setSays(r.ok ? { bad: false, text: `${r.books} ${r.books === 1 ? 'book' : 'books'} restored.` } : { bad: true, text: r.says })
  }
  return (
    <>
      <div className="row tight">
        <Button icon="down" onClick={once(() => void saveBackup())}>Back up</Button>
        <Button icon="open" onClick={() => input.current?.click()}>Restore a backup</Button>
      </div>
      <input ref={input} type="file" accept=".zip,application/zip" className="hide" tabIndex={-1} aria-label="Choose a backup" onChange={(e) => { void restore(e.target.files?.[0]); e.target.value = '' }} />
      {says && <p className={`note ${says.bad ? 'bad' : ''}`} role={says.bad ? 'alert' : 'status'}>{says.text}</p>}
    </>
  )
}
