import { describe, expect, it } from 'vitest'
import { BCER_DASHBOARD, BCER_DASHBOARD_COLUMNS } from './workspace'

describe('BCER dashboard workspace', () => {
  it('places every panel once and leaves something to show in every preset', () => {
    const placed = BCER_DASHBOARD_COLUMNS.flatMap((column) => column.panes.map((pane) => pane.id))
    expect([...placed].sort()).toEqual(BCER_DASHBOARD.panes.map((pane) => pane.id).sort())
    for (const preset of BCER_DASHBOARD.presets) expect(preset.hidden.length).toBeLessThan(placed.length)
  })

  it('fits the least heights of every column in a short desktop window', () => {
    // 1280 x 720 leaves the panes about 590 px under the site bar and the header.
    for (const column of BCER_DASHBOARD_COLUMNS)
      expect(column.panes.reduce((sum, pane) => sum + (pane.min ?? 0), 0)).toBeLessThanOrEqual(560)
  })
})
