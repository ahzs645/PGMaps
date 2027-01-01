import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { PointScene } from '@pgmaps/geo-toolkit/visualizations/react'
import { StructureView } from './StructureView'
import { FORMAT, MAX_BYTES } from './model'

provideWindowTimers()

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({ PointScene: () => null }))

describe('branch model session', () => {
  it('shares picks, fits isolation, switches representation and only replaces the model on valid local input', async () => {
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<StructureView />)
    })
    const root = renderer!.root
    const scene = () => root.findByType(PointScene).props
    const label = (name: string) => root.findByProps({ 'aria-label': name })
    const button = (name: string) => root.findAllByType('button').find((b) => b.children.includes(name))!
    const click = (name: string) => act(async () => button(name).props.onClick())
    const load = (data: unknown, size = 100) =>
      act(async () => {
        label('Local tree model JSON').props.onChange({
          target: { files: [{ size, text: async () => JSON.stringify(data) }] },
        })
      })
    expect(scene().label).toContain('Synthetic')
    const all = scene().triangles.positions.length
    await act(async () => scene().onPick(1))
    expect(label('Inspect tree A01').props['aria-pressed']).toBe(true)
    expect(scene().selected).toBe(0)
    await click('Isolate tree')
    expect(scene().triangles.positions.length).toBe(all / 3)
    await click('Axes')
    expect(scene().lines.pickIndices).toContain(1)
    expect(scene().selected).toBe(0)
    await click('Mesh')
    expect(scene().selected).toBeNull()
    await act(async () => scene().onPick(1))
    expect(label('Next face').props.disabled).toBe(false)
    await load({}, MAX_BYTES + 1)
    expect(scene().label).toContain('Synthetic')
    expect(root.findByProps({ role: 'alert' }).children.join('')).toContain('8 MiB')
    await load({
      format: FORMAT,
      units: 'm',
      source: 'Local test',
      trees: [
        {
          id: 3,
          mesh: {
            vertices: [
              [0, 0, 0],
              [0, 0, 1],
              [2, 1, 0],
            ],
            faces: [[0, 1, 2]],
          },
        },
      ],
    })
    expect(scene().label).toContain('Local')
    expect(button('Axes').props.disabled).toBe(true)
    expect(scene().triangles.positions).toHaveLength(9)
    await load({ format: 'unsupported' })
    expect(scene().label).toContain('Local')
    expect(scene().triangles.positions).toHaveLength(9)
    await act(async () => label('Restore example').props.onClick())
    expect(scene().label).toContain('Synthetic')
    await act(async () => renderer!.unmount())
  })
})
