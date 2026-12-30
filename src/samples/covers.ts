import { family, loadFonts, type Ctx } from '../looks/fonts.ts'
import { rng } from '../looks/kit.ts'

/** Two covers drawn by code for the public domain samples. No pictures and no AI. */

export async function drawSampleCover(which: 'jane' | 'heights'): Promise<Blob> {
  await loadFonts(['young-serif', 'bricolage-grotesque'])
  const c = document.createElement('canvas')
  c.width = 1000
  c.height = 1500
  const g = c.getContext('2d')!
  if (which === 'jane') jane(g)
  else heights(g)
  return new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/png'))
}

function heading(g: Ctx, rows: string[], y: number, size: number, color: string): void {
  g.fillStyle = color
  g.textAlign = 'center'
  g.font = `400 ${size}px "${family('young-serif')}"`
  rows.forEach((r, n) => g.fillText(r, 500, y + n * size * 1.02))
}

function byline(g: Ctx, text: string, y: number, color: string): void {
  g.fillStyle = color
  g.textAlign = 'center'
  g.font = `600 46px "${family('bricolage-grotesque')}"`
  g.fillText(text, 500, y)
}

/** Jane Eyre: a chestnut tree split down the middle, on a red dusk. */
function jane(g: Ctx): void {
  g.fillStyle = '#b8323f'
  g.fillRect(0, 0, 1000, 1500)
  g.fillStyle = '#f2a65a'
  g.beginPath()
  g.arc(500, 860, 300, 0, 7)
  g.fill()
  g.fillStyle = '#2a1026'
  g.beginPath()
  g.moveTo(0, 1230)
  g.quadraticCurveTo(500, 1120, 1000, 1230)
  g.lineTo(1000, 1500)
  g.lineTo(0, 1500)
  g.fill()
  const r = rng(23)
  g.strokeStyle = '#2a1026'
  g.lineCap = 'round'
  const branch = (x: number, y: number, dir: number, len: number, w: number) => {
    const x2 = x + Math.cos(dir) * len
    const y2 = y + Math.sin(dir) * len
    g.lineWidth = w
    g.beginPath()
    g.moveTo(x, y)
    g.quadraticCurveTo((x + x2) / 2 + (r() - 0.5) * len * 0.3, (y + y2) / 2, x2, y2)
    g.stroke()
    if (len < 34) return
    const n = 2 + (r() < 0.45 ? 1 : 0)
    for (let k = 0; k < n; k++) branch(x2, y2, dir + (k - (n - 1) / 2) * 0.62 + (r() - 0.5) * 0.3, len * (0.7 + r() * 0.12), w * 0.66)
  }
  branch(470, 1190, -Math.PI / 2 - 0.3, 170, 40)
  branch(530, 1190, -Math.PI / 2 + 0.3, 170, 40)
  g.strokeStyle = '#f2a65a'
  g.lineWidth = 9
  g.beginPath()
  g.moveTo(500, 1010)
  g.lineTo(489, 1070)
  g.lineTo(509, 1100)
  g.lineTo(498, 1200)
  g.stroke()
  heading(g, ['Jane Eyre'], 285, 176, '#ffe9d2')
  byline(g, 'Charlotte Brontë', 1400, '#ffe9d2')
}

/** Wuthering Heights: a house on a hill, wind drawn as long lines. */
function heights(g: Ctx): void {
  g.fillStyle = '#16525c'
  g.fillRect(0, 0, 1000, 1500)
  const r = rng(9)
  g.lineCap = 'round'
  for (let k = 0; k < 34; k++) {
    const y = 470 + k * 21 + r() * 12
    g.strokeStyle = k % 3 ? '#2b7480' : '#8fc7bd'
    g.lineWidth = 3 + r() * 5
    g.beginPath()
    const from = r() * 500 - 200
    const to = from + 380 + r() * 620
    g.moveTo(from, y)
    for (let x = from; x <= to; x += 20) g.lineTo(x, y + Math.sin(x * 0.007 + k * 0.5) * 26 - (x - from) * 0.05)
    g.stroke()
  }
  g.fillStyle = '#0a262c'
  g.beginPath()
  g.moveTo(0, 1240)
  g.quadraticCurveTo(360, 1210, 620, 1050)
  g.quadraticCurveTo(800, 960, 1000, 1080)
  g.lineTo(1000, 1500)
  g.lineTo(0, 1500)
  g.fill()
  g.fillRect(650, 880, 190, 160)
  g.beginPath()
  g.moveTo(632, 884)
  g.lineTo(690, 806)
  g.lineTo(800, 806)
  g.lineTo(858, 884)
  g.fill()
  g.fillRect(676, 770, 26, 60)
  g.fillRect(790, 770, 26, 60)
  g.fillStyle = '#ffd98a'
  g.fillRect(688, 920, 30, 42)
  // One thorn tree, leaning away from the wind.
  g.strokeStyle = '#0a262c'
  g.lineWidth = 16
  g.beginPath()
  g.moveTo(380, 1190)
  g.quadraticCurveTo(400, 1090, 500, 1040)
  g.stroke()
  g.lineWidth = 7
  for (const [x, y, a, b] of [[420, 1096, 540, 1090], [450, 1066, 560, 1010], [480, 1048, 590, 1052], [500, 1040, 600, 990]] as const) {
    g.beginPath()
    g.moveTo(x, y)
    g.quadraticCurveTo((x + a) / 2, y - 14, a, b)
    g.stroke()
  }
  heading(g, ['Wuthering', 'Heights'], 220, 150, '#e6f3e6')
  byline(g, 'Emily Brontë', 1400, '#e6f3e6')
}
