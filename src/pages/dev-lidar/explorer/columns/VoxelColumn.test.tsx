import type { ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Cloud } from '../cloud'
import { useScene, type SceneController } from '../useScene'
import { VoxelColumn } from './VoxelColumn'

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({
  SizedChart: ({ children }: { children: (w: number) => ReactNode }) => <div>{children(246)}</div>,
}))

const cloud: Cloud = {
  id: 'column-example',
  label: 'Column example',
  crs: 26911,
  size: 3,
  origin: [500000, 5700000],
  source: 'example',
  sourceCount: 200,
  ids: new Uint32Array([10, 20, 30, 40, 50, 60, 70, 80]),
  positions: new Float32Array([
    0.1, 0.1, 0, 0.1, 0.1, 0.49, 0.1, 0.1, 0.5, 0.1, 0.1, 2.5, 0.1, 0.1, 2.8, 0.1, 0.1, -0.01, 0.5, 0.1, 0.2, 0.5, 0.1,
    -0.01,
  ]),
  heightRange: [-0.01, 2.8],
  models: [{ id: 'source', label: 'Source', instance: new Int32Array(8).fill(-1) }],
}

function render(hash: string) {
  let view!: ReactTestRenderer
  function App() {
    const c = useScene(cloud, hash)
    return <VoxelColumn c={c} />
  }
  act(() => {
    view = create(<App />)
  })
  const scene = () => view.root.findByType(VoxelColumn).props.c as SceneController
  const slider = () => view.root.findByProps({ role: 'slider' })
  const pick = (index: number | null) => act(() => scene().pick(index))
  return {
    scene,
    pick,
    slider,
    text: () => JSON.stringify(view.toJSON()),
    label: () => slider().props['aria-valuetext'],
    click: (name: string) => act(() => view.root.findByProps({ 'aria-label': name }).props.onClick()),
    key: (key: string) => act(() => slider().props.onKeyDown({ key, preventDefault: vi.fn() })),
    hit: (clientY: number) =>
      act(() => slider().props.onClick({ clientY, currentTarget: { getBoundingClientRect: () => ({ top: 0 }) } })),
    inspect: () =>
      act(() =>
        view.root
          .findAllByType('button')
          .find((x) => x.children.join('') === 'Inspect a contributing return')!
          .props.onClick(),
      ),
    dispose: () => act(() => view.unmount()),
  }
}
describe('column interaction', () => {
  it('steps through hidden hits without moving the current pick, then maps a visible band to its raw grid index', () => {
    const v = render('#view=voxels&cell=0.5&min=2')
    try {
      expect(v.text()).toBe('null')
      v.pick(0)
      expect(v.slider().props['aria-valuemax']).toBe(3)
      expect(v.label()).toBe('0 to <0.5 m · 2 returns')
      expect(v.text()).toContain('1 return below 0 m excluded')
      v.click('Higher occupied band')
      expect(v.label()).toBe('0.5 to <1 m · 1 return · below display minimum')
      expect(v.scene().selectedCell).toBe(0)
      v.click('Higher occupied band')
      expect(v.scene().selectedCell).toBe(2)
      expect(v.scene().displayIndex).toBe(1)
      expect(v.label()).toBe('2.5 to <3 m · 2 returns')
      v.key('Home')
      expect(v.scene().selectedCell).toBe(0)
      v.hit(36) // Gap at 1.5 to 2 m
      expect(v.scene().selectedCell).toBe(0)
      v.hit(13)
      expect(v.scene().selectedCell).toBe(2)
      v.inspect()
      expect(v.scene().s.mode).toBe('points')
      expect(v.scene().picked).toBe(3)
      expect(v.text()).toBe('null')
    } finally {
      v.dispose()
    }
  })
  it('selects an individual return within a surface band, retaining negative heights and the whole-cell minimum', () => {
    const v = render('#view=surface&cell=0.5&min=3')
    try {
      v.pick(0)
      expect(v.slider().props['aria-valuemax']).toBe(4)
      expect(v.label()).toBe('2.5 to <3 m · 2 returns')
      v.key('ArrowDown')
      expect(v.label()).toBe('0.5 to <1 m · 1 return')
      v.key('Home')
      expect(v.label()).toBe('-0.5 to <0 m · 1 return')
      expect(v.scene().selectedCell).toBe(0)
      v.inspect()
      expect(v.scene().s.mode).toBe('points')
      expect(v.scene().picked).toBe(5)
    } finally {
      v.dispose()
    }
  })
  it('drops the old column on a changed selection and resolves contributors through filtered rows', () => {
    const v = render('#view=voxels&cell=0.5')
    try {
      v.pick(0)
      act(() => v.scene().setBoundary(new Uint8Array([0, 0, 0, 0, 1, 0, 1, 0])))
      expect(v.text()).toBe('null')
      v.pick(0)
      expect(v.slider().props['aria-valuemax']).toBe(1)
      expect(v.label()).toBe('2.5 to <3 m · 1 return')
      v.inspect()
      expect(v.scene().picked).toBe(4)
    } finally {
      v.dispose()
    }
  })
})
