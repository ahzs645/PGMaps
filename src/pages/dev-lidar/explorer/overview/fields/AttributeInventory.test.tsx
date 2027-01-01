import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Cloud } from '../../cloud'
import { useScene, type SceneController } from '../../useScene'
import { AttributeInventory } from './AttributeInventory'
import { rangeText } from './DistributionView'

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({
  SizedChart: ({ children }: { children: (width: number) => unknown }) => children(256),
}))

const cloud: Cloud = {
  id: 'example',
  label: 'Example',
  crs: 26911,
  size: 20,
  origin: [500000, 5700000],
  source: 'example',
  sourceCount: 200,
  ids: new Uint32Array([10, 20, 30, 40]),
  positions: new Float32Array([1, 2, -0.125, 1, 5, 2, 5, 6, 8, 6, 4, 10]),
  heightRange: [-0.125, 10],
  classification: new Uint8Array([1, 2, 2, 2]),
  userData: new Uint8Array(4),
  models: [
    { id: 'a', label: 'Model A', instance: new Int32Array([-1, 0, 1, 1]), score: new Float32Array(4).fill(NaN) },
    {
      id: 'b',
      label: 'Model B',
      instance: new Int32Array([9, 6, 2, 2]),
      species: new Uint8Array([255, 3, 4, 4]),
      probability: new Float32Array([NaN, 0.25, 0.5, 0.75]),
    },
    { id: 'c', label: 'Model C', instance: new Int32Array([3, 4, 5, 5]) },
  ],
}
function render(hash: string, data: Cloud = cloud) {
  let view!: ReactTestRenderer
  const selected = vi.fn()
  function App() {
    const c = useScene(data, hash, selected)
    return <AttributeInventory c={c} />
  }
  act(() => {
    view = create(<App />)
  })
  const button = (name: string) => view.root.findByProps({ 'aria-label': name })
  return {
    selected,
    button,
    click: (name: string) => act(() => button(name).props.onClick()),
    scene: () => view.root.findByType(AttributeInventory).props.c as SceneController,
    text: () => JSON.stringify(view.toJSON()),
    dispose: () => act(() => view.unmount()),
  }
}
describe('point fields in the dataset overview', () => {
  it('distinguishes adjacent GPS timestamps when stepping between bars', () => {
    const gps = 396501209.25
    const next = gps + 2 ** -24
    const v = render('', { ...cloud, gpsTime: new Float64Array([gps, next, next, NaN]) })
    try {
      v.click('Inspect distribution of GPS time')
      const title = () => v.button('GPS time distribution').props['aria-valuetext']
      expect(title()).toContain('396,501,209.25000006 s')
      expect(title()).toContain('2 of 4 returns · 50%')
      v.click('Previous bar')
      expect(title()).toContain('396,501,209.25 to <396,501,209.25000006 s')
    } finally {
      v.dispose()
    }
  })

  it('announces small shares accurately and traverses distribution bars independently of the selected return', () => {
    const n = 100000
    const instance = new Int32Array(n).fill(7)
    instance[0] = 2
    const v = render('#return=0', {
      ...cloud,
      ids: Uint32Array.from({ length: n }, (_, i) => i),
      sourceCount: n,
      positions: new Float32Array(n * 3),
      heightRange: [0, 0],
      classification: undefined,
      userData: undefined,
      models: [{ id: 'm', label: 'Example model', instance }],
    })
    try {
      v.click('Inspect distribution of Tree segments · Example model')
      const slider = () => v.button('Tree segments · Example model distribution').props
      const key = (key: string, altKey = false) => {
        const preventDefault = vi.fn()
        act(() => slider().onKeyDown({ key, altKey, preventDefault }))
        expect(preventDefault).toHaveBeenCalledTimes(altKey ? 0 : 1)
      }
      expect(slider()['aria-valuetext']).toContain('99,999 of 100,000 returns · >99.99%')
      key('ArrowRight')
      expect(slider()['aria-valuetext']).toContain('1 of 100,000 returns · <0.01%')
      key('Home')
      expect(slider()['aria-valuenow']).toBe(1)
      key('End')
      key('ArrowLeft', true)
      expect(slider()['aria-valuenow']).toBe(2)
      key('ArrowLeft')
      expect(slider()['aria-valuenow']).toBe(1)
      expect(v.scene().picked).toBe(0)
      expect(v.scene().s.attribute).toBe('height')
      expect(v.selected).not.toHaveBeenCalled()
    } finally {
      v.dispose()
    }
  })
  it('restores the plotted field, selection and fitted camera after inspecting a tree', () => {
    const v = render('#model=a&color=height&az=127&el=62&zoom=3&dx=4&dy=5&assigned=1')
    try {
      const original = v.scene()
      act(() => v.scene().isolate(2))
      expect(v.scene().s.filters.segment).toBe(1)
      expect(v.scene().canReturn).toBe(true)
      expect(v.scene().camera).toMatchObject({ azimuth: 127, elevation: 62, zoom: 1, panX: 0, panY: 0 })
      act(() => v.scene().changeModel('b'))
      expect(v.scene().s.filters.segment).toBe(2)
      act(() => v.scene().leaveIsolation())
      expect(v.scene().s).toEqual(original.s)
      expect(v.scene().camera).toEqual(original.camera)
      expect(v.scene().picked).toBe(2)
      expect(v.scene().canReturn).toBe(false)
      act(() => v.scene().isolate(0))
      expect(v.scene().s.filters.segment).toBeNull()
    } finally {
      v.dispose()
    }
  })
  it('describes local Potree root offsets without inventing an EPSG code or a file-wide minimum', () => {
    const v = render('', {
      ...cloud,
      crs: 0,
      local: { normalized: false, originZ: 432.125, segments: true, potree: true, format: -1, withheld: 2 },
    })
    try {
      v.click('Inspect distribution of Z above minimum')
      v.click('Inspect distribution of Local X')
      expect(v.text()).toContain('lowest non-withheld Z in the Potree root (432.125 m)')
      expect(v.text()).toContain('local metric frame')
      expect(v.text()).not.toContain('EPSG:0')
    } finally {
      v.dispose()
    }
  })
  it('keeps the Potree overview reference when a finer crop has a different minimum', () => {
    const v = render('', {
      ...cloud,
      local: {
        normalized: false,
        originZ: 432.125,
        segments: true,
        potree: true,
        potreeDepth: 3,
        format: -1,
        withheld: 2,
      },
    })
    try {
      v.click('Inspect distribution of Z above minimum')
      expect(v.text()).toContain('lowest non-withheld Z in the Potree overview (432.125 m)')
      expect(v.text()).toContain('-0.125 – 10 m')
    } finally {
      v.dispose()
    }
  })
  it('changes to the right model and point channel together, remapping the picked segment and clearing incompatible filters', () => {
    const v = render('#view=voxels&model=a&segment=0&return=20&hidden=1&mask=1,5&scale=1,5')
    try {
      expect(v.text()).toContain('Loaded sample · 4 of 200 returns')
      expect(v.text()).toContain('Constant')
      expect(v.button('Colour points by Segment score · Model A').props.disabled).toBe(true)
      expect(v.text()).toContain('4 missing')
      v.click('Colour points by Predicted species ID · Model B')
      expect(v.scene().s).toMatchObject({
        mode: 'points',
        model: 'b',
        attribute: 'species',
        scale: null,
        filters: { segment: 6, hidden: [], field: null },
      })
      expect(v.selected).toHaveBeenCalledOnce()
      expect(v.button('Colour points by Predicted species ID · Model B').props['aria-pressed']).toBe(true)
      v.click('Colour points by LAS classification')
      expect(v.scene().s).toMatchObject({ model: 'b', attribute: 'class' })
      v.click('Inspect distribution of LAS classification')
      expect(v.selected).toHaveBeenCalledTimes(2)
      expect(v.text()).toContain('2 · Ground')
      expect(v.text()).toContain('3 of 4 returns')
      v.click('Next bar')
      expect(v.text()).toContain('1 · Unclassified')
      v.click('Inspect distribution of LAS classification')
      expect(v.button('Inspect distribution of LAS classification').props['aria-expanded']).toBe(false)
    } finally {
      v.dispose()
    }
  })
  it('picks a supported comparison model, disables unsupported fields and keeps GPS ranges distinct', () => {
    const v = render('#model=c')
    try {
      v.click('Colour points by Assignment status')
      expect(v.scene().s).toMatchObject({ model: 'a', attribute: 'agreement' })
      expect(v.text()).not.toContain('Colour points by GPS time')
      expect(rangeText([396501209.25, 396501209.5], 's', 6)).toBe('396,501,209.25 – 396,501,209.5 s')
      expect(rangeText([0.000001, 0.000002])).toBe('0.000001 – 0.000002')
      expect(rangeText([-0.000001, 0])).toBe('-0.000001 – 0')
      expect(rangeText([-0.000001, -0.000001])).toBe('-0.000001')
    } finally {
      v.dispose()
    }
  })
})
