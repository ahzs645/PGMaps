import { createRef, type ReactElement } from 'react'
import { act, create, type ReactTestInstance } from 'react-test-renderer'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { PointScene, type PointSceneHandle, type PointSceneProps } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Cloud } from './cloud'
import { ScaleBar } from './DisplayControls'
import { SceneCanvas } from './SceneCanvas'
import { useScene, type SceneController } from './useScene'
import { CANOPY, CANOPY_STYLE, HOME, readView } from './viewState'
import type { Coordinates } from './cloud'
import { useNotes } from './tools/useNotes'
import { validateViewCode } from './overview/share/shareView'

provideWindowTimers()
Object.assign(globalThis, { cancelAnimationFrame: () => undefined })
Object.assign(window, {
  matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
})

vi.mock('@pgmaps/geo-toolkit/visualizations/react', async () => ({
  PointScene: (await import('react')).forwardRef(() => null),
}))
vi.mock('./SceneLayers', () => ({ SheetLegend: () => null }))
vi.mock('./columns/VoxelColumn', () => ({ VoxelColumn: () => null }))

function mount(element: ReactElement) {
  let view!: ReturnType<typeof create>
  act(() => {
    view = create(element)
  })
  onTestFinished(() => {
    act(() => view.unmount())
  })
  return view
}

function fixture(): Cloud {
  return {
    id: 'test',
    label: 'Synthetic returns',
    source: 'fixture',
    sourceCount: 10,
    crs: 26911,
    size: 4,
    origin: [100000, 5000000],
    heightRange: [0, 9],
    ids: Uint32Array.from({ length: 10 }, (_, i) => 100 + i),
    positions: Float32Array.from([
      0, 0, 0, 0, 0, 0.1, 0, 0, 0.2, 1, 1, 1, 1, 1, 1.3, 2, 2, 3, 2, 2, 4, 2, 2, 5, 3, 3, 6, 3, 3, 9,
    ]),
    classificationFlags: Uint8Array.from({ length: 10 }, (_, i) => i),
    intensity: Uint16Array.from([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]),
    models: [{ id: 'fm', label: 'ForestMamba', instance: new Int32Array(10).fill(1) }],
  }
}
function render(hash: string, cloud = fixture()) {
  const scene = createRef<PointSceneHandle>()
  function Example() {
    const c = useScene(cloud, hash)
    return <SceneCanvas c={c} scene={scene} />
  }
  const { root } = mount(<Example />)
  const controller = () => root.findByType(SceneCanvas).props.c as SceneController
  return { root, controller }
}

function read(el: ReactTestInstance): string {
  return el.children.map((v) => (typeof v === 'string' ? v : read(v))).join('')
}

describe('Clip box', () => {
  it.each(['points', 'voxels'])('draws the twelve edges of the box over %s', (view) => {
    const { root, controller } = render('#grid=0&view=' + view)
    const segments = () => ((root.findByType(PointScene).props as PointSceneProps).lines?.positions.length ?? 0) / 6
    const before = segments()
    act(() => controller().filter({ box: { keep: 'inside', low: [0, 0, 0], high: [3, 3, 5] } }))
    expect(segments()).toBe(before + 12)
  })
})

describe('Canopy perspective', () => {
  it.each(['3792', '3793', 'nazko'])('starts a fresh survey %s above the crowns and preserves its view code', (id) => {
    const cloud = { ...fixture(), id }
    const { root, controller } = render('#plot=' + id, cloud)
    const scene = () => root.findByType(PointScene).props as PointSceneProps
    expect(controller().camera).toEqual(CANOPY)
    expect(controller().s).toMatchObject(CANOPY_STYLE)
    expect(scene().fieldOfView).toBe(60)
    expect(scene().backgroundTop).toBeDefined()
    act(() => scene().onPick!(2))
    const code = controller().share()
    expect(validateViewCode(cloud, code)).toEqual({ hash: code })
    expect(readView(cloud, code)).toEqual({ camera: CANOPY, state: controller().s, picked: controller().picked })
    act(() => controller().updateMode('voxels'))
    expect(scene().fieldOfView).toBeUndefined()
    expect(scene().backgroundTop).toBeUndefined()
    act(() => controller().updateMode('points'))
    expect(scene().fieldOfView).toBe(60)
  })

  it('preserves historic camera codes, recovered views, grid defaults and explicit point overrides', () => {
    const cloud = { ...fixture(), id: '3792' }
    for (const hash of [
      '#v=1&plot=3792&view=points',
      '#plot=3792&projection=toString',
      '#plot=3792&view=surface',
      '#plot=3792&panel=section',
    ]) {
      const { state, camera } = readView(cloud, hash)
      expect(state.projection).toBe('orthographic')
      expect(camera).toEqual(HOME)
    }
    expect(readView(fixture(), '').state.projection).toBe('orthographic')
    expect(readView(cloud, '').state.projection).toBe('perspective')
    const requested = readView(fixture(), '#view=points&preset=canopy&el=23&edl=0&noGrid=0&shape=circle')
    expect(requested.camera.elevation).toBe(23)
    expect(requested.state).toMatchObject({ projection: 'perspective', edl: false, grid: true, shape: 'circle' })
  })
})

describe('Sheet inspection in a point scene', () => {
  function example(hash = '#sheet=dtm&noPoints=1') {
    const cloud = fixture()
    cloud.id = '3792'
    cloud.size = 80
    cloud.rgb = new Uint8Array(3 * cloud.ids.length)
    const values = Array(80 * 80).fill(null)
    values[0] = -0.0235
    values[79] = 0
    values[80] = 0.046
    cloud.rasters = {
      dtm: {
        schema: 'revelstoke-raster-v1',
        dataset: 3792,
        crs: 'EPSG:26911',
        west: cloud.origin[0],
        north: cloud.origin[1] + 80,
        resolution: 1,
        width: 80,
        height: 80,
        noData: -9999,
        values,
      },
    }
    const { root, controller } = render(hash, cloud)
    const scene = () => root.findByType(PointScene).props as PointSceneProps
    const pick = (id: number | null) => act(() => scene().onPick!(id))
    const reading = () => root.findAllByProps({ 'aria-label': 'Sheet inspection' })[0]
    const notice = () => read(root.findByProps({ 'aria-label': 'Scene selection' }))
    return { root, controller, scene, pick, reading, notice }
  }

  it('selects measured cells through both faces with zero tolerance and leaves point state untouched', () => {
    const { root, controller, scene, pick, reading, notice } = example()
    const mesh = scene().triangles!
    expect(scene().positions).toHaveLength(0)
    expect(scene().pickRadius).toBe(0)
    expect([...mesh.pickIndices!]).toEqual([10, 10, 89, 89, 90, 90])
    expect(read(root)).toContain('Select a cell')
    pick(10)
    expect(notice()).toContain('Row 1 · Column 1. -0.0235 m')
    expect(read(reading())).toContain('EPSG:26911')
    expect(read(reading())).toContain('East 100,000.5 m · North 5,000,079.5 m')
    expect(root.findByType(ScaleBar).props.picked).toBe(-0.0235)
    expect(controller().picked).toBeNull()
    expect(controller().selectedCell).toBeNull()
    expect(controller().share()).not.toContain('return=')
    const camera = controller().camera
    act(() => controller().setCamera({ ...camera, zoom: 2 }))
    expect(scene().triangles).toBe(mesh)
    expect(reading()).toBeDefined()
    pick(89)
    expect(root.findByType(ScaleBar).props.picked).toBe(0)
    expect(notice()).toContain('Row 1 · Column 80. 0 m')
    for (const miss of [11, 0, null]) {
      pick(90)
      expect(reading()).toBeDefined()
      pick(miss)
      expect(reading()).toBeUndefined()
      expect(notice()).toBe('')
    }
  })

  it('clears on dismissal, leaving the sheet, side views and scene mode changes', () => {
    const { controller, scene, pick, reading, notice } = example()
    pick(10)
    act(() => reading().findByProps({ 'aria-label': 'Dismiss sheet inspection' }).props.onClick())
    expect(notice()).toBe('')
    pick(10)
    const camera = controller().camera
    act(() => controller().setCamera({ ...camera, elevation: 0 }))
    expect(scene().triangles).toBeUndefined()
    expect(scene().pickRadius).toBeUndefined()
    act(() => controller().setCamera(camera))
    expect(reading()).toBeUndefined()
    pick(10)
    act(() => controller().updateMode('voxels'))
    expect(reading()).toBeUndefined()
    // The sheet stays below the voxels, which take the pointer.
    expect(scene().triangles?.positions.length).toBeGreaterThan(0)
    expect(scene().triangles?.pickIndices).toBeUndefined()
    act(() => controller().updateMode('points'))
    expect(reading()).toBeUndefined()
    pick(10)
    act(() => controller().patch({ sheet: 'rgb' }))
    expect(notice()).toBe('')
    pick(scene().triangles!.pickIndices![0])
    expect(read(reading())).toContain('RGB 0, 0, 0')
    expect(read(reading())).toContain('Return 109')
    expect(reading().findAllByType(ScaleBar)).toHaveLength(0)
    act(() =>
      reading()
        .findAllByType('button')
        .find((b) => read(b) === 'Show points')!
        .props.onClick(),
    )
    expect(scene().positions.length).toBeGreaterThan(0)
    expect(scene().triangles?.pickIndices).toBeUndefined()
    expect(scene().pickRadius).toBeUndefined()
    expect(reading()).toBeUndefined()
    pick(0)
    expect(controller().picked).toBe(0)
    expect(notice()).toContain('Return 100.')
  })
})

describe('Picked value on a colour scale', () => {
  it.each([
    [-1, '0%', 'Below range · -1 m'],
    [0, '0%', '0 m'],
    [2.5, '25%', '2.5 m'],
    [10, '100%', '10 m'],
    [12, '100%', 'Above range · 12 m'],
  ] as const)('places the tick for %s without changing the measurement', (picked, left, label) => {
    const { root } = mount(<ScaleBar gradient="red" domain={[0, 10]} picked={picked} format={(v) => v + ' m'} />)
    expect(read(root.findByProps({ role: 'status' }))).toBe('Selected value ' + label)
    expect(root.findByProps({ 'aria-hidden': 'true' }).props.style.left).toBe(left)
    expect(root.findByProps({ role: 'status' }).findAllByType('span')[0].props.style.left).toBe(left)
  })

  it.each([null, undefined, NaN, Infinity])('does not add a marker for %s', (picked) => {
    const { root } = mount(<ScaleBar gradient="red" domain={[0, 10]} picked={picked} />)
    expect(root.findAllByProps({ role: 'status' })).toHaveLength(0)
    expect(root.findAllByProps({ 'aria-hidden': 'true' })).toHaveLength(0)
  })
  it('leaves a constant domain with just one value', () => {
    const { root } = mount(<ScaleBar gradient="red" domain={[3, 3]} picked={3} />)
    expect(read(root)).toBe('3')
  })
})

describe('Scene legend during inspection', () => {
  it('uses the source row for a filtered point and clears the marker on dismissal', () => {
    const { root, controller } = render('#color=intensity&h=4,9&scale=2,10')
    const c = controller()
    const idx = c.geometry!.indices.indexOf(8)
    expect(idx).toBeGreaterThanOrEqual(0)
    expect(idx).not.toBe(8)
    act(() => c.pick(idx))
    expect(root.findByProps({ 'aria-label': 'Scene inspection' })).toBeTruthy()
    expect(root.findByType(ScaleBar).props.picked).toBe(16)
    expect(read(root.findByType(ScaleBar).findByProps({ role: 'status' }))).toContain('Above range · 16')
    expect(read(root.findByProps({ 'aria-label': 'Scene selection' }))).toContain('Return 108. Intensity 16')
    act(() => controller().pick(null))
    expect(root.findByType(ScaleBar).props.picked).toBeUndefined()
    expect(root.findByType(ScaleBar).findAllByProps({ role: 'status' })).toHaveLength(0)
    expect(read(root.findByProps({ 'aria-label': 'Scene selection' }))).toBe('')
  })
  it.each(['surface', 'voxels'])(
    'tracks the active %s colour field even when a point attribute is categorical',
    (mode) => {
      const { root, controller } = render('#view=' + mode + '&color=flags&surface=mean')
      const c = controller()
      const index = c.geometry!.indices[0]
      act(() => c.pick(0))
      const measured = mode === 'voxels' ? c.grid!.counts[index] : c.grid!.meanZ[index]
      expect(root.findByType(ScaleBar).props.picked).toBeCloseTo(measured)
      expect(root.findAllByProps({ 'aria-current': true })).toHaveLength(0)
    },
  )
  it('keeps the tenth category visible with an eight-swatch limit and a correct remaining count', () => {
    const { root } = render('#color=flags&return=109')
    const selected = root.findByProps({ 'aria-current': true })
    expect(read(selected)).toBe('Selected category Flags 9')
    const legend = root.findByProps({ 'aria-label': 'Colour legend' })
    expect(read(legend)).toContain('+2 more')
    expect(read(legend).match(/Flags [0-9]/g)).toHaveLength(8)
  })
  it.each(['score', 'probability'] as const)('skips a constant %s sample with a fixed display range', (key) => {
    const cloud = fixture()
    cloud.models[0][key] = new Float32Array(10).fill(0.75)
    const { root, controller } = render('#color=' + key + '&return=100', cloud)
    expect(controller().channel.key).toEqual(key)
    expect(controller().channel.domain).toEqual([0, 1])
    expect(root.findAllByType(ScaleBar)).toHaveLength(0)
  })
  it('distinguishes a hidden category in context and never shows a numeric marker for missing values', () => {
    const { root } = render('#color=flags&return=100&hidden=0&ghost=1')
    expect(read(root.findByProps({ 'aria-current': true }))).toContain('Flags 0 (hidden)')
    const cloud = fixture()
    cloud.extras = [{ name: 'Density', values: Float64Array.from([NaN, 2.5, 4, 5, 6, 7, 8, 9, 10, 11]) }]
    expect(render('#color=extra:0&return=100', cloud).root.findAllByType(ScaleBar)).toHaveLength(0)
  })
})

describe('Tools that take places in the scene', () => {
  beforeEach(() => {
    vi.stubGlobal('HTMLCanvasElement', class {})
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    vi.stubGlobal('requestAnimationFrame', () => 0)
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    return () => void vi.unstubAllGlobals()
  })
  const place = (root: ReactTestInstance) => root.findByType(PointScene).props as PointSceneProps
  const press = (root: ReactTestInstance, key: string, more = {}) => {
    const canvas = Object.create(HTMLCanvasElement.prototype) as HTMLCanvasElement
    const section = root.find((el) => typeof el.type === 'string' && !!el.props.onKeyDownCapture)
    const event = { key, target: canvas, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...more }
    act(() => section.props.onKeyDownCapture(event))
    return event
  }

  it('measures between returns without picking any, and hands the keys back when it closes', () => {
    const { root, controller } = render('')
    act(() => controller().openCard('measure'))
    act(() => place(root).onPick!(0))
    act(() => place(root).onPick!(null))
    act(() => place(root).onPick!(9))
    expect(controller().measure.state.points).toEqual([
      [0, 0, 0],
      [3, 3, 9],
    ])
    expect(controller().picked).toBeNull()
    expect(controller().measure.stats?.rise).toBe(9)
    press(root, 'Backspace')
    expect(controller().measure.state.points).toHaveLength(1)
    act(() => place(root).onPick!(5))
    expect(press(root, 'Enter', { shiftKey: true }).stopPropagation).toHaveBeenCalled()
    expect(controller().measure.state.mode).toBe('complete')
    // Finished. A click picks a return again and the measurement stays.
    act(() => place(root).onPick!(2))
    expect(controller().picked).toBe(2)
    expect(controller().measure.state.points).toHaveLength(2)
    press(root, 'Escape')
    expect(controller()).toMatchObject({ card: null, measure: { state: { points: [] } } })
    expect(press(root, 'Escape').preventDefault).not.toHaveBeenCalled()
  })

  it('pins a note to the clicked return', () => {
    const scene = createRef<PointSceneHandle>()
    const cloud = fixture()
    function Example() {
      const c = useScene(cloud, '')
      return <SceneCanvas c={c} scene={scene} notes={useNotes(c)} />
    }
    const { root } = mount(<Example />)
    const canvas = () => root.findByType(SceneCanvas).props as Parameters<typeof SceneCanvas>[0]
    act(() => canvas().c.openCard('notes'))
    act(() => canvas().notes!.setAdding(true))
    act(() => place(root).onPick!(9))
    expect(canvas().notes!.stops).toMatchObject([{ at: [3, 3, 9] as Coordinates }])
    expect(canvas().notes!.adding).toBe(false)
    expect(canvas().c.picked).toBeNull()
  })
})
