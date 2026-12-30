import { useEffect, useRef, useState } from 'react'
import { cancel, canShare, closeJob, delivered, retry, saveOut, share, useJobs, type Job } from '../kit/jobs.ts'
import { groups } from '../kit/ready.ts'
import { useStore } from '../store/store.ts'
import { Button, once, useDevice } from './bits.tsx'
import { saveBackup } from './backup.tsx'
import { bytes, Phone } from './phone.tsx'
import { usePath } from './router.tsx'

/** What is being made, how far it is, and what was saved. */
export default function JobBar() {
  const jobs = useJobs((s) => s.jobs)
  if (!jobs.length) return null
  return <aside className="jobs" aria-label="Files">{jobs.map((j) => <One key={j.id} job={j} />)}</aside>
}

function One({ job }: { job: Job }) {
  const total = job.items.filter((i) => i.state !== 'left').length
  const done = job.items.filter((i) => i.state === 'done' || i.state === 'failed').length
  const now = job.items.find((i) => i.state === 'making')
  const part = Math.min(1, (done + (now?.part ?? 0)) / total)
  const pct = Math.floor(part * 100)

  if (job.state === 'running' || job.state === 'packing') {
    return (
      <div className="job">
        <div className="job-words">
          <b>{job.state === 'packing' ? 'Packing the files' : total > 1 ? `Making ${Math.min(done + 1, total)} of ${total}` : 'Making your file'}</b>
          <span className="clip">{now?.label ?? job.label}</span>
        </div>
        <div className="turning" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${part * 100}%` }} /></div>
        <span className="pct">{pct}%</span>
        <Button small onClick={() => cancel(job.id)}>Cancel</Button>
      </div>
    )
  }
  if (job.state === 'stopped') {
    return <div className="job"><p role="status"><b>{job.says ? 'Stopped.' : 'Cancelled.'}</b> {job.says ?? 'Nothing was saved.'}</p><Button small icon="close" only quiet onClick={() => closeJob(job.id)}>Close</Button></div>
  }
  return <Finished job={job} />
}

const listOf = (n: number[]): string => (n.length < 2 ? n.join() : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`)

const READ_MS = 12_000
/** Notes already read, so going to another screen does not open them again. */
const read = new Set<number>()

/** Says everything once, long enough to read, then shrinks to one line. It never lies over the work. */
function Finished({ job }: { job: Job }) {
  /** A phone may refuse to open its share sheet. Then the file is saved the plain way. */
  const [sheet, setSheet] = useState<'' | 'failed' | 'saved'>('')
  // A short window or a small phone has no room for all of it, so there it starts as one line with More beside it.
  const [open, setOpen] = useState(!read.has(job.id) && !matchMedia('(max-height: 560px), (max-width: 760px) and (max-height: 780px)').matches)
  const box = useRef<HTMLDivElement>(null)
  const path = usePath()
  const device = useDevice()
  const doc = useStore((s) => s.doc)
  const from = useRef(path)
  const shrink = () => { read.add(job.id); setOpen(false) }
  const failed = job.items.filter((i) => i.state === 'failed')
  /** Posts that were not tried, by the reason and then by their words, with their numbers. */
  const left = groups(job.items.flatMap(({ state, says = '', label }, n) => (state === 'left' ? [{ says, label, n: n + 1 }] : [])), (i) => i.says)
    .map((all) => ({ says: all[0]!.says, posts: groups(all, (i) => i.label).map((same) => `${same.length > 1 ? 'Posts' : 'Post'} ${listOf(same.map((i) => i.n))}: ${same[0]!.label}`) }))
  useEffect(() => { if (from.current !== path) shrink() }, [path])
  useEffect(() => {
    if (!open || failed.length) return
    // It waits while somebody is reading or using it.
    const t = setInterval(() => { if (!box.current?.matches(':hover, :focus-within')) shrink() }, READ_MS)
    return () => clearInterval(t)
  }, [open, failed.length])

  const total = job.items.length
  const { out } = job
  const phone = out && canShare(out)
  const size = out ? out.reduce((s, f) => s + f.blob.size, 0) : 0
  const silent = job.items.some((i) => i.files && i.piece.format === 'video')
  return (
    <div ref={box} className={`job finished ${open ? '' : 'slim'}`}>
      <div className="job-words" role="status">
        <b>{!out ? (job.says ?? 'That one could not be made.') : failed.length || left.length ? `${job.items.filter((i) => i.files).length} of ${total} made.` : phone && sheet !== 'saved' ? 'Ready.' : 'Your browser is saving it. Check your downloads.'}</b>
        {out && <span className="file-name"><span className="clip">{out.length > 1 ? `${out.length} slides, numbered in order` : out[0]!.name}</span> {bytes(size)}</span>}
        {out && device === 'phone' && out[0]!.name.endsWith('.zip') && <span>This is a ZIP. On a phone, save posts one by one.</span>}
        {open && failed.map((f, n) => <span key={n} className="bad">{total > 1 ? `${f.label}: ` : ''}{f.says}</span>)}
        {open && left.map((l) => <span key={l.says}>Left out: {l.says}{l.posts.map((p) => <span key={p} className="left-post">{p}</span>)}</span>)}
        {open && out && silent && <span className="soft">Silent on purpose. Add a sound in the app where you post, and check its music rules.</span>}
        {sheet === 'failed' && <span className="bad">Your phone did not open its share sheet. Save the file instead, or try once more.</span>}
      </div>
      <div className="row tight">
        {phone && sheet && <Button main onClick={() => void saveOut(out).then(() => { delivered(job.id); setSheet('saved') })}>Save the file</Button>}
        {phone && <Button main={!sheet} onClick={() => void share(out).then((r) => { if (r === 'shared') delivered(job.id); setSheet(r === 'failed' ? r : '') })}>Save or share</Button>}
        {open && out && !phone && <Button small onClick={() => void saveOut(out)}>Save again</Button>}
        {(failed.length > 0 || job.says) && <Button small onClick={() => retry(job.id)}>{failed.length ? `Try ${failed.length === 1 ? 'that one' : 'those'} again` : 'Try again'}</Button>}
        {!open && <Button small quiet onClick={() => setOpen(true)}>More</Button>}
        <Button small quiet icon="close" only onClick={() => closeJob(job.id)}>Close</Button>
      </div>
      {open && out && (
        <div className="job-more">
          {!phone && device !== 'phone' && <Phone />}
          {!doc.books[job.bookId]?.sample && <p className="soft">Your marks are saved in this browser only. <button type="button" className="link" onClick={once(() => void saveBackup())}>Make a backup</button> to be safe.</p>}
        </div>
      )}
    </div>
  )
}
