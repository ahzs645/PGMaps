import { act, create } from 'react-test-renderer'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { Cloud } from '../cloud'
import { ScaleBar } from '../DisplayControls'
import { LayersPanel } from '../LayersPanel'
import { SheetLegend } from '../SceneLayers'
import { useScene, type SceneController } from '../useScene'
import { readView, viewHash } from '../viewState'

vi.mock('@/components/ui/action-menu', () => ({ ActionMenu: () => null }))

const plot: Cloud = {
  id: '3792',
  label: 'Survey',
  crs: 26911,
  source: 'fixture',
  sourceCount: 2,
  origin: [0, 0],
  size: 50,
  ids: Uint32Array.of(9, 12),
  positions: Float32Array.of(1, 2, 4, 10, 7, 1),
  heightRange: [1, 4],
  models: [{ id: 'fm', label: 'FM', instance: Int32Array.of(1, 2) }],
}

function render(cloud: Cloud, hash: string) {
  function Host() {
    const c = useScene(cloud, hash)
    return (
      <>
        <LayersPanel c={c} onStyles={() => {}} onClose={() => {}} closeButton={null} />
        <SheetLegend c={c} />
      </>
    )
  }
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(<Host />)
  })
  onTestFinished(() => {
    act(() => renderer.unmount())
  })
  const { root } = renderer
  const eye = (label: string) => root.findAllByType('button').find((b) => b.props['aria-label'] === label)
  const current = () => root.findByType(LayersPanel).props.c as SceneController
  const scales = () => root.findAllByType(ScaleBar)
  return { eye, current, scales }
}

it('restores only available sheets, with RGB independent of the scene palette and camera depth', () => {
  const cloud = { ...plot, rgb: Uint8Array.of(0, 0, 0, 100, 50, 150) }
  const { current, eye, scales } = render(cloud, '#sheet=ground&noPoints=1&el=-90')
  expect(current().s).toMatchObject({ sheet: null, hidePoints: false })
  expect(eye('Show Ground elevation · shaded')).toBeUndefined()
  act(() => eye('Show Survey RGB')!.props.onClick())
  expect(current().camera.elevation).toBeGreaterThan(0)
  expect(current().backdrop?.label).toBe('Survey RGB')
  expect(scales()).toHaveLength(0)
  act(() => current().patch({ hidePoints: true }))
  const { s, camera } = current()
  const link = viewHash(cloud, s, camera, null)
  expect(readView(cloud, link).state).toMatchObject({ sheet: 'rgb', hidePoints: true })
  expect(readView(plot, link).state).toMatchObject({ sheet: null, hidePoints: false })
  act(() => current().setCamera({ ...camera, elevation: -15 }))
  expect(current().backdrop).toBeNull()
})

it('distinguishes reconstructed terrain elevation from normalized point height in the legend', () => {
  const cloud = { ...plot, crs: 3157, id: '1-19', elevation: Float64Array.of(504, 510) }
  const { current, eye, scales } = render(cloud, '#sheet=ground&noPoints=1')
  expect(eye('Show Survey RGB')).toBeUndefined()
  expect(current().s).toMatchObject({ sheet: 'ground', hidePoints: true })
  expect(current().backdrop?.unit).toBe('m CGVD2013')
  expect(scales().map((scale) => scale.props.domain)).toEqual([[500, 509]])
  expect(current().bounds[5]).toBe(4)
})
