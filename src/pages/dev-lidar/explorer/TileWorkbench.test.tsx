import { act, create } from 'react-test-renderer'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from './cloud'
import { TileMap } from './TileMap'
import { TileWorkbench } from './TileWorkbench'
import { pairTiles, TILE_METRICS, type PlotTile } from './tileMetrics'
import { useScene, type SceneController } from './useScene'

provideWindowTimers()

vi.mock('./TileMap', () => ({ TileMap: () => null }))
vi.mock('@/components/ui/info-tip', () => ({ InfoTip: () => null }))
vi.mock('./DisplayControls', () => ({ ScaleBar: () => null, Interval: () => null, SELECT: '', ACTION: '' }))

function workbench(side: 4 | 5, hash = '') {
  const rows = Array.from({ length: side * side }, (_, i) => {
    const x = i % side
    const y = Math.floor(i / side)
    return {
      ...Object.fromEntries(TILE_METRICS.map(({ key }) => [key, null])),
      tile_id: i + 1,
      tile_xmin: x * 20,
      tile_ymin: y * 20,
      edge_tile: x === 0 || x === side - 1 || y === 0 || y === side - 1,
      n_trees: i,
      gap_fraction: i / 100,
    } as PlotTile
  })
  const cloud: Cloud = {
    id: side === 4 ? '3792' : 'nazko',
    label: 'Synthetic plot',
    crs: side === 4 ? 26911 : 3005,
    source: 'fixture',
    sourceCount: 3,
    origin: [0, 0],
    size: side * 20,
    heightRange: [2, 6],
    positions: Float32Array.of(1, 2, 2, 22, 4, 4, 26, 6, 6),
    ids: Uint32Array.of(14, 27, 40),
    tileIds: Uint8Array.of(1, 2, 2),
    models: [{ id: 'fm', label: 'ForestMamba', instance: Int32Array.of(1, 1, 2) }],
    tiles: pairTiles({ fm: rows, sat: rows.map((row) => ({ ...row, n_trees: 4 })) }),
  }
  function Host() {
    const c = useScene(cloud, '#view=tiles&tile=1' + hash)
    return <TileWorkbench c={c} attach={() => undefined} />
  }
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(<Host />)
  })
  onTestFinished(() => {
    act(() => renderer.unmount())
  })
  const { root } = renderer
  const scene = () => root.findByType(TileWorkbench).props.c as SceneController
  const map = () => root.findByType(TileMap).props
  const select = (id: number) => act(() => map().onSelect(id))
  return { scene, map, select }
}

describe('Structural metrics selection', () => {
  it.each([4, 5] as const)('retains map colours, point filters and guides on a grid of side %i', (side) => {
    const { scene, map, select } = workbench(side)
    const first = scene()
    const colors = map().colors
    select(2)
    expect(map().selected).toBe(2)
    expect(map().colors).toBe(colors)
    expect(scene().s.filters).toBe(first.s.filters)
    expect(scene().selection).toBe(first.selection)
    expect(scene().lines).toBe(first.lines)
    const state = scene().s
    select(2)
    expect(scene().s).toBe(state)
  })
  it('moves an active tile clip and retains other point filters', () => {
    const { scene, select } = workbench(4, '&clip=1&h=2,5')
    expect([...scene().selection.rows]).toEqual([0])
    select(2)
    expect(scene().s.filters.tile).toBe(2)
    expect([...scene().selection.rows]).toEqual([1])
  })
  it('refreshes colours for model, metric and percentage masks and keeps them on selection', () => {
    const { scene, map, select } = workbench(4)
    const fm = map().colors
    act(() => scene().patch({ compare: 'sat' }))
    expect(map().colors).not.toEqual(fm)
    act(() => scene().patch({ metric: 'gap_fraction', tileRange: [1, 10] }))
    const filtered = map().colors
    expect(map().mode).toBe('fm')
    expect(filtered[0]).toBe('#203446')
    expect(filtered[1]).not.toBe('#203446')
    select(2)
    expect(map().colors).toBe(filtered)
    act(() => scene().patch({ tileRange: null }))
    expect(map().colors[0]).not.toBe('#203446')
  })
})
