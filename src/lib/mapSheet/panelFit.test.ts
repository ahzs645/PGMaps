import { describe, expect, it } from 'vitest'
import type { DrawOp } from './drawOps'
import { opsChars, opsReach, panelNeed } from './panelFit'

/** A panel of `rows` text rows, 10 apart, that leaves out rows it has no room for. */
const rows =
  (count: number) =>
  (rect: { x: number; y: number; w: number; h: number }): DrawOp[] => {
    const fit = Math.floor((rect.h - 5) / 10)
    return Array.from({ length: Math.min(count, fit) }, (_, i) => ({
      op: 'text' as const,
      x: rect.x,
      y: rect.y + 10 * (i + 1),
      text: `Row ${i}`,
      size: 8,
      color: '#000',
    }))
  }

describe('panel fit', () => {
  it('counts what is printed and how far it reaches', () => {
    const ops = rows(3)({ x: 0, y: 0, w: 100, h: 100 })
    expect(opsChars(ops)).toBe(12)
    expect(opsReach(ops, 'column')).toBeCloseTo(32)
  })

  it('finds the shortest length that prints every row', () => {
    const need = panelNeed(rows(4), { x: 0, y: 0, w: 100, h: 20 }, 'column', 200, 1)
    expect(need.cannot).toBe(false)
    expect(need.length).toBeGreaterThanOrEqual(45)
    expect(need.length).toBeLessThan(47)
  })

  it('says when even the whole run cannot hold it', () => {
    // Rows drawn whatever the room, past the panel's end.
    const all = (rect: { x: number; y: number; w: number; h: number }) => rows(40)({ ...rect, h: 1000 })
    expect(panelNeed(all, { x: 0, y: 0, w: 100, h: 20 }, 'column', 200, 1)).toEqual({ length: 200, cannot: true })
  })
})
