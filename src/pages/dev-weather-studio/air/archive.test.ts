import type { Map as MapLibre } from 'maplibre-gl'
import { createElement, useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AirArchivePanel, useAirArchive, type ArchiveNetwork } from './archive'
import { DIRECTORY, MANIFEST, parseDirectory } from './directory'
import { BC_STATIONS } from './layer'
import { showAirCard } from './StationCard'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

vi.mock('./StationCard', () => ({ showAirCard: vi.fn() }))

const row = {
  id: '123',
  network: 'PA',
  name: 'Archived sensor',
  province: 'British Columbia',
  latitude: 53.9,
  longitude: -122.7,
  dateObserved: '2025-10-17 21:00:00',
  pm25Recent: 0,
  source: 'monitors.csv',
}
const data = [
  row,
  { ...row, id: '124', name: 'Test sensor', province: 'Ontario', pm25Recent: null },
  { ...row, id: '125', name: 'Test network', network: 'SPARTAN', source: 'spartan.csv' },
]
const manifest = (all: number) => ({ generatedAt: '2025-10-18T01:44:05.257Z', totals: { all } })
const source = (url: string) => Promise.resolve(Response.json(url === MANIFEST ? manifest(data.length) : data))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('AQMap station archive', () => {
  it('rejects a mismatched or undated manifest and never fills missing or synthetic readings', () => {
    expect(() => parseDirectory({}, data)).toThrow(/manifest/)
    expect(() => parseDirectory(manifest(1), data)).toThrow(/manifest/)
    const records = [
      ...data,
      { ...row, id: 'sim', metadata: { simulated: 'true' } },
      { ...row, id: 'dup', network: 'BC ENV' },
      { ...row, id: 'missing-coordinate', latitude: null },
      { ...row, id: 'no-date', dateObserved: '2025-02-30 00:00:00' },
      { ...row, id: 'wrong-source', source: 'unknown' },
      { ...row, pm25Recent: 88 },
    ]
    const { sites } = parseDirectory(manifest(records.length), records)
    expect([...sites.keys()]).toEqual(['PA', 'SPARTAN'])
    const monitors = sites.get('PA')!
    expect(monitors).toHaveLength(4)
    expect(monitors.find((s) => s.id === '123')).toMatchObject({ sourceTime: row.dateObserved, pm25: 0 })
    expect(monitors.filter((s) => s.id !== '123').every((s) => s.pm25 === null)).toBe(true)
    expect(sites.get('SPARTAN')?.[0]).toMatchObject({ pm25: null, sourceTime: '' })
  })

  it('loads once on demand, filters sites, preserves BC priority and removes the layer when switched off', async () => {
    const fetcher = vi.fn(source)
    vi.stubGlobal('fetch', fetcher)
    const map = {
      style: {},
      getStyle: () => ({}),
      on: vi.fn(),
      off: vi.fn(),
      getLayer: () => true,
      getSource: () => undefined,
      addSource: vi.fn(),
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      removeSource: vi.fn(),
      queryRenderedFeatures: vi.fn(() => [{ properties: { id: '123' } }]),
      easeTo: vi.fn(),
      getZoom: () => 5,
    }
    function Probe() {
      const [network, onChange] = useState<ArchiveNetwork | null>(null)
      const archive = useAirArchive({ network, map: map as unknown as MapLibre })
      return createElement(AirArchivePanel, { archive, onChange })
    }
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(createElement(Probe))
    })
    const change = (index: number, value: string) =>
      tree.root.findAllByType('select')[index].props.onChange({ target: { value } })
    const content = () => JSON.stringify(tree.toJSON())
    expect(fetcher).not.toHaveBeenCalled()
    await act(async () => change(0, 'PA'))
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([MANIFEST, DIRECTORY])
    expect(content()).toContain('18 Oct 2025')
    const sites = () =>
      tree.root
        .findAllByType('select')[1]
        .findAllByType('option')
        .map((option) => option.children.join(''))
    expect(sites()).toEqual(['Choose a site · 2', 'Archived sensor · 123', 'Test sensor · 124'])
    expect(map.addSource.mock.calls[0][1].data.features).toHaveLength(2)
    expect(map.addLayer.mock.calls[0][1]).toEqual(BC_STATIONS)
    const click = map.on.mock.calls.find(([event]) => event === 'click')![1]
    const event = { point: { x: 14, y: 28 }, preventDefault: vi.fn() }
    act(() => click({ ...event, defaultPrevented: true }))
    expect(map.queryRenderedFeatures).not.toHaveBeenCalled()
    act(() => click(event))
    expect(showAirCard).toHaveBeenCalledOnce()
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(content()).toContain('Time zone unspecified')
    expect(content()).toContain('0 µg/m³')
    act(() => change(1, ''))
    act(() => tree.root.findByType('input').props.onChange({ target: { value: 'ontario' } }))
    expect(content()).not.toContain('Archived sensor')
    act(() => change(1, '124'))
    expect(content()).toContain('No archived PM2.5')
    expect(map.easeTo).toHaveBeenCalledOnce()
    act(() => change(0, 'SPARTAN'))
    act(() => change(1, '125'))
    expect(content()).toContain('Locations only')
    expect(content()).not.toContain('µg/m³')
    expect(fetcher).toHaveBeenCalledTimes(2)
    act(() => change(0, ''))
    expect(map.removeLayer).toHaveBeenCalledTimes(2)
    expect(tree.root.findAllByType('select')).toHaveLength(1)
    await act(async () => change(0, 'PA'))
    expect(map.addSource).toHaveBeenCalledTimes(3)
    expect(fetcher).toHaveBeenCalledTimes(2)
    act(() => tree.unmount())
  })

  it('shows no archived readings after a manifest error until an explicit retry succeeds', async () => {
    const fetcher = vi.fn(source).mockResolvedValueOnce(Response.json(manifest(8)))
    vi.stubGlobal('fetch', fetcher)
    function Probe() {
      const archive = useAirArchive({ network: 'PA', map: null })
      return createElement(AirArchivePanel, { archive, onChange: vi.fn() })
    }
    let tree!: ReactTestRenderer
    await act(async () => {
      tree = create(createElement(Probe))
    })
    expect(JSON.stringify(tree.toJSON())).toContain('Archive unavailable')
    expect(tree.root.findAllByType('select')).toHaveLength(1)
    expect(fetcher).toHaveBeenCalledTimes(2)
    await act(async () => tree.root.findByType('button').props.onClick())
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(tree.root.findAllByType('select')).toHaveLength(2)
    act(() => tree.unmount())
  })
})
