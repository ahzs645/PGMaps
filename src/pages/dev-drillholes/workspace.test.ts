import { describe, expect, it } from 'vitest'
import { arrange, WORKSPACE, type Pane } from './workspace'

const seen = (hidden: readonly Pane[], hasHole: boolean, wide = true) => {
  const { columns, hidden: gone } = arrange(hidden, hasHole, wide)
  return columns.flatMap(({ panes }) => panes.map(({ id }) => id)).filter((id) => !gone.includes(id))
}

describe('the panes on screen', () => {
  it.each(WORKSPACE.presets.map(({ id, hidden }) => [id, hidden] as const))(
    '%s always leaves something to choose a hole from, and shows its own panes with one',
    (_, hidden) => {
      const before = seen(hidden, false)
      expect(before.length).toBeGreaterThan(0)
      expect(before.every((pane) => pane === 'map' || pane === 'table')).toBe(true)
      expect(seen(hidden, true).sort()).toEqual(
        WORKSPACE.panes
          .map(({ id }) => id)
          .filter((id) => !hidden.includes(id))
          .sort(),
      )
    },
  )

  it('puts the hole before the list on a phone', () => {
    expect(seen([], true, false)).toEqual(['underground', 'log', 'charts', 'map', 'table'])
  })
})
