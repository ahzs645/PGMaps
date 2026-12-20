import { describe, expect, it } from 'vitest'
import { parseTilePanels, serializeTilePanels, tilePanelsEdited } from '@/components/ui/tiled-workspace'
import { PLANNING_WORKSPACE as workspace, planningColumns, presetStandView } from './workspace'

describe('stand dynamics workspace', () => {
  it('keeps existing presets and custom layouts unchanged on upgrade', () => {
    expect(parseTilePanels(workspace, 'map-trend', ['table'])).toEqual(['table', 'stand'])
    expect(parseTilePanels(workspace, 'all', [])).toEqual(['stand'])
    expect(parseTilePanels(workspace, 'all', ['trend', 'map'])).toEqual(['map', 'trend', 'stand'])
    expect(parseTilePanels(workspace, 'map-stand', null)).toEqual(['trend', 'table'])
  })

  it('remembers an explicitly opened stand alongside any combination of results', () => {
    for (const preset of workspace.presets) {
      const hidden = preset.hidden.filter((pane) => pane !== 'stand')
      const saved = JSON.parse(serializeTilePanels(workspace, hidden))
      const reopened = parseTilePanels(workspace, preset.id, saved)
      expect(reopened).toEqual(hidden)
      expect(tilePanelsEdited(workspace, preset.id, reopened)).toBe(preset.hidden.includes('stand'))
    }
  })

  it('keeps the map mounted and shows two distinct panels in the focused layouts', () => {
    const normal = planningColumns(false)
    const compare = planningColumns(true)
    expect(compare[0].panes[0]).toEqual(normal[0].panes[0])
    for (const columns of [normal, compare]) {
      expect(columns.flatMap((c) => c.panes.map((p) => p.id)).sort()).toEqual(workspace.panes.map((p) => p.id).sort())
    }
    for (const id of ['graphs', 'tables'] as const) {
      const hidden = parseTilePanels(workspace, id, null)
      const visible = compare.map((c) => c.panes.map((p) => p.id).filter((pane) => !hidden.includes(pane)))
      expect(visible).toEqual([['stand'], [id === 'graphs' ? 'trend' : 'table']])
      expect(presetStandView(id)).toBe(id === 'graphs' ? 'graph' : 'tables')
    }
    expect(presetStandView('map-stand')).toBeUndefined()
  })

  it('recovers a usable layout when all saved panes are missing', () => {
    expect(parseTilePanels(workspace, 'map-trend', { visible: ['missing'] })).toEqual(['table', 'stand'])
  })

  it('keeps the hidden list format for workspaces without optional additions', () => {
    const original = { ...workspace, panes: workspace.panes.filter((pane) => !pane.optIn) }
    expect(JSON.parse(serializeTilePanels(original, ['map']))).toEqual(['map'])
  })
})
