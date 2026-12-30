import { useEffect, useId, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ChangeEvent, type InputHTMLAttributes, type ReactNode } from 'react'
import { MOODS, type Mood } from '../store/model.ts'

/** Small shared pieces. */

const PATHS = {
  play: 'M8 5.5v13l10.5-6.5z', pause: 'M8.5 6v12M15.5 6v12', undo: 'M8.5 7 4.5 11l4 4M5 11h9a5 5 0 0 1 0 10h-3', redo: 'M15.5 7l4 4-4 4M19 11h-9a5 5 0 0 0 0 10h3',
  down: 'M12 4v11M7 10.5l5 5 5-5M5 20h14', close: 'M6 6l12 12M18 6 6 18', left: 'M14.5 6l-6 6 6 6', right: 'M9.5 6l6 6-6 6', up: 'M6 14.5l6-6 6 6', below: 'M6 9.5l6 6 6-6',
  plus: 'M12 5v14M5 12h14', trash: 'M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7', copy: 'M9 9h10.5v10.5H9zM5.5 15V4.5H16', share: 'M12 15V4M8 7.5 12 3.5l4 4M6 12v8h12v-8', open: 'M4 19.5v-14h6l2 2.5h8v11.5z',
  swap: 'M4 8.5h14l-3.5-3.5M20 15.5H6l3.5 3.5', split: 'M4 12h5M15 12h5M12 4v16', page: 'M6 3.5h9l3 3v14H6zM9 10h6M9 13.5h6', look: 'M4 5h16v14H4zM4 15l5-4 4 3 3-2 4 3', pieces: 'M4 6h9v13H4zM16.5 6H20v13h-3.5', set: 'M4 6h4v12H4zM10 6h4v12h-4zM16 6h4v12h-4z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0', check: 'M5 12.5l4.5 4.5L19 7.5', full: 'M5 9.5V5h4.5M19 9.5V5h-4.5M5 14.5V19h4.5M19 14.5V19h-4.5', grip: 'M5 9.5h14M5 14.5h14', edit: 'M5 19l1-4L16 5l3 3L9 18z',
} as const
export type IconName = keyof typeof PATHS

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden="true"><path d={PATHS[name]} /></svg>
)

/** For a button that adds, saves or removes: the second click of a double click is the same press, wherever it lands. */
export const once = <E extends { detail: number }>(act: (e: E) => void) => (e: E): void => {
  if (e.detail < 2) act(e)
}

export function Button({ icon, main, quiet, small, only, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; main?: boolean; quiet?: boolean; small?: boolean; only?: boolean }) {
  const label = typeof children === 'string' && only ? children : undefined
  return (
    <button type="button" className={`btn ${main ? 'main' : ''} ${quiet ? 'quiet' : ''} ${small ? 'small' : ''} ${only ? 'only' : ''} ${className}`} title={label} {...rest}>
      {icon && <Icon name={icon} />}
      {only ? <span className="hide">{children}</span> : children}
    </button>
  )
}

/** Nothing an author types begins with a space, so a field of spaces is an empty one. */
export const typed = (on?: (e: ChangeEvent<HTMLInputElement>) => void) => (e: ChangeEvent<HTMLInputElement>): void => {
  if (/^\s/.test(e.target.value)) e.target.value = e.target.value.trimStart()
  on?.(e)
}

export function Field({ label, hint, bad, onChange, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode; bad?: string | null }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-describedby={hint || bad ? `${id}h` : undefined} aria-invalid={bad ? true : undefined} onChange={typed(onChange)} {...rest} />
      {(bad || hint) && <p id={`${id}h`} className={bad ? 'bad' : 'soft'}>{bad || hint}</p>}
    </div>
  )
}

/** A row of choices where one is always on. */
export function Choice<T extends string | number>({ label, value, options, onChange, hideLabel }: { label: string; value: T; options: { id: T; name: string; note?: string }[]; onChange: (v: T) => void; hideLabel?: boolean }) {
  const name = useId()
  return (
    <fieldset className="choice">
      <legend className={hideLabel ? 'hide' : ''}>{label}</legend>
      <div className="choice-row">
        {options.map((o) => (
          <label key={o.id} className={value === o.id ? 'on' : ''}>
            <input type="radio" name={name} checked={value === o.id} onChange={() => onChange(o.id)} />
            <span>{o.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Check({ label, checked, onChange, note }: { label: string; checked: boolean; onChange: (v: boolean) => void; note?: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}{note && <small>{note}</small>}</span>
    </label>
  )
}

/** Each mood has a color, a word and its own cut end, so color is never the only sign. A line without one has no tab. */
export function MoodTab({ mood, word = true }: { mood?: Mood; word?: boolean }) {
  if (!mood) return null
  const name = MOODS.find((m) => m.id === mood)!.name
  return <span className={`tab tab-${mood}`}>{word ? name : <span className="hide">{name}</span>}</span>
}

export function MoodPick({ value, onChange }: { value?: Mood; onChange: (m: Mood | undefined) => void }) {
  const name = useId()
  return (
    <fieldset className="moods">
      <legend>Mood <small className="soft">Only used to mix your set.</small></legend>
      {[...MOODS, { id: undefined, name: 'None' }].map((m) => (
        <label key={m.name} className={`tab tab-${m.id ?? 'none'}`}>
          <input type="radio" name={name} checked={value === m.id} onChange={() => onChange(m.id)} />
          <span>{m.name}</span>
        </label>
      ))}
    </fieldset>
  )
}

export function Dialog({ title, onClose, children, wide, dark }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; dark?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    const from = document.activeElement as HTMLElement | null
    if (!d.open) d.showModal()
    return () => { d.close(); from?.focus?.() }
  }, [])
  return (
    <dialog ref={ref} className={`dialog ${wide ? 'wide' : ''} ${dark ? 'dark' : ''}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }} onClose={() => { if (ref.current && !ref.current.open) onClose() }} onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="dialog-in">
        <header><h2 id={id}>{title}</h2><Button icon="close" quiet only onClick={onClose}>Close</Button></header>
        {children}
      </div>
    </dialog>
  )
}

/** The four tall strokes stand like page edges, and one tab sticks out of the last. */
export const Wordmark = () => (
  <span className="wordmark"><span aria-hidden="true">Pullquil<span className="last">l<i /></span></span><span className="hide">Pullquill</span></span>
)

export function useMedia(query: string): boolean {
  return useSyncExternalStore((f) => { const m = matchMedia(query); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => matchMedia(query).matches)
}
export const usePhone = () => useMedia('(max-width: 760px)')
/** What the author holds. A narrow window on a computer is still a computer. */
export function useDevice(): 'computer' | 'tablet' | 'phone' {
  const touch = useMedia('(pointer: coarse)')
  const small = usePhone()
  return !touch ? 'computer' : small ? 'phone' : 'tablet'
}
export const useStill = () => useMedia('(prefers-reduced-motion: reduce)')

export function CopyButton({ text, children = 'Copy' }: { text: string; children?: string }) {
  const [done, setDone] = useState<'yes' | 'no' | null>(null)
  useEffect(() => { if (done === 'yes') { const t = setTimeout(() => setDone(null), 2000); return () => clearTimeout(t) } }, [done])
  const button = useRef<HTMLButtonElement>(null)
  const copy = async () => {
    let copied = true
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Older browsers, or a page that is not allowed to use the clipboard.
      const t = document.createElement('textarea')
      t.value = text
      // Beside the button, because outside an open dialog nothing can be selected.
      button.current!.after(t)
      t.select()
      copied = document.execCommand('copy')
      t.remove()
    }
    setDone(copied ? 'yes' : 'no')
  }
  return (
    <>
      <button ref={button} type="button" className="btn" onClick={() => void copy()}><Icon name={done === 'yes' ? 'check' : 'copy'} />{done === 'yes' ? 'Copied' : children}</button>
      {done === 'no' && <span className="bad" role="alert">This browser did not copy it. Select the words and copy them yourself.</span>}
    </>
  )
}

export const Loading = ({ children = 'Opening' }: { children?: string }) => <p className="loading" role="status">{children}</p>
