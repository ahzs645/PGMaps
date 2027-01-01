import { act, create } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from '../../cloud'
import type { PanelSession } from '../../panelSession'
import { cellCentre, type SurveyRasters } from '../../rasters/products'
import { prepareDates } from './dateData'
import { DatesView } from './DatesView'
import { cropGrid, gridDifference, matchDateRasters, pickGrid, stepGrid } from './dateRasters'
import { RasterComparison } from './RasterComparison'

provideWindowTimers()

type Grid = NonNullable<SurveyRasters['chm']>

function raster(dataset: 3792 | 3793, resolution: 1 | 0.5, values: (number | null)[]): Grid {
  const n = resolution === 1 ? 80 : 159
  const data = Array<number | null>(n * n).fill(null)
  values.forEach((v, i) => (data[i] = v))
  return {
    schema: 'revelstoke-raster-v1',
    dataset,
    crs: 'EPSG:26911',
    west: 402050,
    north: 5693622,
    width: n,
    height: n,
    resolution,
    noData: -999999,
    values: data,
  }
}
function cloud(dataset: 3792 | 3793): Cloud {
  const pre = dataset === 3792
  return {
    id: String(dataset),
    label: 'fixture',
    crs: 26911,
    source: 'fixture',
    sourceCount: 1,
    origin: [402050, 5693542],
    size: 80,
    ids: Uint32Array.of(41),
    positions: Float32Array.of(0, 0, 0),
    heightRange: [0, 0],
    models: [],
    rasters: {
      chm: raster(dataset, 0.5, pre ? [0, 20, null, 4, 20, -999999] : [3, 20, 8, -999999, 8, 12]),
      dsm: raster(dataset, 0.5, pre ? [5, 2, 0] : [2, 1, 3]),
      dtm: raster(dataset, 1, pre ? [-0.1, 0] : [0, 0]),
    },
  }
}
const pre = cloud(3792),
  post = cloud(3793)
const pair = prepareDates(post, pre)
const { layers } = matchDateRasters(pair)

describe('Native survey rasters', () => {
  it('restores the chosen raster, native pixel and zoom locally while sharing only the product', async () => {
    const session: PanelSession = { initialHash: '' }
    let renderer!: ReturnType<typeof create>
    const mount = () =>
      act(async () => {
        renderer = create(<DatesView cloud={pre} other={post} initial="rasters" session={session} />)
      })
    const control = (label: string) => renderer.root.findByProps({ 'aria-label': label })
    const zoom = () =>
      control('Zoom around selected pixel')
        .findAllByType('button')
        .find((b) => b.children.includes('4×'))!
    await mount()
    await act(async () => control('Raster for both dates').props.onChange({ target: { value: 'dtm' } }))
    await act(async () => control('2025 − 2024 DTM grid').props.onKeyDown({ key: 'End', preventDefault() {} }))
    await act(async () => zoom().props.onClick())
    await act(async () => renderer.unmount())
    await mount()
    expect(control('Raster for both dates').props.value).toBe('dtm')
    expect(zoom().props['aria-pressed']).toBe(true)
    expect(renderer.root.findByProps({ role: 'status' }).findAllByType('strong')[0].children.join('')).toBe(
      'Row 80 · Column 80',
    )
    expect(session.code).toBe('&product=rasters')
    await act(async () => renderer.unmount())
  })
  it('preserves cell positions, NoData, real zeros and the sign of 2025 minus 2024', () => {
    expect(layers.map((l) => l.key)).toEqual(['chm', 'dsm', 'dtm'])
    const [chm, , dtm] = layers
    expect(chm.grid).toEqual({ width: 159, height: 159, resolution: 0.5, west: 402050, north: 5693622 })
    expect(chm.delta).toMatchObject({ valid: 3, mean: -3, median: 0, domain: [-12, 3] })
    expect([...chm.delta.values.slice(0, 6)]).toEqual([3, 0, NaN, NaN, -12, NaN])
    expect(chm.common!.domain).toEqual([0, 20])
    expect(chm.contrast!.domain).toEqual([-12, 12])
    expect(cellCentre(chm.frame, 0, chm.grid)).toEqual([402050.25, 5693621.75])
    expect(cellCentre(chm.frame, chm.delta.values.length - 1, chm.grid)).toEqual([402129.25, 5693542.75])
    expect(dtm.grid).toEqual({ width: 80, height: 80, resolution: 1, west: 402050, north: 5693622 })
    expect(dtm.delta).toMatchObject({ valid: 2, mean: 0.05, median: 0.05 })
    expect(gridDifference(Float64Array.of(NaN, 1), Float64Array.of(1, NaN))).toMatchObject({
      valid: 0,
      mean: null,
      median: null,
      domain: null,
    })
    expect(() => gridDifference(Float64Array.of(1), Float64Array.of(1, 2))).toThrow(/lengths/)
  })
  it('skips mismatched footprints, shifted origins, wrong dates and missing grids without filling pixels', () => {
    expect(matchDateRasters(prepareDates(pre, { ...post, rasters: undefined })).layers).toEqual([])
    const shifted = matchDateRasters(prepareDates(pre, { ...post, origin: [402051, 5693542] }))
    expect(shifted.layers).toEqual([])
    expect(shifted.warning).toContain('origins')
    const missing = matchDateRasters(
      prepareDates(pre, {
        ...post,
        rasters: { chm: raster(3793, 1, [1]), dsm: pre.rasters!.dsm, dtm: post.rasters!.dtm },
      }),
    )
    expect(missing.layers.map((l) => l.key)).toEqual(['dtm'])
    expect(missing.warning).toContain('CHM, DSM')
  })
  it('links native-cell picks and clamps keyboard movement and cropping at every edge', () => {
    const { grid } = layers[0]
    expect(stepGrid(grid, null, 'End')).toBe(25280)
    expect(stepGrid(grid, 0, 'ArrowUp')).toBe(0)
    expect(stepGrid(grid, 158, 'ArrowRight')).toBe(158)
    expect(stepGrid(grid, 158, 'ArrowDown')).toBe(317)
    expect(stepGrid(grid, 159, 'ArrowLeft')).toBe(159)
    expect(stepGrid(grid, 25280, 'ArrowDown')).toBe(25280)
    expect(stepGrid(grid, 12, 'Escape')).toBeNull()
    const crop = cropGrid(grid, 4, 25280)
    expect(crop).toEqual({ x: 119, y: 119, w: 40, h: 40 })
    expect(pickGrid(grid, crop, 1, 1)).toBe(25280)
    expect(pickGrid(grid, crop, 0, 0)).toBe(119 + 159 * 119)
    expect(pickGrid(grid, cropGrid(grid, 1, null), 0.5, 0.5)).toBe(12640)
  })
  it('updates every readout on inspection and resets the selection across native grids', async () => {
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(
        <RasterComparison layers={layers} pair={pair}>
          Comparison
        </RasterComparison>,
      )
    })
    const root = renderer!.root
    const label = (name: string) => root.findByProps({ 'aria-label': name })
    const key = (key: string) =>
      act(async () => label('2025 − 2024 CHM grid').props.onKeyDown({ key, preventDefault() {} }))
    const readout = () =>
      root
        .findByProps({ role: 'status' })
        .findAllByType('strong')
        .map((s) => s.children.join(''))
    await key('Home')
    expect(readout()).toEqual(['Row 1 · Column 1', '0 m', '3 m', '+3 m'])
    await key('ArrowRight')
    await key('ArrowRight')
    expect(readout()).toEqual(['Row 1 · Column 3', 'NoData', '8 m', 'NoData'])
    await act(async () => label('Raster for both dates').props.onChange({ target: { value: 'dtm' } }))
    expect(readout()).toEqual([])
    expect(root.findAllByType('canvas').map((c) => c.props.width)).toEqual([80, 80, 80])
    await act(async () => renderer!.unmount())
  })
})
