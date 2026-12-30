/** Node has no web storage. The two calls the store makes are enough here. */
const make = () => {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() }
}
Object.assign(globalThis, { localStorage: make(), sessionStorage: make() })

export {}
