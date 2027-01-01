import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from '../cloud'
import { TILE_METRICS, type PlotTile } from '../tileMetrics'
import { BoundaryPlot } from './BoundaryPlot'
import { BoundaryView } from './BoundaryView'
import { boundaryFrame, evaluateBoundaries, inset, plotSquare, type XY } from './geometry'
import { boundaryGeoJSON, readBoundaryGeoJSON } from './geojson'

provideWindowTimers()

const cloud: Cloud = {
  id: 'demo',
  label: 'Demo',
  size: 10,
  crs: 3157,
  origin: [511000, 5971000],
  source: 'demo',
  sourceCount: 3,
  ids: new Uint32Array([7, 12, 0]),
  models: [],
  positions: new Float32Array([0, 0, 0, 2, 2, 7, 5, 5, 5]),
  heightRange: [0, 7],
}

describe('boundary editor', () => {
  it('uses the 20 m detail footprint without changing source coordinates, row order or world placement', () => {
    const tile = {
      ...Object.fromEntries(TILE_METRICS.map((m) => [m.key, null])),
      tile_id: 13,
      tile_xmin: 1000040,
      tile_ymin: 900040,
      edge_tile: false,
    } as PlotTile
    const detail: Cloud = {
      ...cloud,
      id: 'nazko',
      size: 100,
      crs: 3005,
      origin: [1000000, 900000],
      detailTile: 13,
      tiles: [{ fm: tile, sat: tile }],
      positions: new Float32Array([40, 40, 0, 42, 42, 7, 45, 45, 5]),
    }
    const frame = boundaryFrame(detail)
    expect(frame.ids).toBe(detail.ids)
    expect(frame.size).toBe(20)
    expect(frame.origin).toEqual([1000040, 900040])
    expect(frame.positions).toEqual(cloud.positions)
    expect(detail.positions[0]).toBe(40)
    const polygons = [inset(plotSquare(20), 1, 20)]
    expect(evaluateBoundaries(frame, polygons)).toMatchObject({ area: 324, mask: new Uint8Array([0, 1, 1]) })
    const text = boundaryGeoJSON(frame, polygons)
    expect(readBoundaryGeoJSON(frame, text)).toEqual(polygons)
    expect(() => readBoundaryGeoJSON(detail, text)).toThrow(/different plot/)
  })
  it('applies only completed shapes, restores history across views, and respects an external reset', () => {
    const apply = vi.fn<(mask: Uint8Array | null) => void>()
    const editor = (mask: Uint8Array | null) => <BoundaryView cloud={cloud} mask={mask} onApply={apply} />
    let view: ReturnType<typeof create>
    act(() => {
      view = create(editor(null))
    })
    const plot = () => view.root.findByType(BoundaryPlot).props
    const click = (label: string) =>
      act(() =>
        view.root
          .findAllByType('button')
          .find((b) => b.children.includes(label))!
          .props.onClick(),
      )
    const draw = (points: XY[]) => {
      for (const point of points) act(() => plot().add(point))
    }
    const sync = () => {
      const mask = apply.mock.calls.at(-1)![0]
      act(() => view.update(editor(mask)))
      return mask
    }
    try {
      draw([
        [1, 1],
        [9, 1],
        [1, 9],
      ])
      expect(apply).not.toHaveBeenCalled()
      click('Finish')
      const first = sync()
      expect(first).toEqual(new Uint8Array([0, 1, 1]))
      click('Exclude')
      draw([
        [1, 1],
        [4, 1],
        [1, 4],
      ])
      click('Finish')
      expect(sync()).toEqual(new Uint8Array([0, 0, 1]))
      act(() => view.update(<div />))
      sync()
      expect(plot().outlines).toHaveLength(2)
      click('Undo')
      expect(sync()).toEqual(first)
      click('Clear')
      expect(sync()).toBeNull()
      click('Undo')
      expect(sync()).toEqual(first)
      click('Clear')
      expect(sync()).toBeNull()
      click('Inset plot')
      expect(sync()).toEqual(first)
      act(() => view.update(editor(null)))
      expect(plot().outlines).toHaveLength(0)
      expect(plot().mask).toBeNull()
      draw([
        [1, 1],
        [9, 9],
        [1, 9],
        [9, 1],
      ])
      click('Finish')
      expect(view!.root.findByProps({ role: 'alert' }).children.join('')).toContain('crosses')
      expect(plot().mask).toBeNull()
      click('Cancel')
      expect(plot().draft).toEqual([])
    } finally {
      act(() => view.unmount())
    }
  })
})
