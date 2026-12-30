import { expect, test } from 'vitest'
import { thinRows } from '../../src/scene/layout.ts'
import { tokenize } from '../../src/scene/words.ts'

/**
 * Rows judged by eye and written down here, so the rule for a chopped line is not only graded by itself.
 * A row is thin when it holds one or two short words, the row above or below is more than twice as wide, and both would fit in one.
 */
const thin = (width: number, rows: [string, number][], turn = false) => {
  const toks = tokenize(rows.map(([t]) => t).join(' '), [])
  let a = 0
  return thinRows(toks, rows.map(([t, w]) => { const b = a + t.split(' ').length; const row = [a, b, w] as [number, number, number]; a = b; return row }), width, turn)
}

test('rows written by hand are judged as a reader would judge them', () => {
  // One or two short words over or under a long row, with room for both in one.
  expect(thin(1000, [['He was', 200], ['six feet two and never knew', 700]])).toBe(1)
  expect(thin(1000, [['She had never once told him', 700], ['a lie.', 150]])).toBe(1)
  expect(thin(1000, [['The door', 220], ['had been open since the storm', 600], ['and cold.', 210]])).toBe(2)
  // The two would not fit in one row.
  expect(thin(900, [['He was', 200], ['six feet two and never knew', 700]])).toBe(0)
  // The short row is about half as wide as the other, so nothing looks chopped.
  expect(thin(1200, [['Come home', 400], ['before the tide does', 700]])).toBe(0)
  // Three words, or a long one, can hold a row.
  expect(thin(1200, [['He was so', 300], ['six feet two and never knew', 700]])).toBe(0)
  expect(thin(1200, [['Nevertheless', 300], ['six feet two and never knew', 700]])).toBe(0)
  // In a conversation a short answer is a row of its own.
  expect(thin(1000, [['He was', 200], ['six feet two and never knew', 700]], true)).toBe(0)
})
