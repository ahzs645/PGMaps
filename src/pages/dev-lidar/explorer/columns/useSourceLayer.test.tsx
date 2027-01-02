import { useLayoutEffect, type ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from '../cloud'
import { RowFocus } from '../extras/rowFocus'
import type { SceneExtras } from '../extras/useSceneExtras'
import { linkedCamera } from '../rasters/rasterSettings'
import type { SceneController } from '../useScene'
import { HOME } from '../viewState'
import { sourcePng } from './sourceExport'
import { hydrateSourceVoxels } from './sourceGrid'
import { SourceRow } from './SourceRow'
import { sourceScale } from './sourceScale'
import { readSourceSettings, sourceCode, sourceLayerCode, sourcePageView } from './sourceSettings'
import { useSourceLayer, type SourceLayer } from './useSourceLayer'

provideWindowTimers()

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({ SizedChart: () => null }))

const cloud = {
  id: '3792',
  label: 'Example',
  source: 'example',
  crs: 26911,
  // The grid's south-west corner is 10 m east and 20 m north of the plot's.
  origin: [399990, 5699979.5],
  size: 80,
  ids: new Uint32Array(0),
  positions: new Float32Array(0),
  voxels: hydrateSourceVoxels(
    {
      metric: 'point_count',
      voxel_size_m: [0.5, 0.5, 0.5],
      grid: { width: 2, height: 1, transform: [400000, 0.5, 0, 5700000, 0, -0.5] },
      band_count: 3,
      height_reference: 'metres above DTM',
      domain_cells: { valid: 2, excluded: 0, invalid_dtm: 0 },
      point_accounting: {
        read: 34,
        nonfinite: 0,
        excluded_domain: 0,
        invalid_dtm: 0,
        negative_height: 1,
        included: 33,
      },
      occupied_voxels: 4,
      nodata: 4294967295,
      validity_mask: { '1': 'valid' },
      noise_mask_applied_to_counts: false,
    },
    [0, 1, 1, 5, 4, 20, 5, 7],
  ),
} as Cloud

const WIDTH = 159
/** A survey whose terrain grid is the one its returns were normalized with, 0.25 m off in the second metre east. */
const registered: Cloud = {
  ...cloud,
  origin: [400000, 5699920],
  xy: new Float64Array([0.25, 79.75, 0.75, 79.75]),
  rgb: new Uint8Array([10, 20, 30, 60, 70, 80]),
  positions: new Float32Array([0.25, 79.75, 0.1, 0.75, 79.75, 1.25]),
  rasters: {
    dtm: {
      dataset: 3792,
      crs: 'EPSG:26911',
      schema: 'revelstoke-raster-v1',
      resolution: 1,
      noData: -9999,
      west: 400000,
      north: 5700000,
      width: 80,
      height: 80,
      values: Array.from({ length: 6400 }, (_, i) => (i % 80 === 1 ? 0.25 : 0)),
    },
  },
  voxels: hydrateSourceVoxels(
    {
      ...cloud.voxels!.summary,
      grid: { ...cloud.voxels!.summary.grid, width: WIDTH, height: WIDTH },
      domain_cells: { valid: WIDTH * WIDTH, excluded: 0, invalid_dtm: 0 },
    },
    [1, 1, 2, 5, WIDTH * WIDTH * 2 + 1, 20, WIDTH * WIDTH * 2 + 2, 7],
  ),
}

let view: ReactTestRenderer
let layer: SourceLayer
function open(plot: Cloud, hash = '', start = true, row = false) {
  function Host() {
    const now = useSourceLayer(plot, { hash, start })
    useLayoutEffect(() => {
      layer = now
    })
    return (
      <RowFocus.Provider value={{ row: 'source', request: 1 }}>
        {row && <SourceRow c={{ cloud: plot } as SceneController} extras={{ source: now } as SceneExtras} />}
        {now.inspection as ReactNode}
      </RowFocus.Provider>
    )
  }
  act(() => {
    view = create(<Host />)
  })
}
const settle = () => act(() => void vi.runAllTimers())
const button = (name: string) =>
  view.root
    .findAllByType('button')
    .find((b) => b.props['aria-label'] === name || b.children.some((c) => typeof c === 'string' && c.trim() === name))!
const click = (name: string) => act(() => button(name).props.onClick())
const corner = (positions: Float32Array) =>
  [0, 1, 2].map((axis) => Math.min(...positions.filter((_, i) => i % 3 === axis)))

describe('source voxel layer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    act(() => view?.unmount())
    vi.useRealTimers()
  })

  it('does nothing while it is off, then draws centres first and cubes once they are made', () => {
    open(cloud, '', false)
    expect(layer.geometry).toBeNull()
    expect(layer.view).toBeNull()
    expect(layer.summary).toBeUndefined()
    act(() => layer.show(true))
    expect(layer.geometry?.triangles).toBeUndefined()
    // In the metres of the plot, from its own south-west corner.
    expect([...layer.geometry!.points!.positions.slice(0, 3)]).toEqual([10.25, 20.25, 0.25])
    expect(layer.summary).toBe('4 source voxels (drawing cubes…)')
    settle()
    expect(layer.geometry?.points).toBeUndefined()
    expect(corner(layer.geometry!.triangles!.positions)).toEqual([10, 20, 0])
    expect(layer.summary).toBe('4 source voxels')
    expect(layer.bounds).toEqual([10, 20, 0, 11, 20.5, 1.5])
    act(() => layer.show(false))
    expect(layer.geometry).toBeNull()
  })
  it('stands each column on the terrain its returns were measured from', () => {
    open(registered, '#with=source&svmode=centres')
    expect(layer.view?.aligned).toBe(true)
    const { positions } = layer.geometry!.points!
    // Columns 1 and 2 are on either side of the metre where the terrain rises.
    expect([...positions.slice(0, 6)]).toEqual([0.75, 79.75, 0.25, 1.25, 79.75, 0.5])
    expect(layer.bounds?.[5]).toBe(1.75)
    act(() => layer.change({ rendering: 'cubes' }))
    settle()
    // Two pairs side by side, a quarter of a metre apart, so the faces between them show.
    expect(layer.geometry!.triangles!.positions.length / 9).toBe(4 * 12)
    act(() => view.unmount())
    open({ ...registered, rasters: undefined }, '#with=source&svmode=centres')
    expect(layer.view?.aligned).toBe(false)
    expect(layer.geometry!.points!.positions[5]).toBe(0.25)
  })
  it('maps a pick to its source cell, through a slice and while new cubes are being made', () => {
    open(cloud)
    settle()
    act(() => layer.change({ filter: { counts: [6, 20], starts: null } }))
    // The old cubes are still drawn, so their numbers still count.
    act(() => layer.pick!(1))
    expect(layer.settings.cell).toBe(1)
    expect(layer.inspection).toBeNull()
    settle()
    act(() => layer.pick!(1))
    expect(layer.settings.cell).toBe(5)
    expect(layer.inspection).not.toBeNull()
    expect(layer.geometry?.lines?.positions).toHaveLength(72)
    act(() => layer.clear!())
    expect(layer.inspection).toBeNull()
    expect(layer.geometry?.lines).toBeUndefined()
  })
  it('steps across occupied bands, slices at the selected height and restores all heights', () => {
    open(cloud, '', true, true)
    click('Inspect peak')
    expect(layer.settings.cell).toBe(4)
    click('Lower visible band')
    expect(layer.settings.cell).toBe(0)
    click('Higher visible band')
    expect(layer.settings.cell).toBe(4)
    click('Slice at this height')
    expect(layer.view?.indices).toHaveLength(2)
    expect(layer.settings.cell).toBe(4)
    expect(layer.code).toBe('&svheight=1%2C1&svcell=4')
    click('Show all heights')
    expect(layer.view?.indices).toHaveLength(4)
    click('Dismiss source voxel')
    expect(layer.code).toBe('')
  })
  it('changes the scale without touching the counts or the pick, and starts each survey in its own scale', () => {
    open({ ...cloud, id: '3793' }, '', true, true)
    expect(button('Log₁₀').props['aria-pressed']).toBe(true)
    expect(button('5th–95th').props['aria-pressed']).toBe(true)
    act(() => layer.pick!(1))
    const before = layer.geometry!.points!
    click('Linear')
    expect(layer.geometry!.points!.colors).not.toEqual(before.colors)
    expect(layer.settings.cell).toBe(1)
    expect(layer.view?.points).toBe(33)
  })
  it('draws centres, cubes with gaps and says when nothing matches', () => {
    open(cloud, '', true, true)
    click('Centres')
    settle()
    expect(layer.geometry?.triangles).toBeUndefined()
    expect(layer.code).toBe('&svmode=centres')
    click('Cubes')
    act(() => layer.change({ small: true }))
    settle()
    expect(corner(layer.geometry!.triangles!.positions)[0]).toBeCloseTo(10.1)
    expect(layer.code).toBe('&svgap=1')
    act(() => layer.change({ filter: { counts: [2, 4], starts: null } }))
    settle()
    expect(layer.view?.peak).toBeNull()
    expect(button('Counts CSV').props.disabled).toBe(true)
    click('Show all voxels')
    expect(layer.view?.indices).toHaveLength(4)
  })
  it('opens old links of the voxel page with the same cells, colours and camera', () => {
    const code =
      '&svmode=centres&svcounts=7%2C20&svheight=1%2C1&svpalette=Viridis&svreverse=1&svshading=log10&svlimits=custom&svcustom=1%2C12&svcamera=0%2C90%2C2%2C4%2C-7&svcell=5'
    const hash = '#plot=3792&panel=counts' + code
    expect(sourceCode(cloud, hash)).toBe(code)
    open(cloud, hash)
    expect(layer.view?.indices).toHaveLength(2)
    expect(layer.settings.cell).toBe(5)
    // The scene has the camera now. Everything else is written as it was.
    const now = code.replace('&svcamera=0%2C90%2C2%2C4%2C-7', '')
    expect(layer.code).toBe(now)
    expect(sourceLayerCode(cloud, '#plot=3792&panel=rasters&with=source' + now)).toBe(now)
    expect(linkedCamera(cloud, hash)).toEqual({ azimuth: 0, elevation: 90, zoom: 2, panX: 4, panY: -7 })
    expect(sourcePageView(cloud, hash)).toMatchObject({ hidePoints: true, colour: null })
    expect(sourcePageView(cloud, '#plot=3792&panel=counts')).toEqual({ camera: HOME, hidePoints: true, colour: null })
    expect(sourcePageView(cloud, '#plot=3792')).toBeNull()
  })
  it('keeps the returns and the gaps of an old link that had dots over its cubes', () => {
    const hash = '#plot=3792&panel=counts&svoverlay=rgb'
    expect(sourceCode(registered, hash)).toBe('&svoverlay=rgb')
    expect(sourcePageView(registered, hash)).toMatchObject({ hidePoints: false, colour: 'rgb' })
    expect(readSourceSettings(registered, hash).small).toBe(true)
    expect(sourceLayerCode(registered, hash)).toBe('&svgap=1')
    expect(sourceCode({ ...registered, rgb: undefined }, '&svoverlay=rgb')).toBe('')
    expect(sourceCode({ ...registered, rgb: undefined }, '&svoverlay=white')).toBe('&svoverlay=white')
    expect(sourceCode({ ...registered, xy: undefined }, '&svoverlay=white')).toBe('')
    const dtm = registered.rasters!.dtm!
    expect(sourceCode({ ...registered, rasters: { dtm: { ...dtm, west: dtm.west + 0.5 } } }, '&svoverlay=white')).toBe(
      '',
    )
  })
  it('rejects unrecognised settings, unavailable samples, invalid numbers and hidden or missing cells', () => {
    for (const bad of [
      'svpalette=__proto__',
      'svpalette=Blue',
      'svpalette=Viridis&svpalette=Forest',
      'svoverlay=rgb',
      'svoverlay=white',
      'svcounts=1.2,3',
      'svcounts=1,21',
      'svcounts=7,3',
      'svcounts=,3',
      'svheight=-0.5,1',
      'svheight=0,1.5',
      'svheight=0,0.1',
      'svheight=1,0',
      'svreverse=true',
      'svmode=points',
      'svlimits=unknown',
      'svcustom=1,2',
      'svshading=log',
      'svcamera=0,91,1,0,0',
      'svcamera=181,0,1,0,0',
      'svcamera=0,0,31,0,0',
      'svcamera=0,0,1,Infinity,0',
      'svcamera=0,0,1,0,10001',
      'svcamera=0,0,1,,0',
      'svcamera=1e9,0,1,0,0',
      'svcamera=0,0,0.01,0,0',
      'svcell=2',
      'svcell=-1',
      'svcell=4294967296',
      'svcell=4.0',
      'svgap=yes',
      'svurl=https://invalid.example/private',
      'svmode=centres&x=' + 'x'.repeat(2000),
    ])
      expect(sourceCode(cloud, '#' + bad), bad).toBe('')
    expect(sourceCode(cloud, '#svheight=0,0&svcell=4')).toBe('&svheight=0%2C0')
    expect(sourceCode(cloud, '#svcounts=7,20&svcell=0')).toBe('&svcounts=7%2C20')
    expect(sourceCode(cloud, '#svcell=0&find=1&name=ignored')).toBe('&svcell=0')
    expect(sourceCode(cloud, '#plot=3793&panel=counts&svmode=centres&svcell=0')).toBe('')
    expect(sourceCode(cloud, '#plot=3792&panel=rasters&svmode=centres')).toBe('')
    expect(sourceCode(cloud, '#plot=3792&plot=3792&svmode=centres')).toBe('')
    expect(sourceCode(cloud, 'https://example.invalid/?plot=3792&svmode=centres')).toBe('')
    expect(sourceCode({ ...cloud, detailTile: 2 }, '#svmode=centres')).toBe('')
    expect(sourceCode({ ...cloud, local: { potree: true } } as Cloud, '#svmode=centres')).toBe('')
    expect(sourceCode({ ...cloud, voxels: undefined }, '#svmode=centres')).toBe('')
    for (const id of ['3793', 'nazko']) {
      const survey = { ...cloud, id }
      expect(sourceCode(survey, '#panel=counts')).toBe('')
      expect(readSourceSettings(survey, '')).toMatchObject({ shading: 'log10', mode: 'central' })
      expect(sourceCode(survey, '#svshading=linear&svlimits=percentile')).toBe('&svshading=linear&svlimits=percentile')
    }
  })
  it('writes the totals, filters and scale under a picture of the scene', async () => {
    const text = vi.fn()
    const ctx = {
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      fillText: text,
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
    }
    const canvas = { height: 0, getContext: () => ctx, toBlob: (send: (blob: Blob) => void) => send(new Blob()) }
    vi.stubGlobal('createImageBitmap', async () => ({ width: 420, height: 300, close: vi.fn() }))
    vi.stubGlobal('document', { createElement: () => canvas })
    try {
      await sourcePng(
        new Blob(),
        cloud,
        sourceScale([1, 20], 'Forest', false, 'linear', 'full'),
        '4 source voxels',
        '0–1.5 m',
      )
      expect(text.mock.calls.map(([s]) => s)).toEqual(
        expect.arrayContaining(['4 source voxels', '1–20 points per voxel · Linear · Full', '0–1.5 m']),
      )
      expect(canvas.height).toBe(444)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
