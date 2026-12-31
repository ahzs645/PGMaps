import { describe, expect, it } from 'vitest'
import { PROFILE_COLUMNS, PROFILE_WORKSPACES, type ProfileKind } from './profileWorkspace'

describe.each<ProfileKind>(['operator', 'area', 'formation'])('BCER %s profile workspace', (kind) => {
  const columns = PROFILE_COLUMNS[kind]

  it('places every panel but the list beside the profile once', () => {
    const placed = columns.flatMap((column) => column.panes.map((pane) => pane.id))
    expect(['index', ...placed].sort()).toEqual(PROFILE_WORKSPACES[kind].panes.map((pane) => pane.id).sort())
  })

  it('fits a short desktop window under the profile header, and stacks on a phone', () => {
    for (const column of columns) {
      expect(column.panes.reduce((sum, pane) => sum + (pane.min ?? 0), 0)).toBeLessThanOrEqual(460)
      for (const pane of column.panes) expect(pane.stackedHeight).toEqual(expect.any(Number))
    }
  })
})
