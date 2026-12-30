import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'

/**
 * Screens live after the # in the address, as in /pullquill/#/shelf. A plain file host has one page to give,
 * so this is what makes a reload or a shared link work in any folder, without a server.
 */

const heard = new Set<() => void>()
const tell = () => { for (const f of heard) f() }
if (typeof window !== 'undefined') addEventListener('popstate', tell)

/** The screen, and the place on it when the address names one: #/how#licenses. */
const here = (): string => location.hash.slice(1) || '/'

export const usePath = (): string => useSyncExternalStore((f) => { heard.add(f); return () => { heard.delete(f) } }, () => here().split('#')[0]!)
export const place = (): string | undefined => here().split('#')[1]

export function go(to: string): void {
  if (to !== here()) history.pushState(null, '', `#${to}`)
  tell()
  if (!to.includes('#')) scrollTo(0, 0)
}

export function Link({ to, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    // The second click of a double click belongs to what was there before, such as a button this link has just replaced.
    if (e.detail > 1) { e.preventDefault(); return }
    onClick?.(e)
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    go(to)
  }
  return <a href={`#${to}`} onClick={click} {...rest} />
}
