import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from '../cloud'
import { useScene, type SceneController } from '../useScene'
import { SectionView } from './SectionView'

provideWindowTimers()

it('keeps the same absolute-Z file return through a direction change and the 3D draw limit', () => {
  const cloud: Cloud = {
    id: 'local',
    label: 'Survey',
    source: 'local',
    size: 20,
    crs: 3157,
    origin: [500000, 5900000],
    sourceCount: 3,
    ids: new Uint32Array([0, 777, 123]),
    positions: new Float32Array([5, 8, 2, 8, 9, 9, 17, 15, 5]),
    heightRange: [2, 9],
    models: [{ id: 'none', label: 'No model', instance: new Int32Array([-1, -1, -1]) }],
    local: { normalized: false, originZ: 602, segments: false, withheld: 0, format: 3 },
  }
  const open = vi.fn()
  let view: ReturnType<typeof create>
  const scene = () => view.root.findByType(SectionView).props.c as SceneController
  function LocalPlot() {
    const c = useScene(cloud, '')
    return <SectionView c={c} onOpen3D={open} />
  }
  act(() => {
    view = create(<LocalPlot />)
  })
  const click = (name: string) =>
    act(() =>
      view.root
        .findAllByType('button')
        .find((b) => b.children.some((child) => typeof child === 'string' && child.trim() === name))!
        .props.onClick(),
    )
  try {
    act(() => scene().patch({ budget: 1 }))
    click('Highest return')
    expect(scene().picked).toBe(1)
    expect(scene().displayIndex).toBe(0)
    expect([...scene().geometry!.indices]).toEqual([1])
    const details = JSON.stringify(
      view!.root
        .findByProps({ 'aria-label': 'Section inspection' })
        .findAllByType('span')
        .map((s) => s.children),
    )
    expect(details).toContain('Z above minimum')
    expect(JSON.stringify(view!.toJSON())).not.toContain('No model')
    click('N–S')
    expect(scene().s.filters.section).toEqual({ axis: 'x', center: 8, width: 10 })
    expect(cloud.ids[scene().picked!]).toBe(777)
    expect(scene().displayIndex).toBe(0)
    expect([...scene().geometry!.indices]).toEqual([1])
    click('Open in 3D')
    expect(open).toHaveBeenCalledOnce()
    expect(scene().s.budget).toBe(1)
    expect(scene().geometry!.indices[scene().displayIndex]).toBe(scene().picked)
  } finally {
    act(() => view.unmount())
  }
})
