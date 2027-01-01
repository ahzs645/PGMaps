import { act, create } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { optionsFromChildren } from '@/components/ui/styled-select'
import type { Cloud } from '../../cloud'
import type { PanelSession } from '../../panelSession'
import { TILE_METRICS, type TileMetric, type TilePair } from '../../tileMetrics'
import { prepareDates } from './dateData'
import { DatesView } from './DatesView'
import { acceptanceTotals, dateTileScale, formatDifference, matchDateTiles, tileDifference } from './dateTiles'
import { TileComparison } from './TileComparison'

provideWindowTimers()

// Small constructed values on the documented grid. The offsets reflect the two tables' actual origins.
function sample(id: '3792' | '3793', extraShift = 0): Cloud {
  const pre = id === '3792'
  const west = (pre ? 402049.552375 : 402049.55244897166) + extraShift
  const south = pre ? 5693542.12155 : 5693542.121584993
  const blank = Object.fromEntries(TILE_METRICS.map(({ key }) => [key, null])) as Record<TileMetric, null>
  const tiles: TilePair[] = Array.from({ length: 16 }, (_, i) => {
    const x = i % 4,
      y = Math.floor(i / 4)
    const row = {
      ...blank,
      tile_id: i + 1,
      tile_xmin: west + x * 20,
      tile_ymin: south + y * 20,
      edge_tile: x === 0 || x === 3 || y === 0 || y === 3,
      gap_fraction: pre ? 0.0175 : 0.571,
      metric_height_upper_m: pre ? 31 : 28,
      n_seg_total: 100,
    }
    return { fm: { ...row, n_trees: (pre ? 40 : 15) + i }, sat: { ...row, n_trees: (pre ? 34 : 18) + i } }
  })
  return {
    id,
    label: id,
    source: 'fixture',
    sourceCount: 1,
    crs: 26911,
    origin: [402050, 5693542],
    size: 80,
    ids: Uint32Array.of(1),
    positions: Float32Array.of(1, 1, 1),
    heightRange: [1, 1],
    models: [],
    tiles: tiles.reverse(),
  }
}
const pre = sample('3792'),
  post = sample('3793')
const pair = prepareDates(post, pre)
const data = matchDateTiles(pair)!

describe('Full-run structural tiles by date', () => {
  it('remembers a tile, measurement and model difference without adding them to the shared code', async () => {
    const session: PanelSession = { initialHash: '' }
    let renderer!: ReturnType<typeof create>
    const mount = () =>
      act(async () => {
        renderer = create(<DatesView cloud={pre} other={post} initial="tiles" session={session} />)
      })
    const control = (label: string) => renderer.root.findByProps({ 'aria-label': label })
    const difference = () =>
      control('Tile model for both dates')
        .findAllByType('button')
        .find((b) => b.children.includes('FM − SAT'))!
    await mount()
    await act(async () => control('Structural measurement').props.onChange({ target: { value: 'tree_height_mean' } }))
    await act(async () => control('Selected tile on both dates').props.onChange({ target: { value: '13' } }))
    await act(async () => difference().props.onClick())
    await act(async () => renderer.unmount())
    await mount()
    expect(control('Selected tile on both dates').props.value).toBe(13)
    expect(control('Structural measurement').props.value).toBe('tree_height_mean')
    expect(difference().props['aria-pressed']).toBe(true)
    expect(session.code).toBe('&product=tiles')
    await act(async () => renderer.unmount())
  })
  it('matches both models by verified positions and tile IDs, independent of table order', () => {
    expect(data.maxOffset).toBeCloseTo(0.00008183, 8)
    expect(data.grids.map((rows) => rows[0].fm.tile_id)).toEqual([1, 1])
    expect(data.grids.map((rows) => rows.filter((p) => p.sat.edge_tile).length)).toEqual([12, 12])
    expect(pre.tiles![0].fm.tile_id).toBe(16)
    expect(matchDateTiles(prepareDates({ ...pre, tiles: undefined }, post))).toBeNull()
    expect(() => matchDateTiles(prepareDates(pre, sample('3793', 0.002)))).toThrow(/1 mm/)
    const bad = sample('3792')
    bad.tiles![0].sat.tile_xmin += 0.1
    expect(() => matchDateTiles(prepareDates(bad, post))).toThrow(/geometry/)
  })
  it('uses a common complete domain and signed model differences, separate from the date direction', () => {
    const fm = dateTileScale(data, 'n_trees', 'fm')
    expect(fm.scale!.domain).toEqual([15, 55])
    const gap = dateTileScale(data, 'n_trees', 'delta')
    expect(gap.scale!.domain).toEqual([-6, 6])
    expect(gap.values[0][0]).toBe(6)
    expect(gap.values[1][0]).toBe(-3)
    expect(tileDifference(fm.values[0][5], fm.values[1][5])).toBe(-25)
    expect(formatDifference('gap_fraction', tileDifference(0.0175, 0.571))).toBe('+55.35 pp')
    expect(formatDifference('tree_crownarea_mean', -7.112)).toBe('-7.11 m²')
    expect(formatDifference('tree_volume_mean', 0.003)).toBe('+0.003 m³')
    expect(formatDifference('height_mean', tileDifference(null, 0))).toBe('No data')
    expect(dateTileScale(data, 'tree_height_mean', 'fm').scale).toBeNull()
    expect(acceptanceTotals(data.grids[0])).toEqual({ fm: 760, sat: 664, delta: 96 })
    const missing = sample('3792')
    missing.tiles![1].sat.n_trees = null
    expect(acceptanceTotals(missing.tiles!)).toEqual({ fm: 760, sat: null, delta: null })
  })
  it('links both grid selections and offers all measurements and model controls', async () => {
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(
        <TileComparison data={data} pair={pair}>
          Comparison
        </TileComparison>,
      )
    })
    const root = renderer!.root
    const control = (s: string) => root.findByProps({ 'aria-label': s })
    const cells = (id: number) => root.findAllByType('g').filter((t) => t.props['data-tile-id'] === id)
    expect(cells(6).map((c) => c.props['aria-pressed'])).toEqual([true, true])
    await act(async () => cells(1)[1].props.onClick({ stopPropagation: () => {}, currentTarget: { focus: () => {} } }))
    expect(cells(1).map((c) => c.props['aria-pressed'])).toEqual([true, true])
    expect(optionsFromChildren(control('Structural measurement').props.children)).toHaveLength(27)
    const press = (label: string) =>
      act(async () =>
        root
          .findAllByType('button')
          .find((b) => b.children.includes(label))!
          .props.onClick(),
      )
    await press('FM − SAT')
    expect(cells(1).map((c) => c.props['aria-label'].split(' · ')[2])).toEqual(['FM − SAT +6', 'FM − SAT -3'])
    await act(async () => control('Map Canopy gaps').props.onClick())
    expect(root.findAllByProps({ 'aria-label': 'Tile model for both dates' })).toHaveLength(0)
    expect(root.findByProps({ role: 'status' }).findByType('strong').children.join('')).toBe('+55.35 pp')
    await act(async () => renderer!.unmount())
  })
})
