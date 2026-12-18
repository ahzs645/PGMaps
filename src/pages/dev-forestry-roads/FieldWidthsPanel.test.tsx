import { createElement, type ReactNode } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FieldWidthsPanel } from './FieldWidthsPanel'
import type { ProvincialFieldWidth } from './provincialStreamData'
import type { ContextFeature, Coordinate } from './types'

vi.mock('@/components/ui/info-tip', () => ({
  InfoTip: ({ children }: { children: ReactNode }) => createElement('aside', {}, children),
}))

let renderer: ReactTestRenderer | undefined
afterEach(async () => {
  await act(async () => renderer?.unmount())
  renderer = undefined
})
const text = (node: ReactTestInstance | string): string =>
  typeof node === 'string' ? node : node.children.map(text).join('')

const stream: ContextFeature = {
  id: 'bc-fwa-1-0',
  name: 'FWA flow arc 1',
  kind: 'stream',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122.8, 54],
      [-122.79, 54],
    ],
  },
}
const north = (m: number): Coordinate => [-122.795, 54 + m / 111_195]
const width = (id: string, m: number, widthM: number | null): ProvincialFieldWidth => ({
  dataset: id === '1' ? 'pscis' : 'fdis',
  id,
  recordId: null,
  coordinate: north(m),
  widthM,
  measuredOn: '2010-09-24',
  visibleChannel: null,
  intermittent: null,
  gradientPercent: null,
  fishObserved: null,
  locationConfident: null,
})

async function draw(widths: ProvincialFieldWidth[] | undefined, onUse = vi.fn()) {
  await act(async () => {
    renderer = create(createElement(FieldWidthsPanel, { stream, widths, recordedWidthM: null, onUse }))
  })
  return renderer!.root
}

describe('FieldWidthsPanel', () => {
  it('asks for the provincial query when it holds no measured widths', async () => {
    const root = await draw(undefined)
    expect(text(root)).toMatch(/Load BC streams & evidence/)
  })

  it('asks for a field measurement when the query has no nearby records', async () => {
    const root = await draw([width('2', 400, 3)])
    expect(text(root)).toMatch(/No PSCIS or FDIS records within 150 m.*Measure in the field/)
  })

  it('keeps a nearby fish sighting visible even with no measured width', async () => {
    const root = await draw([{ ...width('1', 30, null), fishObserved: true }])
    expect(text(root.findByProps({ 'aria-expanded': false }))).toContain('No width')
    expect(root.findAll((n) => n.type === 'p' && text(n).includes('A crew saw fish nearby'))).toHaveLength(1)
  })

  it('lists nearby widths with their classes, flags a disagreement and writes only on Use', async () => {
    const onUse = vi.fn()
    const root = await draw([width('1', 20, 0.9), width('2', 90, 6)], onUse)
    const all = text(root)
    expect(all).toMatch(/S4 if fish-bearing or in a community watershed, otherwise S6/)
    expect(all).toMatch(/S2 if fish-bearing or in a community watershed, otherwise S5/)
    expect(all).toMatch(/Widths suggest S4 or S2 for fish streams/)
    const toggle = root.findByProps({ 'aria-expanded': false })
    expect(text(toggle)).toContain('0.9–6 m')
    await act(async () => toggle.props.onClick())
    expect(toggle.props['aria-expanded']).toBe(true)
    expect(onUse).not.toHaveBeenCalled()
    const use = root.findAll((n) => n.type === 'button' && /Use 0.9 m/.test(text(n)))[0]
    await act(async () => use.props.onClick())
    expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ id: '1', widthM: 0.9 }))
  })
})
