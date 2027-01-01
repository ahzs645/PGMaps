import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { PointScene } from '@pgmaps/geo-toolkit/visualizations/react'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from '../cloud'
import type { PanelSession } from '../panelSession'
import { HOME } from '../viewState'
import { RasterCanvas } from './RasterCanvas'
import { RasterView } from './RasterView'
import { LocalImport, SheetControls } from './SheetControls'
import { pointProducts, product } from './products'
import { nativeCode, rasterCode, readRasterSettings, restoreLayers } from './rasterSettings'
import { toSheet } from './stack'

provideWindowTimers()

vi.mock('@pgmaps/geo-toolkit/visualizations/react', async () => ({
  PointScene: (await import('react')).forwardRef(() => null),
}))
vi.mock('./SheetControls', () => ({ LocalImport: () => null, SheetControls: () => null, SheetRow: () => null }))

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

  it('retains exact picks, native products and local sheets only within one mounted plot session', () => {
    const cloud = fixture()
    const session: PanelSession = { initialHash: hash + valid }
    const node = () => <RasterView cloud={cloud} session={session} />
    let tree!: ReturnType<typeof create>
    act(() => {
      tree = create(node())
    })
    const canvas = () => tree.root.findByType(RasterCanvas).props
    const scene = () => tree.root.findByType(PointScene).props
    expect(session.code).toBe(valid)
    expect(canvas().active).toBe(1)
    const counts = canvas().counts
    const camera = { azimuth: 12.3456, elevation: 23.4567, zoom: 1.98564, panX: 2.5, panY: 3.8 }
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
    act(() => {
      scene().onCameraChange(camera)
      scene().onPick(0)
      canvas().setMode('relief')
      tree.root.findByType(LocalImport).props.onAdd(privateLayer)
    })
    const code = session.code!
    expect(decodeURIComponent(code)).toContain('rsView=12.35,23.46,1.986,3,4')
    expect(decodeURIComponent(code)).not.toMatch(/local|secret|private|hidden|8675309|Greys|rsActive/i)
    expect(rasterCode(cloud, hash + code)).toBe(code)
    act(() => tree.update(<div>Points</div>))
    act(() => tree.update(node()))
    expect(canvas().counts).toBe(counts)
    expect(canvas().settings.mode).toBe('relief')
    expect(canvas().sheets[0]).toBe(privateLayer)
    expect(canvas().active).toBe(0)
    expect(scene().camera).toEqual(camera)
    expect(tree.root.findByProps({ 'aria-label': 'Clear raster inspection' })).toBeTruthy()
    act(() => tree.root.findByType(SheetControls).props.onRemove())
    expect(canvas().sheets).not.toContain(privateLayer)
    act(() => tree.unmount())
    let fresh!: ReturnType<typeof create>
    act(() => {
      fresh = create(<RasterView cloud={cloud} session={{ initialHash: hash + code }} />)
    })
    expect(fresh.root.findByType(RasterCanvas).props.sheets).toHaveLength(3)
    expect(fresh.root.findByType(PointScene).props.camera.azimuth).toBe(12.35)
    expect(fresh.root.findAllByProps({ 'aria-label': 'Clear raster inspection' })).toHaveLength(0)
    act(() => fresh.unmount())
  })
})
