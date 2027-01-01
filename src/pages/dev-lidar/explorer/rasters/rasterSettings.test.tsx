import { useLayoutEffect } from 'react'
import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Cloud } from '../cloud'
import { HOME } from '../viewState'
import { pointProducts, product } from './products'
import { linkedCamera, nativeCode, rasterCode, readRasterSettings, restoreLayers } from './rasterSettings'
import { toSheet } from './stack'
import { STACK_PICKS, useRasterStack, type RasterStack } from './useRasterStack'

function fixture(): Cloud {
  return {
    id: '1-19',
    label: 'Test plot',
    source: 'fixture',
    crs: 3157,
    size: 12,
    origin: [120, 160],
    heightRange: [1, 12],
    positions: Float32Array.of(0, 1, 1, 0, 2, 6, 1, 2, 12),
    elevation: Float64Array.of(203, 211, 219),
    ids: Uint32Array.of(1, 2, 3),
    sourceCount: 3,
    rgb: Uint8Array.of(10, 20, 30, 40, 50, 60, 70, 80, 90),
    models: [
      { id: 'sat', label: 'Model A', instance: new Int32Array(3), semantic: Uint8Array.of(1, 1, 1) },
      { id: 'forainet', label: 'Model B', instance: new Int32Array(3), semantic: Uint8Array.of(2, 3, 4) },
    ],
  }
}
const hash = '#plot=1-19&panel=rasters'
const hiddenPoints = { visible: false, colour: 'height', size: 2 } as const
const valid =
  '&rsLayers=-dsm%2Cdtm%2Cchm&rsActive=dtm&rsMode=flat&rsGap=9&rsGain=2.5&rsMissing=1&rsPoints=1%2Crgb%2C4&rsCanopy=forainet&rsStyle=dtm%2CTurbo%2C1%2C1%2C202%2C205&rsView=20%2C40%2C2%2C8%2C9'

describe('Raster view codes', () => {
  it('round-trips display controls and omits defaults', () => {
    const cloud = fixture()
    const { dsm, dtm, canopies } = pointProducts(cloud)
    const initial = [canopies[0], dsm, dtm!].map(toSheet)
    const read = (suffix: string) =>
      restoreLayers(cloud, initial, canopies, readRasterSettings(cloud, hash + suffix), vi.fn())
    expect(nativeCode(cloud, initial, read(''))).toBe('')
    expect(read('').camera).toEqual(HOME)
    const state = read(valid)
    expect(state.sheets.map((s) => s.id)).toEqual(['dsm', 'dtm', 'chm'])
    expect(state.sheets[0].visible).toBe(false)
    expect(state.sheets[1]).toMatchObject({ ramp: 'Turbo', reverse: true, mask: true, range: [202, 205] })
    expect(state.sheets[2].model).toBe('Model B')
    expect(state.settings).toEqual({ mode: 'flat', gap: 9, gain: 2.5, markMissing: true })
    expect(state.camera).toMatchObject({ azimuth: 20, elevation: 40, zoom: 2, panX: 8, panY: 9 })
    expect(nativeCode(cloud, initial, state)).toBe(valid)
    const moved = nativeCode(cloud, initial, { ...state, active: initial[0].id })
    expect(read(moved).active).toBe('chm')
    expect(read(moved).sheets[0].id).toBe('dsm')
    expect(rasterCode(cloud, hash + valid)).toBe(valid)
    expect(rasterCode(cloud, '#v=1&plot=1-19&view=points&panel=rasters' + valid)).toBe(valid)
  })

  it('rejects unsupported, malformed, repeated, out-of-bounds or private settings', () => {
    const cloud = fixture()
    const invalid = [
      'rsUnknown=1',
      'rsGap=1.5',
      'rsGap=13',
      'rsGain=5.5',
      'rsGain=0.1',
      'rsGain=Infinity',
      'rsMode=2d',
      'rsMissing=yes',
      'rsGap=7&rsGap=6',
      'rsView=0,91,1,0,0',
      'rsView=0,40,-10,0,0',
      'rsView=1,1,1,10001,0',
      'rsPoints=1,intensity,2',
      'rsPoints=0,height,6.1',
      'rsCanopy=fm',
      'rsActive=local-private',
      'rsActive=tiles',
      'rsLayers=chm,dsm',
      'rsLayers=dsm,dtm,dtm',
      'rsMetric=n_trees,fm',
      'rsStyle=chm,Terrain,1,1',
      'rsStyle=dtm,toString,1,0',
      'rsStyle=chm,Turbo,0,1,0,3',
      'rsStyle=dsm,Turbo,0,0,9,1',
      'rsStyle=dtm,Viridis,0,0,0,20000',
      'rsStyle=dsm,Turbo,0,1,,2',
      'rsStyle=dtm,Turbo,0,0,NaN,3',
      'rsStyle=dtm,Turbo,0,0|dtm,Greys,0,0',
      'rsStyle=local-27,Viridis,0,0,1,2',
      'rsLayers=https%3A%2F%2Fexample.invalid',
    ]
    for (const suffix of invalid) expect(rasterCode(cloud, hash + '&' + suffix), suffix).toBe('')
    expect(rasterCode(cloud, '#plot=9-29&panel=rasters' + valid)).toBe('')
    expect(rasterCode(cloud, '#plot=1-19&panel=dates' + valid)).toBe('')
    expect(rasterCode(cloud, 'https://example.invalid/' + hash + valid)).toBe('')
    expect(rasterCode(cloud, hash + valid + 'a'.repeat(2001))).toBe('')
  })

  it('lists sheets on request and keeps local files and exact picks out of links', () => {
    const cloud = fixture()
    let wanted = false
    let rasters!: RasterStack
    function Host({ link }: { link: string }) {
      const stack = useRasterStack(cloud, link, wanted)
      useLayoutEffect(() => {
        rasters = stack
      })
      return null
    }
    let tree!: ReturnType<typeof create>
    act(() => {
      tree = create(<Host link="" />)
    })
    // Nothing is gridded until the list is opened, and then every sheet starts hidden.
    expect(rasters.products).toBeNull()
    wanted = true
    act(() => tree.update(<Host link="" />))
    expect(rasters.sheets.map((s) => s.visible)).toEqual([false, false, false])
    expect(rasters.stack).toBeNull()
    act(() => rasters.showDefaults())
    expect(rasters.sheets.every((s) => s.visible)).toBe(true)
    expect(rasters.code(hiddenPoints)).toBe('')
    act(() => tree.unmount())

    wanted = false
    act(() => {
      tree = create(<Host link={hash + valid} />)
    })
    expect(rasters.active?.id).toBe('dtm')
    expect(rasters.code({ visible: true, colour: 'rgb', size: 4 })).toBe(valid.replace(/&rsView=.*/, ''))
    const placed = rasters.place(-2)
    const { positions, pickIndices } = placed.triangles!
    const heights = positions.filter((_, i) => i % 3 === 2)
    expect(Math.max(...heights)).toBeCloseTo(-2, 1)
    expect(Math.min(...pickIndices!.filter((i) => i >= 0))).toBeGreaterThanOrEqual(STACK_PICKS)
    // A number from another layer is left alone. A raster number becomes a position in the plot.
    expect(rasters.pick(4)).toBe(false)
    act(() => {
      rasters.pick(STACK_PICKS)
    })
    const [east, north] = rasters.centre!
    expect(east).toBeGreaterThanOrEqual(120)
    expect(east).toBeLessThanOrEqual(132)
    expect(north).toBeGreaterThanOrEqual(160)
    expect(north).toBeLessThanOrEqual(172)

    const privateLayer = toSheet(
      product({
        id: 'local-private-filename',
        label: 'Secret title',
        source: 'hidden-path.tif',
        ramp: 'Greys',
        metres: false,
        description: 'Private',
        reference: 'Private',
        values: new Float64Array(144).fill(8675309),
      }),
    )
    act(() => rasters.add(privateLayer))
    expect(rasters.active).toBe(privateLayer)
    const code = rasters.code(hiddenPoints)
    expect(decodeURIComponent(code)).not.toMatch(/local|secret|private|hidden|8675309|Greys|rsActive|rsView/i)
    expect(rasterCode(cloud, hash + code)).toBe(code)
    act(() => rasters.remove(privateLayer.id))
    expect(rasters.sheets).not.toContain(privateLayer)
    act(() => tree.unmount())
  })

  it('opens an older raster link from the camera it was shared with', () => {
    const cloud = fixture()
    expect(linkedCamera(cloud, hash + valid)).toMatchObject({ azimuth: 20, elevation: 40, zoom: 2 })
    expect(linkedCamera(cloud, hash)).toBeNull()
    expect(linkedCamera(cloud, '#plot=1-19&rsView=20,40,2,8,9')).toBeNull()
  })
})
