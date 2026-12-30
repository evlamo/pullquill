/** Color work in OKLCH, so lightness can change without changing the hue the author chose. */

export type Rgb = [number, number, number]
export interface Lch { l: number; c: number; h: number }

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export const rgbToHex = (c: Rgb): string => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => lin(v / 255)) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string): number {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

export function toLch(hex: string): Lch {
  const [r, g, b] = hexToRgb(hex).map((v) => lin(v / 255)) as Rgb
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: L, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180) / Math.PI }
}

function lchToLinear({ l, c, h }: Lch): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S]
}

/** Strength is reduced until the color exists on a screen. */
export function fromLch(color: Lch): string {
  const l = Math.max(0, Math.min(1, color.l))
  let c = Math.max(0, color.c)
  for (let i = 0; i < 24; i++) {
    const rgb = lchToLinear({ l, c, h: color.h })
    if (rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return rgbToHex(rgb.map((v) => gam(Math.max(0, Math.min(1, v))) * 255) as Rgb)
    c *= 0.88
  }
  return rgbToHex([l * 255, l * 255, l * 255])
}

const AMBER = 60

/**
 * The same color at another lightness. A yellow that gets darker turns to amber, as it does in paint and in dye.
 * Kept at its own hue it would look olive.
 */
export function tone(from: Lch, to: Partial<Lch>): string {
  const l = to.l ?? from.l
  const h = to.h ?? from.h
  const part = (v: number) => Math.max(0, Math.min(1, v))
  const yellow = from.c < 0.03 ? 0 : part(Math.min(from.h - AMBER, 122 - from.h) / 10)
  return fromLch({ l, c: to.c ?? from.c, h: h + (AMBER - h) * yellow * part((from.l - l) / 0.2) })
}

export const tint = (hex: string, change: (c: Lch) => Partial<Lch>): string => {
  const c = toLch(hex)
  return fromLch({ ...c, ...change(c) })
}

/** Moves a color's lightness, and never lets a yellow turn green, until it reads against every ground it sits on. */
export function readable(color: string, grounds: string[], least: number): string {
  const worst = (c: string) => Math.min(...grounds.map((g) => contrast(c, g)))
  if (worst(color) >= least) return color
  const start = toLch(color)
  const options: { hex: string; far: number }[] = []
  for (const dir of [1, -1]) {
    for (let d = 0.02; d <= 1; d += 0.02) {
      const l = start.l + d * dir
      if (l < 0 || l > 1) break
      const hex = tone(start, { l })
      if (worst(hex) >= least) { options.push({ hex, far: d }); break }
    }
  }
  options.sort((a, b) => a.far - b.far)
  return options[0]?.hex ?? (worst('#ffffff') > worst('#000000') ? '#ffffff' : '#000000')
}

export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a)
  const y = hexToRgb(b)
  return rgbToHex(x.map((v, i) => v + (y[i]! - v) * t) as Rgb)
}

export function alpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a)).toFixed(3)})`
}

/** Black, white and gray have no hue. One worked out from them would be made up. */
export const hasHue = (hex: string): boolean => toLch(hex).c >= 0.012

/** Some looks need a strong color. A pale tint such as cream is only deepened a little, or it would turn into a color the cover never had. */
export const strength = (c: Lch, least: number): number => (c.c < 0.012 ? 0 : Math.max(c.c, c.c < 0.05 ? least * 0.45 : least))

/** Another color of the cover, for a look that has room for two: the strongest that is clearly not the first. */
export function secondColor(first: string | null, colors: string[] = []): string | undefined {
  if (!first) return undefined
  const a = toLch(first)
  return colors.find((hex) => {
    const b = toLch(hex)
    return b.c >= 0.05 && (!hasHue(first) || Math.abs(((a.h - b.h + 540) % 360) - 180) >= 40)
  })
}

/** Up to six distinct colors from a picture's pixels, strongest first. */
export function coverColors(data: Uint8ClampedArray): string[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    bin.n++; bin.r += r; bin.g += g; bin.b += b
    bins.set(key, bin)
  }
  const total = [...bins.values()].reduce((s, b) => s + b.n, 0)
  const ranked = [...bins.values()].filter((b) => b.n > total * 0.0015).map((b) => {
    const hex = rgbToHex([b.r / b.n, b.g / b.n, b.b / b.n])
    const c = toLch(hex)
    // Area matters, but a small strong color is often the one people remember.
    return { hex, c, n: b.n, score: Math.sqrt(b.n / total) * (0.25 + Math.min(c.c, 0.2) * 9) * (c.l < 0.12 || c.l > 0.97 ? 0.3 : 1) }
  }).sort((a, b) => b.score - a.score)
  // Where two colors meet, the picture holds a few dull shades of both. Nobody would call those colors of the cover.
  const rgb = (hex: string) => hexToRgb(hex)
  const between = (x: (typeof ranked)[number]) => {
    const major = ranked.filter((r) => r.n > x.n * 3)
    return major.some((a, i) => major.slice(i + 1).some((b) => {
      const [p, q, v] = [rgb(a.hex), rgb(b.hex), rgb(x.hex)]
      const d = q.map((c, k) => c - p[k]!)
      const long = d.reduce((s, c) => s + c * c, 0)
      const t = d.reduce((s, c, k) => s + c * (v[k]! - p[k]!), 0) / long
      return t > 0.12 && t < 0.88 && Math.hypot(...d.map((c, k) => v[k]! - p[k]! - c * t)) < 26
    }))
  }
  const out: typeof ranked = []
  for (const r of ranked) {
    const near = out.some((o) => {
      const dh = Math.abs(((o.c.h - r.c.h + 540) % 360) - 180)
      return Math.abs(o.c.l - r.c.l) < 0.16 && (dh < 26 || Math.min(o.c.c, r.c.c) < 0.04)
    })
    if (!near && !between(r)) out.push(r)
    if (out.length === 6) break
  }
  return out.map((o) => o.hex)
}
