import { readFileSync } from 'node:fs'
import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { NeuralViews } from './NeuralComparison'
import {
  checkNeuralSnapshot,
  neuralAssignments,
  neuralCrop,
  neuralCoverage,
  neuralReturnGroups,
  type NeuralSnapshot,
} from './neuralData'
import type { IsolatedPoint, TreeCrop } from '../treeIsolation'
import { provideWindowTimers } from '@/lib/testing/windowTimers'

// Radix Select clears a timer through window when it unmounts.
provideWindowTimers()
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }))
vi.mock('./ComparisonMap', () => ({
  ComparisonMap: (p: {
    crop?: TreeCrop
    picked?: IsolatedPoint | null
    onPointPick?: (point: IsolatedPoint) => void
    features?: { features: unknown[] }
    assignments: Record<string, string>
  }) => (
    <div
      data-map="neural"
      data-crop={p.crop?.id}
      data-points={p.crop?.points}
      data-picked={p.picked?.index}
      data-pick={p.onPointPick}
      data-features={p.features?.features.length}
      data-labels={p.assignments}
    />
  ),
  sameCamera: () => true,
}))
vi.mock('./ComparisonProfile', () => ({
  ComparisonProfile: (p: {
    angle: number
    crop: TreeCrop
    picked: IsolatedPoint | null
    onPick: (point: IsolatedPoint) => void
  }) => (
    <div
      data-profile={p.crop.id}
      data-angle={p.angle}
      data-points={p.crop.points}
      data-picked={p.picked?.index}
      data-pick={p.onPick}
    />
  ),
}))
const snapshot: NeuralSnapshot = JSON.parse(readFileSync(new URL('./neural.generated.json', import.meta.url), 'utf8'))
describe('matched preliminary neural results', () => {
  it('checks coverage and original-row label alignment in the actual artifact', () => {
    expect(() => checkNeuralSnapshot(snapshot, snapshot.source_sha256)).not.toThrow()
    expect(snapshot.common_chunks).toBe(416)
    expect(snapshot.common_returns).toBe(39346491)
    expect(snapshot.assignment_disagreement_returns).toBe(6360525)
    expect(snapshot.models.sat.assigned).toBe(25149492)
    expect(snapshot.models.forainet.assigned).toBe(22016451)
    expect(snapshot.common_returns).toBeLessThan(snapshot.total_returns)
    const sample = snapshot.samples[0],
      crop = neuralCrop(snapshot, sample)
    expect(crop.budget_limited).toBe(true)
    for (const model of ['sat', 'forainet'] as const) {
      const labels = neuralAssignments(sample, model, 'instance')
      for (let i = 0; i < crop.points.length; i++) {
        const p = crop.points[i]
        expect(p.index).toBe(sample.points[i][4])
        expect(labels[`${p.node}:${p.index}`]).toBe(
          sample.models[model].instance[i] < 0 ? '0' : `${model}-candidate-${sample.models[model].instance[i]}`,
        )
      }
    }
    expect(neuralCoverage(snapshot, 'sat', true)).toEqual(neuralCoverage(snapshot, 'forainet', true))
  })
  it('rejects wrong sources, incomplete labels and overstated completion', () => {
    expect(() => checkNeuralSnapshot(snapshot, 'wrong-source')).toThrow(/different LiDAR/)
    expect(() => checkNeuralSnapshot({ ...snapshot, whole_tile_complete: true })).toThrow(/execution scope/)
    expect(() => checkNeuralSnapshot({ ...snapshot, samples: [] })).toThrow(/samples/)
    const broken = structuredClone(snapshot)
    broken.samples[0].points[0][4] = 4.5
    expect(() => checkNeuralSnapshot(broken)).toThrow(/sample/)
    broken.samples[0].points[0][4] = snapshot.samples[0].points[0][4]
    broken.samples[0].models.sat.instance.pop()
    expect(() => checkNeuralSnapshot(broken)).toThrow(/labels/)
  })
  it('uses source rows across models, including candidate zero and unassigned points', () => {
    const sample = snapshot.samples.find((s) => s.id === '7-25')!
    const groups = neuralReturnGroups(sample, 19878702)!
    expect(groups.sat).toMatchObject({ id: 14, pointClass: 'Tree' })
    expect(groups.forainet).toMatchObject({ id: 0, pointClass: 'Live branches' })
    expect(groups.sat.rows.size).toBe(13)
    expect(groups.forainet.rows.size).toBe(10)
    expect(groups.shared).toBe(9)
    expect(groups.forainet.rows.has(19878702)).toBe(true)
    expect(neuralReturnGroups(sample, null)).toBeNull()
    expect(neuralReturnGroups(sample, 544)).toBeNull()
    const background = neuralReturnGroups(sample, 4737247)!
    expect(background.sat.id).toBeNull()
    expect(background.forainet.rows.size).toBe(0)
    expect(background.shared).toBe(0)
  })
  it('isolates an identical sample in both 3D and profile views and resets on chunk changes', async () => {
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<NeuralViews data={snapshot} basemap="none" initialView="3d" />)
    })
    const root = renderer!.root
    const selectChunk = (id: string) =>
      act(async () =>
        root.findByProps({ 'aria-label': 'Neural point sample' }).props.onChange({ target: { value: id } }),
      )
    const button = (label: string) => root.findAllByType('button').find((b) => b.children.join('') === label)!
    const click = (label: string) => act(async () => button(label).props.onClick())
    const panes = () => root.findAll((n) => !!n.props['data-points'])
    const selected = () => panes().map((n) => n.props['data-picked'])
    const rows = () => panes().map((n) => n.props['data-points'].map((p: IsolatedPoint) => p.index))
    const pickFrom = (pane: number, index: number) =>
      act(async () => {
        const props = panes()[pane].props
        props['data-pick'](props['data-points'].find((p: IsolatedPoint) => p.index === index))
      })
    await selectChunk('7-25')
    await pickFrom(1, 19878702)
    expect(selected()).toEqual([19878702, 19878702])
    await click('Isolate B')
    const sample = snapshot.samples.find((s) => s.id === '7-25')!
    const expected = sample.points.filter((_, i) => sample.models.forainet.instance[i] === 0).map((p) => p[4])
    expect(rows()).toEqual([expected, expected])
    await click('Point classes')
    await click('Side profiles')
    expect(rows()).toEqual([expected, expected])
    expect(selected()).toEqual([19878702, 19878702])
    await pickFrom(0, 19879575)
    await click('Isolate A')
    expect(rows()[0]).toHaveLength(13)
    expect(rows()[0]).toEqual(rows()[1])
    await click('3D samples')
    expect(selected()).toEqual([19879575, 19879575])
    await click('Show all')
    await pickFrom(0, 4737247)
    expect(button('Isolate A').props.disabled).toBe(true)
    expect(button('Isolate B').props.disabled).toBe(true)
    await click('Clear selection')
    await click('Inspect a return')
    expect(selected()).toEqual([4737434, 4737434])
    await act(async () => root.findByProps({ 'aria-label': 'Next sampled return' }).props.onClick())
    expect(selected()).toEqual([4737453, 4737453])
    expect(button('Isolate A').props.disabled).toBe(true)
    expect(button('Isolate B').props.disabled).toBe(false)
    await click('Isolate B')
    expect(rows()[0]).toHaveLength(81)
    expect(rows()[0]).toEqual(rows()[1])
    await selectChunk('0-28')
    expect(selected()).toEqual([undefined, undefined])
    expect(rows()[0]).toHaveLength(660)
    expect(rows()[0]).toEqual(rows()[1])
    await act(async () => renderer!.unmount())
  })
  it('switches coverage, matched 3D points, semantic colours and rotated side profiles', async () => {
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<NeuralViews data={snapshot} basemap="none" />)
    })
    const maps = () => renderer!.root.findAllByProps({ 'data-map': 'neural' })
    const select = (label: string, value: string) =>
      act(async () =>
        renderer!.root
          .findAllByType(SegmentedControl)
          .find((n) => n.props.label === label)!
          .props.onChange(value),
      )
    expect(maps().map((m) => m.props['data-features'])).toEqual([416, 416])
    expect(maps()[0].props['data-crop']).toBeUndefined()
    await select('Neural comparison view', '3d')
    expect(maps().map((m) => m.props['data-crop'])).toEqual([snapshot.samples[0].id, snapshot.samples[0].id])
    expect(maps()[0].props['data-features']).toBeUndefined()
    await select('Neural point colours', 'semantic')
    expect(Object.values(maps()[0].props['data-labels']).every((v) => String(v).startsWith('sat-class-'))).toBe(true)
    await act(async () =>
      renderer!.root
        .findByProps({ 'aria-label': 'Neural point sample' })
        .props.onChange({ target: { value: snapshot.samples[1].id } }),
    )
    expect(maps()[0].props['data-crop']).toBe(snapshot.samples[1].id)
    await select('Neural comparison view', 'profile')
    expect(maps()).toHaveLength(0)
    await act(async () =>
      renderer!.root
        .findAll((n) => typeof n.type === 'string' && n.props['aria-label'] === 'Neural profile rotation')[0]
        .props.onChange({ target: { value: '90' } }),
    )
    expect(renderer!.root.findAll((n) => n.props['data-profile']).map((n) => n.props['data-angle'])).toEqual([90, 90])
    await act(async () => renderer!.unmount())
  })
})
