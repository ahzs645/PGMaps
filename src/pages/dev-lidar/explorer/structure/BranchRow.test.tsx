import { expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { BranchRow } from './BranchRow'
import { renderLayer } from './layerHarness'
import { FORMAT, MAX_BYTES } from './model'

provideWindowTimers()
vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({ PointScene: () => null }))

const render = (hash?: string) =>
  renderLayer((c, extras) => <BranchRow c={c} extras={extras} />, 'Local tree model JSON', hash)
const mesh = {
  vertices: [
    [0, 0, 0],
    [0, 0, 1],
    [2, 1, 0],
  ],
  faces: [[0, 1, 2]],
}
const stem = { id: 1, parent: null, start: [500010, 5970010, 0], end: [500010, 5970010, 8], radius: 0.2 }
const file = (...trees: unknown[]) => ({ format: FORMAT, units: 'm', source: 'Local test', trees })

it('draws nothing until a person picks a file or the example, whoever asks for the layer', async () => {
  const linked = await render('#with=branches')
  expect(linked.open()).toBe(true)
  expect(linked.extras().shown).toHaveLength(0)
  expect(linked.button('Show synthetic example')).toBeDefined()
  const { eye, open, extras, press, text } = await render()
  expect(open()).toBe(false)
  await eye()
  expect(open()).toBe(true)
  expect(extras().branches.visible).toBe(false)
  await press('Show synthetic example')
  expect(extras().branches.visible).toBe(true)
  expect(extras().branches.summary).toMatch(/synthetic cylinders/)
  expect(extras().drawn.triangles!.positions.length).toBeGreaterThan(1000)
  // In the row and in the legend.
  expect(text().match(/Synthetic example/g)!.length).toBeGreaterThanOrEqual(2)
  await eye()
  expect(extras().branches.geometry).toBeNull()
  expect(extras().branches.legend).toBeFalsy()
  await eye()
  expect(extras().branches.visible).toBe(true)
})

it('shares picks between the scene and the table, isolates a tree and keeps it across representations', async () => {
  const { press, extras, label, button, act, root } = await render('#with=branches')
  await press('Show synthetic example')
  const layer = () => extras().branches
  const all = layer().geometry!.triangles!.positions.length
  await act(() => layer().pick!(0))
  expect(label('Tree inspection')).toBeDefined()
  expect(label('Inspect tree A01')!.props['aria-pressed']).toBe(true)
  await press('Show only this tree')
  expect(layer().geometry!.triangles!.positions.length).toBeLessThan(all / 2)
  await press('Axes')
  expect(layer().geometry!.triangles).toBeUndefined()
  expect(layer().view.selection?.index).toBe(0)
  await press('Mesh')
  expect(layer().view.selection?.index).toBeNull()
  await act(() => layer().pick!(0))
  expect(label('Next face')!.props.disabled).toBe(false)
  // A pick elsewhere closes the card. The isolated tree stays alone.
  await act(() => extras().pick(null))
  expect(label('Tree inspection')).toBeUndefined()
  expect(layer().view.only?.id).toBe('A01')
  await press('Inspect tree ' + layer().available[1].id)
  expect(layer().view.only).toBe(layer().available[1])
  await press('Show other trees')
  expect(layer().view.only).toBeNull()
  await press('Clear tree selection')
  expect(root.findAllByProps({ 'aria-label': 'Tree inspection' })).toHaveLength(0)
  expect(button('Show other trees')).toBeUndefined()
})

it('places a file by its coordinates, or says that its position is unknown', async () => {
  const { load, extras, text } = await render('#with=branches')
  await load(file({ id: 1, cylinders: [stem] }))
  expect(extras().branches.placement).toMatchObject({ spot: 'map', matched: true })
  expect(extras().branches.geometry!.triangles!.positions[0]).toBeCloseTo(10, 0)
  expect(text()).toContain('The alignment is not checked')
  expect(text()).not.toMatch(/Synthetic example|registered/i)
  await load(file({ id: 3, mesh }))
  expect(extras().branches.placement).toMatchObject({ spot: 'centre', matched: false })
  expect(text()).toContain('Position unknown')
  expect(text()).toContain('Not at its real position')
})

it('keeps the open file after a rejected one, and forgets it when closed', async () => {
  const { load, extras, text, button, act, open, fold } = await render('#with=branches')
  await load({}, MAX_BYTES + 1)
  expect(text()).toContain('Select a JSON file up to 8 MiB.')
  expect(extras().branches.visible).toBe(false)
  await load('{')
  expect(text()).toContain('Invalid JSON. Check the file format.')
  await load(file({ id: 3, mesh }))
  expect(button('Axes')!.props.disabled).toBe(true)
  const { geometry } = extras().branches
  expect(geometry!.triangles!.positions).toHaveLength(9)
  await load({ format: 'unsupported' })
  expect(text()).toContain('The open file was kept.')
  expect(extras().branches.geometry).toBe(geometry)
  // Folding the row unmounts its controls and nothing else.
  await fold()
  expect(open()).toBe(false)
  expect(extras().branches.geometry).toBe(geometry)
  await act(() => extras().branches.close())
  expect(extras().shown).toHaveLength(0)
  expect(extras().code).toBe('')
})
