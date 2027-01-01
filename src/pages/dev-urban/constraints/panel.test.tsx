import { withBase } from '@/lib/dataUrl'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadText } from '@/lib/download'
import { createStudy } from '../study'
import { useConstraints } from './index'
import { CONSTRAINTS, type ConstraintInput } from './model'
import { clipConstraints, type ConstraintResult } from './overlay'

vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))
vi.mock('@/components/ui/map-layers', () => ({ MapFillLayer: () => null, MapLineLayer: () => null }))
vi.mock('@/lib/studyArea/regions', () => ({
  loadStudyAreaRegions: () =>
    Promise.resolve([{ code: '38', name: 'City of Prince George', feature: { geometry: city } }]),
}))

const site = siteRectangle([-122.75, 53.91], 100, 100)
const city = siteRectangle([-122.75, 53.91], 500, 500)
const study = (area: GeoJSON.Polygon) =>
  createStudy({ site: area, corridor: null, floorHeightM: 3.2, baseline: [], proposed: [] })
const current = study(site)
const elsewhere = study(siteRectangle([1, 1], 100, 100))
class Job {
  onmessage!: (event: { data: { result: ConstraintResult } }) => void
  postMessage(input: ConstraintInput) {
    this.onmessage({ data: { result: clipConstraints(input) } })
  }
  terminate = vi.fn()
}
function Probe({ model = current, baseline = false } = {}) {
  const { panel, layers } = useConstraints({ study: model, baseline, active: true })
  return (
    <>
      {panel}
      {layers}
    </>
  )
}

let view: ReactTestRenderer
afterEach(() => {
  if (view) act(() => view.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('requests only the chosen layer on demand and clears stale results on failed requests or outside sites', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('Worker', Job)
  const response = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: site, properties: {} }] }
  const load = vi.fn(async () => new Response(JSON.stringify(response)))
  vi.stubGlobal('fetch', load)
  act(() => {
    view = create(<Probe />)
  })
  const settle = async () => {
    await act(async () => {
      await vi.dynamicImportSettled()
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
  }
  const click = (name: string) =>
    act(() =>
      view.root
        .findAllByType('button')
        .find((b) => b.props['aria-label'] === name || b.children.includes(name))!
        .props.onClick(),
    )
  const fills = () => view.root.findAllByType(MapFillLayer)
  click('Site constraints')
  click('Wildfire')
  expect(load).not.toHaveBeenCalled()
  act(() => view.root.findByType(ToggleRow).props.onClick())
  await settle()
  expect(load).toHaveBeenCalledTimes(1)
  expect(load).toHaveBeenCalledWith(withBase(CONSTRAINTS.wildfire.source), undefined)
  expect(fills()).toHaveLength(1)
  expect(view.root.findByType(MapLineLayer).props.filter.at(-1)).toBe('proposed')
  act(() => view.update(<Probe baseline />))
  expect(view.root.findByType(MapLineLayer).props.filter.at(-1)).toBe('existing')
  click('Export constraints GeoJSON')
  const [text, name] = vi.mocked(downloadText).mock.calls[0]
  expect(name).toBe('urban-wildfire-constraints.geojson')
  expect(JSON.parse(text).metadata).toMatchObject({
    share_of_site: expect.closeTo(1),
    source_layer: expect.stringMatching(/\/48$/),
  })
  load.mockResolvedValueOnce(new Response('unavailable', { status: 404 }))
  click('Flood hazard')
  await settle()
  expect(fills()).toHaveLength(0)
  expect(JSON.stringify(view.toJSON())).toContain('Overlap is unknown')
  click('Retry')
  await settle()
  expect(fills()[0].props.fillColor).toBe(CONSTRAINTS.flood.color)
  act(() => view.update(<Probe model={elsewhere} />))
  expect(fills()).toHaveLength(0)
  expect(JSON.stringify(view.toJSON())).toContain('outside the Prince George')
})
