import { useLayoutEffect } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from '../cloud'
import { pairTiles, TILE_METRICS, type PlotTile } from '../tileMetrics'
import { rasterCode, tilesFromLink } from './rasterSettings'
import { StackReading } from './StackReading'
import { TileDetails, type TileActions } from './TileDetails'
import { metricPatch } from './OverlayControls'
import { STACK_PICKS, useRasterStack, type RasterStack } from './useRasterStack'

provideWindowTimers()
vi.mock('@/components/ui/info-tip', () => ({ InfoTip: () => null }))

/** Tile n has n trees by ForestMamba and 4 by SegmentAnyTree. Tile 3 has no gap fraction. */
function plot(side: 4 | 5): Cloud {
  const rows = Array.from({ length: side * side }, (_, i) => {
    const x = i % side,
      y = Math.floor(i / side)
    return {
      ...Object.fromEntries(TILE_METRICS.map(({ key }) => [key, null])),
      tile_id: i + 1,
      tile_xmin: x * 20,
      tile_ymin: y * 20,
      edge_tile: x === 0 || x === side - 1 || y === 0 || y === side - 1,
      n_trees: i + 1,
      gap_fraction: i === 2 ? null : i / 100,
    } as PlotTile
  })
  return {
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
    models: [{ id: 'fm', label: 'ForestMamba', instance: Int32Array.of(1, 1, 2), semantic: Uint8Array.of(1, 1, 1) }],
    tiles: pairTiles({ fm: rows, sat: rows.map((row) => ({ ...row, n_trees: 4 })) }),
  }
}

let view: ReactTestRenderer
let rasters: RasterStack
let actions: TileActions | undefined
function open(cloud: Cloud, link = '', wanted = false) {
  function Host() {
    const now = useRasterStack(cloud, link, wanted)
    useLayoutEffect(() => {
      rasters = now
    })
    const sheet = now.sheets.find((s) => s.tile)
    return (
      <>
        <StackReading rasters={now} tileActions={actions} onClose={() => now.setCentre(null)} />
        {sheet && (
          <TileDetails
            cloud={cloud}
            sheet={sheet}
            rasters={now}
            onMetric={(metric) => now.update('tiles', metricPatch(cloud, metric, sheet.tile!.mode))}
          />
        )}
      </>
    )
  }
  act(() => {
    view = create(<Host />)
  })
}
const text = (node: unknown): string =>
  typeof node === 'string' || typeof node === 'number'
    ? String(node)
    : Array.isArray(node)
      ? node.map(text).join('')
      : node && typeof node === 'object' && 'children' in node
        ? text((node as { children: unknown }).children)
        : ''
const buttons = () => view.root.findAllByType('button')
const press = (label: string) =>
  act(() =>
    buttons()
      .find((b) => text(b).includes(label))!
      .props.onClick(),
  )
const reading = () => text(view.root.findByProps({ 'aria-label': 'Raster inspection' }))
const tileSheet = () => rasters.sheets.find((s) => s.tile)!
const shown = () => rasters.sheets.filter((s) => s.visible).map((s) => s.id)

afterEach(() => {
  actions = undefined
  act(() => view?.unmount())
})

describe('switching rasters one by one', () => {
  it('names what a plot has before gridding it, and applies a switch once the grids are there', () => {
    open(plot(4))
    expect(rasters.ready).toBe(false)
    expect(rasters.products).toBeNull()
    expect(rasters.kinds).toEqual(['surface', 'canopy', 'tiles'])
    act(() => rasters.toggle('tiles'))
    expect(rasters.ready).toBe(true)
    expect(shown()).toEqual(['tiles'])
    expect(rasters.active?.id).toBe('tiles')
    expect(rasters.isShown('tiles')).toBe(true)
  })
  it('leaves the other sheets, their order and their styles alone', () => {
    open(plot(4), '', true)
    act(() => rasters.update('tiles', { ramp: 'Turbo' }))
    const order = rasters.sheets.map((s) => s.id)
    act(() => rasters.toggle('canopy'))
    act(() => rasters.toggle('tiles'))
    expect(shown()).toEqual(['chm', 'tiles'])
    act(() => rasters.toggle('canopy'))
    expect(shown()).toEqual(['tiles'])
    act(() => rasters.toggle('tiles', true))
    expect(shown()).toEqual(['tiles'])
    expect(rasters.sheets.map((s) => s.id)).toEqual(order)
    expect(tileSheet().ramp).toBe('Turbo')
    act(() => rasters.toggle('terrain'))
    expect(shown()).toEqual(['tiles'])
  })
  it('does nothing on a local file', () => {
    open({ ...plot(4), id: 'local', tiles: undefined, local: {} } as Cloud)
    act(() => rasters.toggle('surface'))
    expect(rasters.kinds).toEqual([])
    expect(rasters.products).toBeNull()
  })
})

describe('tile details', () => {
  it.each([4, 5] as const)('selects the same tile from the list and from the scene on a grid of side %i', (side) => {
    open(plot(side), '', true)
    act(() => rasters.toggle('tiles'))
    for (const tile of [1, side, side + 2, side * side]) {
      act(() => rasters.selectTile(tile))
      expect(rasters.tile).toBe(tile)
      // The number on the sheet is the number of trees of its own tile.
      expect(reading()).toContain('Tile ' + tile)
      expect(reading()).toContain('SegmentAnyTree4')
    }
    const cell = Array.from({ length: 200 }, (_, i) => i).find((i) => rasters.stack!.pick(i))!
    act(() => void rasters.pick(STACK_PICKS + cell))
    expect(rasters.tile).not.toBeNull()
    const { tile } = rasters
    act(() => rasters.selectTile(null))
    expect(rasters.tile).toBeNull()
    act(() => rasters.selectTile(tile))
    expect(rasters.tile).toBe(tile)
  })
  it('ranks by the chosen metric, keeps tiles without data last and marks the masked ones', () => {
    open(plot(4), '', true)
    const rows = () => view.root.findAllByType('li').map(text)
    expect(rows()[0]).toContain('Tile 16')
    press('Tile 7')
    expect(rasters.tile).toBe(7)
    press('Tile 7')
    expect(rasters.tile).toBeNull()
    act(() => rasters.selectTile(7))
    press('Canopy gaps')
    expect(tileSheet().tile?.key).toBe('gap_fraction')
    expect(rasters.tile).toBe(7)
    expect(rows()[15]).toBe('Tile 3No data')
    act(() => rasters.update('tiles', { range: [0, 5], mask: true }))
    expect(rows()[0]).toMatch(/masked$/)
    expect(rows()[14]).not.toMatch(/masked/)
  })
  it('hands the picked tile to the scene and the survey', () => {
    actions = { showReturns: vi.fn(), detail: vi.fn() }
    open(plot(5), '', true)
    act(() => rasters.toggle('tiles'))
    act(() => rasters.selectTile(8))
    press('Show only its returns')
    press('Open detailed sample')
    expect(actions.showReturns).toHaveBeenCalledWith(8)
    expect(actions.detail).toHaveBeenCalledWith(8)
  })
})

describe('links of the former tile page', () => {
  const base = '#v=1&plot=3792&view=tiles&model=fm&color=height'
  it('opens the tile layer alone with its metric, comparison, limits and tile', () => {
    const cloud = plot(4)
    const link = tilesFromLink(cloud, base + '&metric=n_trees&compare=delta&tile=6&tileRange=-2,5')!
    expect(rasterCode(cloud, link)).toBe(link.replace('#plot=3792&panel=rasters', ''))
    open(cloud, base + '&metric=n_trees&compare=delta&tile=6&tileRange=-2,5')
    expect(shown()).toEqual(['tiles'])
    expect(tileSheet()).toMatchObject({ range: [-2, 5], mask: true, ramp: 'Spectral' })
    expect(tileSheet().tile).toMatchObject({ key: 'n_trees', mode: 'delta' })
    expect(rasters.tile).toBe(6)
    const code = rasters.code({ visible: false, colour: 'height', size: 2 })
    expect(code).toContain('rsTile=6')
    act(() => view.unmount())
    open(cloud, '#plot=3792&panel=rasters' + code)
    expect(rasters.tile).toBe(6)
    expect(tileSheet().range).toEqual([-2, 5])
  })
  it('uses the limits and the tile that page started with when the link has none', () => {
    const cloud = plot(5)
    open(cloud, '#plot=nazko&view=tiles&metric=gap_fraction&compare=sat&tileRange=50,80')
    expect(tileSheet().tile).toMatchObject({ key: 'gap_fraction', mode: 'fm' })
    expect(tileSheet().mask).toBe(false)
    expect(tileSheet().range![0]).toBeGreaterThan(0)
    expect(tileSheet().range![1]).toBeLessThan(24)
    expect(rasters.tile).toBe(13)
  })
  it('leaves every other link alone and refuses a tile that does not exist', () => {
    const cloud = plot(4)
    for (const link of ['', '#plot=3792', '#plot=nazko&view=tiles', '#view=tiles&panel=counts', '#view=points'])
      expect(tilesFromLink(cloud, link), link).toBeNull()
    expect(tilesFromLink({ ...cloud, tiles: undefined }, base)).toBeNull()
    expect(rasterCode(cloud, '#panel=rasters&rsTile=17')).toBe('')
    expect(rasterCode(cloud, '#panel=rasters&rsTile=16')).toBe('&rsTile=16')
    expect(rasterCode({ ...cloud, tiles: undefined }, '#panel=rasters&rsTile=1')).toBe('')
  })
})
