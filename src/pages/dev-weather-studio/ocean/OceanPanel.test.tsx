import type { Map } from 'maplibre-gl'
import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_OCEAN, OceanPanel } from './index'

let view: ReturnType<typeof create>
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

it('removes an earlier chart if the requested NOAA series cannot be read', async () => {
  const series = {
    title: { text: 'Niño 3.4 (5°N-5°S, 120°W-170°W)' },
    subtitle: { text: 'Sea Surface Temperature Anomalies' },
    scaleX: { labels: ['Oct 2026', 'Nov 2026'] },
    series: [{ values: [3.25, 3.2] }],
  }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(`var chartConfigninoSstTs = ${JSON.stringify(series)};`))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  const props = { map: null, selection: {}, onChange: vi.fn(), onSelectionChange: vi.fn() }
  await act(async () => {
    view = create(<OceanPanel {...props} value={DEFAULT_OCEAN} />)
  })
  expect(view.root.findByType('input').props['aria-valuetext']).toBe('Nov 2026 · +3.20 °C')
  await act(async () => {
    view.update(<OceanPanel {...props} value={{ ...DEFAULT_OCEAN, region: '4' }} />)
  })
  expect(fetcher.mock.calls[1][0]).toContain('region=Nino_4')
  expect(view.root.findAllByType('input')).toHaveLength(0)
  expect(view.root.findAllByType('button').some((button) => button.children.includes('Retry'))).toBe(true)
})

it('frames Niño 4 across the Pacific and keeps unrelated imagery when adding SST', () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  )
  const fitBounds = vi.fn()
  const onChange = vi.fn()
  const onSelectionChange = vi.fn()
  act(() => {
    view = create(
      <OceanPanel
        map={{ fitBounds } as unknown as Map}
        value={{ ...DEFAULT_OCEAN, region: '4' }}
        onChange={onChange}
        selection={{ radar: 0.7 }}
        onSelectionChange={onSelectionChange}
      />,
    )
  })
  const click = (text: string) =>
    act(() => {
      const button = view.root
        .findAllByType('button')
        .find(
          (node) =>
            node.children.some((child) => typeof child === 'string' && child.trim() === text) ||
            node.findAllByType('span').some((child) => child.children.includes(text)),
        )
      button!.props.onClick()
    })
  click('Show on map')
  expect(fitBounds).toHaveBeenCalledWith([-200, -5, -150, 5], expect.any(Object))
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enabled: true, region: '4' }))
  click('SST map')
  expect(onSelectionChange).toHaveBeenCalledWith({ radar: 0.7, sst: expect.any(Number) })
  click('RONI')
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ index: 'roni', region: '3.4' }))
})

it('shows the NASA scale for the visible daily map independently of the monthly chart', () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => {})),
  )
  const props = { map: null, value: DEFAULT_OCEAN, onChange: vi.fn(), onSelectionChange: vi.fn() }
  act(() => {
    view = create(<OceanPanel {...props} selection={{ 'sst-anomaly': 0.9, sst: 0 }} />)
  })
  expect(view.root.findByType('img').props.src).toContain('GHRSST_Sea_Surface_Temperature_Anomalies_H.png')
  act(() => {
    view.update(<OceanPanel {...props} selection={{ sst: 0.8 }} />)
  })
  expect(view.root.findByType('img').props.src).toContain('GHRSST_Sea_Surface_Temperature_H.png')
  act(() => {
    view.update(<OceanPanel {...props} selection={{ radar: 0.5 }} />)
  })
  expect(view.root.findAllByType('img')).toHaveLength(0)
})

it('expands the NOAA chart without losing recent readings or fetching a second series', async () => {
  const labels = Array.from({ length: 120 }, (_, i) =>
    new Date(Date.UTC(2016, i, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
  )
  const series = {
    title: { text: 'Niño 3.4 (5°N-5°S, 120°W-170°W)' },
    subtitle: { text: 'Sea Surface Temperature Anomalies' },
    scaleX: { labels },
    series: [{ values: labels.map((_, i) => i / 100) }],
  }
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(`var chartConfigninoSstTs = ${JSON.stringify(series)};`))
  vi.stubGlobal('fetch', fetcher)
  await act(async () => {
    view = create(
      <OceanPanel map={null} value={DEFAULT_OCEAN} selection={{}} onChange={vi.fn()} onSelectionChange={vi.fn()} />,
    )
  })
  const slider = () => view.root.findByType('input').props
  expect(slider().max).toBe(23)
  for (const years of [5, 10, 2]) {
    act(() =>
      view.root
        .findAllByType('button')
        .find((node) => node.children.includes(years + ' yr'))!
        .props.onClick(),
    )
    expect(slider().max).toBe(years * 12 - 1)
    expect(slider()['aria-valuetext']).toBe('Dec 2025 · +1.19 °C')
  }
  expect(fetcher).toHaveBeenCalledTimes(1)
})
