import { describe, expect, it } from 'vitest'
import { parseTilePanels, serializeTilePanels, tilePanelsEdited } from '@/components/ui/tiled-workspace'
import { PLANNING_WORKSPACE as workspace } from './workspace'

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
      expect(tilePanelsEdited(workspace, preset.id, reopened)).toBe(preset.id !== 'map-stand')
    }
  })

  it('recovers a usable layout when all saved panes are missing', () => {
    expect(parseTilePanels(workspace, 'map-trend', { visible: ['missing'] })).toEqual(['table', 'stand'])
  })

  it('keeps the hidden list format for workspaces without optional additions', () => {
    const original = { ...workspace, panes: workspace.panes.filter((pane) => !pane.optIn) }
    expect(JSON.parse(serializeTilePanels(original, ['map']))).toEqual(['map'])
  })
})
