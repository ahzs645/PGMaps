import { describe, expect, it } from 'vitest'
import { FIELD_SIDE_PANEL, IMAGERY_PORTRAIT, resolveSheet } from './layout'
import {
  arrangePanels,
  fitPanelShares,
  mapScaleBarBox,
  movePanel,
  movePanelBoundary,
  MIN_PANEL_SHARE,
  northArrowBox,
  panelAxis,
  panelOrder,
  panelShares,
  parseSheetLayout,
} from './sheetLayout'

const field = resolveSheet(FIELD_SIDE_PANEL, 'tabloid')

describe('sheet layout', () => {
  it('reads only what it knows', () => {
    expect(parseSheetLayout(null)).toEqual({})
    expect(
      parseSheetLayout({
        north: { at: [0.5, 2], style: 'compass' },
        scale: { at: 'x', style: 'wavy' },
        panels: { order: ['legend', 'nope', 'legend', 'footer'], sizes: { legend: 0.5, footer: -1, x: 0.2 } },
      }),
    ).toEqual({
      north: { at: [0.5, 1], style: 'compass' },
      panels: { order: ['legend', 'footer'], sizes: { legend: 0.5 } },
    })
  })

  it('finds the run the panels share', () => {
    expect(panelAxis(field.panels)).toBe('column')
    expect(panelAxis(resolveSheet(IMAGERY_PORTRAIT, 'tabloid').panels)).toBe('row')
  })

  it('keeps the template with no edits', () => {
    expect(arrangePanels(field.panels, undefined)).toEqual(field.panels)
    expect(panelOrder(field.panels)).toEqual(['blockInfo', 'legend', 'roadTable', 'footer'])
  })

  it('reorders panels down the column inside the template’s run, keeping each one’s size', () => {
    const layout = movePanel(field.panels, undefined, 'roadTable', -1)
    expect(panelOrder(field.panels, layout)).toEqual(['blockInfo', 'roadTable', 'legend', 'footer'])
    const arranged = arrangePanels(field.panels, layout)
    const rect = (id: string) => arranged.find((p) => p.id === id)!.rect
    const before = (id: string) => field.panels.find((p) => p.id === id)!.rect
    expect(rect('blockInfo').y).toBeCloseTo(before('blockInfo').y)
    expect(rect('roadTable').h).toBeCloseTo(before('roadTable').h)
    expect(rect('roadTable').y).toBeCloseTo(before('blockInfo').y + before('blockInfo').h)
    expect(rect('footer').y + rect('footer').h).toBeCloseTo(before('footer').y + before('footer').h)
  })

  it('moves a boundary between two panels, never below the smallest share', () => {
    const grown = movePanelBoundary(field.panels, undefined, 0, 0.1)
    const shares = panelShares(field.panels)
    const next = panelShares(field.panels, grown)
    expect(next.blockInfo).toBeCloseTo(shares.blockInfo + 0.1)
    expect(next.legend).toBeCloseTo(shares.legend - 0.1)
    const squeezed = panelShares(field.panels, movePanelBoundary(field.panels, undefined, 0, -1))
    expect(squeezed.blockInfo).toBeCloseTo(MIN_PANEL_SHARE, 5)
  })

  it('places the arrow and the bar inside the map', () => {
    const own = northArrowBox(field.frame, 1, 60)
    expect(own.cx).toBeLessThan(field.frame.x + field.frame.w / 4)
    const moved = northArrowBox(field.frame, 1, 60, { north: { at: [1, 0] } })
    expect(moved.cx + moved.width / 2).toBeCloseTo(field.frame.x + field.frame.w)
    expect(moved.top).toBeCloseTo(field.frame.y)
    expect(mapScaleBarBox(field.frame, 1, {})).toBeNull()
    const bar = mapScaleBarBox(field.frame, 1, { scale: { at: [1, 1] } })!
    expect(bar.x + bar.w).toBeCloseTo(field.frame.x + field.frame.w)
    expect(mapScaleBarBox(field.frame, 1, { scale: { at: [0.5, 0.5], style: 'none' } })).toBeNull()
  })

  it('fits shares to what each panel needs, from the room others spare', () => {
    const fitted = fitPanelShares({ a: 0.2, b: 0.1, c: 0.7 }, { a: 0.1, b: 0.3, c: 0.2 })
    expect(fitted.b).toBeCloseTo(0.3)
    expect(fitted.a + fitted.b + fitted.c).toBeCloseTo(1)
    expect(fitted.a).toBeGreaterThanOrEqual(0.1 - 1e-9)
    // Asking for more than the run: each keeps its need, scaled alike.
    const over = fitPanelShares({ a: 0.5, b: 0.5 }, { a: 0.9, b: 0.6 })
    expect(over.a / over.b).toBeCloseTo(0.9 / 0.6)
    expect(parseSheetLayout({ panels: { fit: true } })).toEqual({ panels: { fit: true } })
  })
})
