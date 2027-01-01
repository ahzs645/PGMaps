import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { parseCsvRecords } from '@/lib/parseCsv'
import { compareGround, type GroundInput, type GroundComparison } from '../ground'
import { createStudy } from '../study'
import type { ContextData, LngLat, SiteBuilding } from '../types'
import { ScanPanel } from './index'

provideWindowTimers()

vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))
vi.mock('@/components/ui/info-tip', () => ({ InfoTip: () => null }))

const centre: LngLat = [-122.75, 53.91]
const building: SiteBuilding = {
  id: 'home',
  name: 'Housing',
  source: 'Design',
  geometry: siteRectangle(centre, 20, 20),
  heightM: 9,
  floors: null,
  use: 'Residential',
}
const study = createStudy({
  site: siteRectangle(centre, 100, 100),
  baseline: [],
  proposed: [building],
  floorHeightM: 3,
  corridor: null,
})
const empty = { type: 'FeatureCollection' as const, features: [] }
const context: ContextData = {
  streets: empty,
  trees: empty,
  cycling: empty,
  parks: empty,
  stops: {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: centre } }],
  },
}

let view: ReactTestRenderer
class GroundWorker {
  onmessage!: (event: { data: { result: GroundComparison } }) => void
  postMessage(input: GroundInput) {
    this.onmessage({ data: { result: compareGround(input) } })
  }
  terminate = vi.fn()
}

afterEach(() => {
  if (view) act(() => view.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function panel(layers: ContextData | null = context, unavailable: (keyof ContextData)[] = [], settle = true) {
  vi.useFakeTimers()
  vi.stubGlobal('Worker', GroundWorker)
  const onSelect = vi.fn()
  const onFloorHeight = vi.fn()
  act(() => {
    view = create(
      <ScanPanel
        study={study}
        context={layers}
        unavailable={unavailable}
        colorMode="change"
        onColorMode={vi.fn()}
        onFloorHeight={onFloorHeight}
        onSelect={onSelect}
        selectedId={null}
        baseline={false}
      />,
    )
  })
  if (settle)
    act(() => {
      vi.advanceTimersByTime(200)
    })
  const click = (name: string) => {
    const button = view.root
      .findAllByType('button')
      .find((b) => b.children.includes(name) || b.props['aria-label'] === name)!
    act(() => button.props.onClick())
  }
  const input = (label: string) => view.root.findAllByType('input').find((i) => i.props['aria-label'] === label)!
  return { click, input, onSelect, onFloorHeight }
}

describe('Urban scan controls', () => {
  it('waits for ground coverage and exports the union separately from summed footprints', () => {
    const { click } = panel(context, [], false)
    const csv = () => view.root.findAllByType('button').find((b) => b.props['aria-label'] === 'Download site CSV')!
    expect(csv().props.disabled).toBe(true)
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(csv().props.disabled).toBe(false)
    expect(JSON.stringify(view.toJSON())).toContain('Net coverage')
    click('Download site CSV')
    const rows = parseCsvRecords(vi.mocked(downloadText).mock.calls[0][0])
    const read = (name: string) => rows.find((row) => row.Indicator === name)!
    expect(Number(read('Net coverage').Change)).toBeCloseTo(0.04)
    expect(Number(read('Ground under footprints').Proposed)).toBeCloseTo(400)
    expect(Number(read('Outside mapped footprints').Proposed)).toBeCloseTo(9600)
    expect(read('Repeated footprint area').Existing).toBe('0')
  })

  it('shows a failed context load without claiming zero results or continuing to load', () => {
    const { click } = panel(null, ['streets', 'stops', 'trees', 'parks', 'cycling'])
    click('Access')
    expect(JSON.stringify(view.toJSON())).toContain('Prince George layers are unavailable')
    click('Download site CSV')
    const [csv] = vi.mocked(downloadText).mock.calls[0]
    expect(parseCsvRecords(csv).find((row) => row.Indicator === 'Transit stops')?.Proposed).toBe('')
  })

  it('selects a footprint on the map and commits floor assumptions on blur', () => {
    const { click, input, onSelect, onFloorHeight } = panel()
    click('Locate tallest building')
    expect(onSelect).toHaveBeenCalledWith('home', true)
    act(() => input('Floor height').props.onChange({ target: { value: '4.2' } }))
    expect(onFloorHeight).not.toHaveBeenCalled()
    act(() => input('Floor height').props.onBlur())
    expect(onFloorHeight).toHaveBeenCalledWith(4.2)
  })

  it('preserves the housing assumption when changing views and exports the adjusted access radius', () => {
    const { click, input } = panel()
    click('Use')
    act(() => view.root.findByType(ToggleRow).props.onClick())
    click('Access')
    act(() => input('Access radius').props.onChange({ target: { value: '250' } }))
    click('Download site CSV')
    const [csv, name] = vi.mocked(downloadText).mock.calls[0]
    expect(name).toBe('urban-scan.csv')
    const rows = parseCsvRecords(csv)
    const value = (indicator: string) => rows.find((row) => row.Indicator === indicator)?.Proposed
    expect(value('Housing capacity')).toBe('13')
    expect(value('Access radius')).toBe('250')
    expect(value('Buildings near transit')).toBe('1')
  })

  it('keeps tree and park distances available without transit and locates the farthest footprint', () => {
    const layers: ContextData = {
      ...context,
      trees: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { name: 'Aspen' },
            geometry: { type: 'Point', coordinates: [centre[0], centre[1] + 0.002] },
          },
        ],
      },
      parks: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { name: 'Civic plaza' },
            geometry: siteRectangle(centre, 50, 50),
          },
        ],
      },
    }
    const { click, input, onSelect } = panel(layers, ['stops'])
    click('Access')
    expect(input('Access radius').props.disabled).toBe(false)
    click('Locate footprint farthest from a mapped tree')
    expect(onSelect).toHaveBeenCalledWith('home', true)
    act(() => input('Access radius').props.onChange({ target: { value: '100' } }))
    click('Download site CSV')
    const rows = parseCsvRecords(vi.mocked(downloadText).mock.calls[0][0])
    const value = (indicator: string) => rows.find((row) => row.Indicator === indicator)?.Proposed
    expect(value('Buildings near transit')).toBe('')
    expect(value('Buildings near mapped trees')).toBe('0')
    expect(value('Buildings near parks and open space')).toBe('1')
    expect(Number(value('Farthest from mapped trees'))).toBeCloseTo(222.38985, 4)
    expect(value('Farthest from parks and open space')).toBe('0')
  })
})
