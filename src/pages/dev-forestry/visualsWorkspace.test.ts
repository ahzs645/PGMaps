import { describe, expect, it } from 'vitest'
import { tilePanelsEdited } from '@/components/ui/tiled-workspace'
import { VISUALS_WORKSPACE, visibleVisualsPanes, visualsPaneWindow } from './visualsWorkspace'

describe('visual-quality workspace', () => {
  it('withholds the road view until it opens and the summary until a run exists', () => {
    expect(visibleVisualsPanes([], { road: false, summary: false })).toEqual(['road', 'summary'])
    expect(visibleVisualsPanes([], { road: false, summary: true })).toEqual(['road'])
    expect(visibleVisualsPanes([], { road: true, summary: true })).toEqual([])
  })
  it('falls back to the map when a layout leaves nothing to show', () => {
    // "Road view only" before the road view opens.
    expect(visibleVisualsPanes(['map', 'summary'], { road: false, summary: true })).toEqual(['road', 'summary'])
    expect(visibleVisualsPanes(['map', 'summary'], { road: true, summary: true })).toEqual(['map', 'summary'])
  })
  it('notices panels changed in a preset', () => {
    expect(tilePanelsEdited(VISUALS_WORKSPACE, 'map', ['summary', 'road'])).toBe(false)
    expect(tilePanelsEdited(VISUALS_WORKSPACE, 'map-road', [])).toBe(true)
  })
  describe('opening a pane in another window', () => {
    const open = { phone: false, available: { road: true, summary: true }, engine: null }
    it('offers every pane on a computer, moving it rather than copying it', () => {
      for (const pane of VISUALS_WORKSPACE.panes) expect(visualsPaneWindow(pane.id, open)?.unavailable).toBeUndefined()
      expect(visualsPaneWindow('map', open)?.note).toMatch(/stops drawing it/)
      expect(visualsPaneWindow('road', open)?.note).toMatch(/built again there.*stops drawing them/)
    })
    it('offers none on a phone', () => {
      for (const pane of VISUALS_WORKSPACE.panes)
        expect(visualsPaneWindow(pane.id, { ...open, phone: true })).toBeNull()
    })
    it('says why the road view cannot move while another engine draws it or while it is closed', () => {
      expect(visualsPaneWindow('road', { ...open, engine: 'Nanite Forest' })?.unavailable).toMatch(
        /^Nanite Forest draws the road view.*Renderer to PGMaps/,
      )
      expect(visualsPaneWindow('road', { ...open, available: { road: false, summary: true } })?.unavailable).toMatch(
        /Open the road view first/,
      )
      // The plan and the summary do not depend on the renderer.
      expect(visualsPaneWindow('map', { ...open, engine: 'Nanite Forest' })?.unavailable).toBeUndefined()
      expect(visualsPaneWindow('summary', { ...open, engine: 'Nanite Forest' })?.unavailable).toBeUndefined()
    })
    it('holds the summary until a run', () => {
      expect(visualsPaneWindow('summary', { ...open, available: { road: true, summary: false } })?.unavailable).toMatch(
        /Run visibility/,
      )
    })
  })
})
