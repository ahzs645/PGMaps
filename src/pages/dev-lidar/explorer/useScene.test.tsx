import { act, create } from 'react-test-renderer'
import { expect, it, onTestFinished } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import type { Cloud } from './cloud'
import { ScenePanel } from './ScenePanel'
import { sceneCsv } from './sceneExport'
import { validateViewCode } from './overview/share/shareView'
import { useScene, type SceneController } from './useScene'
import { readView, viewHash } from './viewState'

provideWindowTimers()

function example(hash = '', overrides: Partial<Cloud> = {}) {
  const cloud: Cloud = {
    id: 'local',
    label: 'Sample returns',
    crs: 3157,
    size: 10,
    sourceCount: 6,
    source: 'fixture',
    ids: Uint32Array.of(801, 2, 99, 4, 6, 7),
    origin: [0, 0],
    heightRange: [0, 5],
    positions: Float32Array.from({ length: 18 }, (_, k) => Math.floor(k / 3)),
    rgb: Uint8Array.from({ length: 18 }, (_, k) => k + 20),
    intensity: Uint16Array.of(5, 4, 3, 2, 1, 0),
    models: [
      {
        id: 'first',
        label: 'A',
        instance: Int32Array.of(-1, 1, 1, 2, 2, 2),
        semantic: Uint8Array.of(1, 2, 1, 2, 2, 1),
      },
      {
        id: 'second',
        label: 'B',
        instance: Int32Array.of(0, 1, 2, 2, -1, -1),
        semantic: Uint8Array.of(1, 1, 1, 2, 1, 2),
      },
    ],
    ...overrides,
  }
  function Probe({ c: _c }: { c: SceneController }) {
    return null
  }
  function Host() {
    return <Probe c={useScene(cloud, hash)} />
  }
  let renderer!: ReturnType<typeof create>
  act(() => {
    renderer = create(<Host />)
  })
  onTestFinished(() => {
    act(() => renderer.unmount())
  })
  const { root } = renderer
  return () => root.findByType(Probe).props.c as SceneController
}

it('retains position, row and guide buffers across colour changes without exposing source arrays', () => {
  const read = example()
  const start = read()
  act(() => read().goToAttribute('rgb'))
  const rgb = read()
  expect(rgb.selection).toBe(start.selection)
  expect(rgb.lines).toBe(start.lines)
  expect(rgb.points!.indices).toBe(start.points!.indices)
  expect(rgb.points!.positions).toBe(start.points!.positions)
  expect(rgb.points!.colors).not.toBe(start.points!.colors)
  expect(rgb.points!.colors).toEqual(rgb.cloud.rgb)
  act(() => read().attribute('height'))
  act(() => read().patch({ ramp: 'Turbo', reverse: true }))
  const changed = read()
  expect(changed.points!.positions).toBe(start.points!.positions)
  expect(changed.points!.colors).not.toEqual(start.points!.colors)
  expect(changed.lines).toBe(start.lines)
  rgb.points!.positions[0] = 8
  rgb.points!.indices[0] = 5
  rgb.points!.colors[0] = 0
  expect(rgb.cloud.positions[0]).toBe(0)
  expect(rgb.selection.rows[0]).toBe(0)
  expect(rgb.cloud.rgb![0]).toBe(20)
})

function forestMamba(score = Float32Array.of(0, 0.6, 0.6001, 0.01, NaN, 1.008)): Partial<Cloud> {
  const fm = {
    id: 'fm',
    label: 'ForestMamba',
    instance: Int32Array.of(-1, 9, 9, 9, 10, 10),
    score,
    colorId: Uint16Array.of(0, 1, 1, 1, 2, 2),
  }
  return {
    id: '3792',
    crs: 26911,
    models: [fm, { ...fm, id: 'sat', label: 'SegmentAnyTree' }],
  }
}

it('dims each low ForestMamba return independently and preserves IDs, visibility and measured CSV colours', async () => {
  const read = example('#color=instance&return=2', forestMamba())
  const start = read()
  const original = start.points!.colors.slice()
  const csv = await sceneCsv(start).text()
  expect(start.s.dimLowScores).toBe(false)
  expect(start.share()).not.toContain('dimLowScores')
  const panel = () => <ScenePanel c={read()} onSection={() => undefined} />
  let view!: ReturnType<typeof create>
  act(() => {
    view = create(panel())
  })
  const toggle = () => view.root.findByProps({ label: 'Dim low scores' })
  expect(toggle().props.active).toBe(false)
  act(() => toggle().props.onClick())
  act(() => view.update(panel()))
  expect(toggle().props.active).toBe(true)
  const after = read()
  expect(after.points!.positions).toBe(start.points!.positions)
  expect(after.points!.indices).toBe(start.points!.indices)
  expect(after.selection).toBe(start.selection)
  expect(after.displayIndex).toBe(1)
  expect(after.model.instance).toEqual(Int32Array.of(-1, 9, 9, 9, 10, 10))
  for (const i of [0, 1, 3]) expect([...after.points!.colors.slice(i * 3, i * 3 + 3)]).toEqual([41, 41, 41])
  for (const i of [2, 4, 5])
    expect(after.points!.colors.slice(i * 3, i * 3 + 3)).toEqual(original.slice(i * 3, i * 3 + 3))
  expect(start.points!.colors).toEqual(original)
  expect(await sceneCsv(after).text()).toBe(csv)
  expect(after.share()).toContain('dimLowScores=1')
  expect(validateViewCode(after.cloud, after.share())).toEqual({ hash: after.share() })
  const restored = example(after.share(), forestMamba())()
  expect(restored.points!.colors).toEqual(after.points!.colors)
  expect(restored.picked).toBe(after.picked)
  act(() => toggle().props.onClick())
  expect(read().points!.colors).toEqual(original)
  act(() => read().changeModel('sat'))
  act(() => view.update(panel()))
  expect(view.root.findAllByProps({ label: 'Dim low scores' })).toHaveLength(0)
  act(() => view.unmount())
})

it('applies score colours by source row under a draw limit, pinning and ghosting', () => {
  const read = example('#color=instance&dimLowScores=1&h=1,4&return=4&ghost=1', forestMamba())
  act(() => read().patch({ budget: 3 }))
  const c = read()
  expect([...c.points!.indices]).toEqual([0, 2, 3])
  expect(c.displayIndex).toBe(2)
  expect([...c.points!.colors.slice(0, 3)]).toEqual([62, 78, 90])
  expect(c.points!.colors.slice(3, 6)).toEqual(c.colors!.slice(6, 9))
  expect([...c.points!.colors.slice(-3)]).toEqual([41, 41, 41])
})

it('clears score dimming outside scored ForestMamba instance points and rejects unsupported view flags', () => {
  const read = example('#color=instance&dimLowScores=1', forestMamba())
  act(() => read().goToAttribute('rgb'))
  expect(read().points!.colors).toEqual(read().cloud.rgb)
  expect(read().s.dimLowScores).toBe(false)
  act(() => read().attribute('instance'))
  expect(read().s.dimLowScores).toBe(false)
  act(() => read().patch({ dimLowScores: true }))
  act(() => read().changeModel('sat'))
  expect(read().canDimScores).toBe(false)
  expect(read().s.dimLowScores).toBe(false)
  act(() => read().patch({ model: 'fm', dimLowScores: true }))
  expect(read().s.dimLowScores).toBe(true)
  act(() => read().updateMode('surface'))
  expect(read().s.dimLowScores).toBe(false)
  const { cloud } = read()
  for (const hash of [
    '#color=score',
    '#color=height',
    '#color=colorId',
    '#color=instance&model=sat',
    '#color=instance&model=bad',
    '#color=instance&view=voxels',
  ]) {
    expect(readView(cloud, hash + '&dimLowScores=1').state.dimLowScores).toBe(false)
  }
  const scalar = readView(cloud, '#color=score')
  expect(viewHash(cloud, { ...scalar.state, dimLowScores: true }, scalar.camera, null)).not.toContain('dimLowScores')
  expect(readView(cloud, '#color=instance&dimLowScores=true').state.dimLowScores).toBe(false)
  for (const scores of [Float32Array.of(0.1), new Float32Array(6).fill(NaN)]) {
    const c = example('#color=instance&dimLowScores=1', forestMamba(scores))()
    expect(c.canDimScores).toBe(false)
    expect(c.s.dimLowScores).toBe(false)
  }
})

it('reuses a filtered layout, respects a sampling limit, and keeps ghost colours and pinned row IDs intact', () => {
  const read = example('#h=1,4')
  const start = read()
  act(() => read().attribute('rgb'))
  expect(read().points!.positions).toBe(start.points!.positions)
  expect([...read().points!.indices]).toEqual([1, 2, 3, 4])
  expect(read().points!.colors).toEqual(read().cloud.rgb!.slice(3, 15))
  act(() => read().patch({ ghost: true, budget: 3 }))
  expect([...read().points!.indices]).toEqual([0, 2, 4])
  expect([...read().points!.colors.slice(0, 3)]).toEqual([62, 78, 90])
  act(() => read().setPicked(3))
  const pinned = read()
  expect([...pinned.points!.indices]).toEqual([0, 2, 3])
  expect(pinned.displayIndex).toBe(2)
  expect(pinned.points!.positions.slice(-3)).toEqual(pinned.cloud.positions.slice(9, 12))
  expect(pinned.points!.colors.slice(-3)).toEqual(pinned.cloud.rgb!.slice(9, 12))
  act(() => read().goToAttribute('intensity'))
  expect(read().points!.positions).toBe(pinned.points!.positions)
  act(() => read().setPicked(5))
  expect(read().displayIndex).toBe(-1)
  expect([...read().points!.indices]).toEqual([0, 2, 4])
})

it('invalidates a selection when the active field, class values, assignment or segment changes', () => {
  const read = example('#mask=1,2')
  const rows = () => [...read().selection.rows]
  expect(rows()).toEqual([1, 2])
  act(() => read().patch({ attribute: 'intensity' }))
  expect(rows()).toEqual([3, 4])
  act(() => read().goToAttribute('semantic'))
  expect(rows()).toEqual([0, 1, 2, 3, 4, 5])
  act(() => read().filter({ hidden: [1] }))
  expect(rows()).toEqual([1, 3, 4])
  act(() => read().patch({ model: 'second' }))
  expect(rows()).toEqual([3, 5])
  act(() => read().attribute('height'))
  act(() => read().filter({ assigned: true }))
  expect(rows()).toEqual([0, 1, 2, 3])
  act(() => read().changeModel('first'))
  expect(rows()).toEqual([1, 2, 3, 4, 5])
  act(() => read().filter({ assigned: false, segment: 1 }))
  expect(rows()).toEqual([1, 2])
  act(() => read().patch({ model: 'second' }))
  expect(rows()).toEqual([1])
})

it('refreshes swaths, boundary masks and grid membership independently of the colour channel', () => {
  const read = example()
  const start = read()
  act(() => read().filter({ section: { axis: 'x', center: 3, width: 2 } }))
  const section = read()
  expect(section.lines).not.toBe(start.lines)
  expect([...section.selection.rows]).toEqual([2, 3, 4])
  act(() => read().setBoundary(Uint8Array.of(0, 0, 1, 1, 0, 0)))
  expect([...read().selection.rows]).toEqual([2, 3])
  expect(read().lines).toBe(section.lines)
  act(() => read().updateMode('surface'))
  const grid = read().grid
  expect(grid!.assignments.length).toBe(2)
  act(() => read().attribute('intensity'))
  expect(read().grid).toBe(grid)
  act(() => read().filter({ height: [2, 2] }))
  expect([...read().selection.rows]).toEqual([2])
  expect(read().grid).not.toBe(grid)
  act(() => read().updateMode('points'))
  expect([...read().points!.indices]).toEqual([2])
})

it('combines layers, moves the styling between them and restores the same scene from a link', () => {
  const read = example()
  act(() => read().toggleLayer('surface'))
  act(() => read().toggleLayer('voxels'))
  expect(read().s).toMatchObject({ mode: 'points', also: ['voxels', 'surface'] })
  expect(read().shownKinds).toEqual(['points', 'voxels', 'surface'])
  // Picking a voxel makes it the layer that the toolbar edits. The others stay.
  const voxels = read().layers.layers.find((l) => l.kind === 'voxels')!
  act(() => read().pick(voxels.start))
  expect(read().s).toMatchObject({ mode: 'voxels', also: ['points', 'surface'] })
  expect(read().selectedCell).toBe(voxels.indices[0])
  act(() => read().patch({ minimum: 2 }))
  act(() => read().styleLayer('points'))
  expect(read().s).toMatchObject({ mode: 'points', minimum: 1 })
  act(() => read().styleLayer('voxels'))
  expect(read().s.minimum).toBe(2)
  const link = read().share()
  expect(validateViewCode(read().cloud, link)).toEqual({ hash: link })
  expect(readView(read().cloud, link).state).toEqual(read().s)
  // Hiding the styled layer hands the styling to one that is still shown.
  act(() => read().toggleLayer('voxels'))
  expect(read().shownKinds).toEqual(['points', 'surface'])
  expect(read().s.mode).toBe('points')
  act(() => read().updateMode('surface'))
  expect(read().shownKinds).toEqual(['surface'])
})

it('keeps an empty scene empty in its link and brings the points back', () => {
  const read = example()
  act(() => read().hideAll())
  expect(read().shownKinds).toEqual([])
  const link = read().share()
  expect(validateViewCode(read().cloud, link)).toEqual({ hash: link })
  expect(readView(read().cloud, link).state.hidePoints).toBe(true)
  act(() => read().showPoints())
  expect(read().shownKinds).toEqual(['points'])
})
