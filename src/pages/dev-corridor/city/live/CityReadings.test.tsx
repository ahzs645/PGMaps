import { RegistryContext } from '@effect/atom-react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { testRegistry } from '@/lib/state/testing'
import { cityReadingAtom } from '../state/liveReadings'
import { CityReadings } from './CityReadings'

function stubPage() {
  const timers = new Map<() => void, number>()
  const tab = Object.assign(new EventTarget(), { hidden: false })
  const network = { onLine: true }
  const page = Object.assign(new EventTarget(), {
    setInterval: (callback: () => void, period: number) => {
      timers.set(callback, period)
      return callback
    },
    clearInterval: (callback: () => void) => timers.delete(callback),
  })
  vi.stubGlobal('document', tab)
  vi.stubGlobal('navigator', network)
  vi.stubGlobal('window', page)
  return { tab, network, page, timers }
}

it('shows each source independently, retries a failed feed and defers checks while hidden or offline', async () => {
  const { tab, network, page, timers } = stubPage()
  let airAvailable = false
  const requests: string[] = []
  const registry = testRegistry({
    now: Date.parse('2026-12-29T18:30:00Z'),
    fetch: async (url) => {
      requests.push(url)
      if (url.includes('AQHIWebMap')) {
        if (!airAvailable) return new Response('', { status: 503 })
        return new Response(
          JSON.stringify([
            {
              CITY: 'Prince George',
              AQHI_AREA: 'Prince George',
              VALUE: '3',
              DATE_PST: '2026-12-29 01:00',
              LATITUDE: '53.914',
              LONGITUDE: '-122.745',
              URL: '',
            },
          ]),
        )
      }
      if (url.includes('open-meteo.com'))
        return new Response(
          JSON.stringify({
            current_units: { time: 'unixtime', temperature_2m: '°C' },
            current: { time: Date.parse('2026-12-29T18:15:00Z') / 1000, temperature_2m: -3 },
          }),
        )
      return new Response(JSON.stringify({ features: [] }))
    },
  })
  let screen!: ReactTestRenderer
  try {
    await act(async () => {
      screen = create(
        <RegistryContext.Provider value={registry}>
          <CityReadings />
        </RegistryContext.Provider>,
      )
    })
    const row = (id: string) => screen.root.findByProps({ 'data-city-feed': id })
    const warning = (id: string) => row(id).findByProps({ className: 'city-readings-warning' }).children.join('')
    expect(warning('weather')).toBe('Unavailable')
    await act(async () => row('weather').props.onClick())
    expect(requests.some((url) => url.includes('open-meteo.com'))).toBe(false)
    const estimate = screen.root.findAllByType('button').find((node) => node.children.includes('Get a model estimate'))
    expect(estimate!.props.disabled).toBe(false)
    await act(async () => estimate!.props.onClick())
    expect(requests.filter((url) => url.includes('open-meteo.com'))).toHaveLength(1)
    expect(JSON.stringify(screen.toJSON())).toContain('Model estimate')
    expect(row('fires').findByType('strong').children).toEqual(['0'])
    expect(warning('air')).toBe('Unavailable')
    expect([...timers.values()].sort((a, b) => a - b)).toEqual([60000, 900000, 900000, 900000, 900000, 3600000])
    requests.length = 0
    airAvailable = true
    await act(async () => screen.root.findByProps({ 'aria-label': 'Retry air quality' }).props.onClick())
    expect(requests).toHaveLength(1)
    expect(warning('air')).toBe('Stale')
    expect(row('air').findByType('strong').children).toEqual(['AQHI 3'])
    await act(async () => row('air').props.onClick())
    expect(row('air').props['aria-expanded']).toBe(true)
    expect(screen.root.findAllByType('a').some((node) => node.props.href.includes('AQHI-PRINCE_GEORGE'))).toBe(true)

    tab.hidden = true
    requests.length = 0
    for (const [check, delay] of timers) if (delay === 900000) check()
    expect(requests).toHaveLength(0)
    tab.hidden = false
    await act(async () => {
      tab.dispatchEvent(new Event('visibilitychange'))
    })
    expect(requests.filter((url) => url.includes('AQHIWebMap'))).toHaveLength(1)
    expect(requests.some((url) => url.includes('Permit_Applications'))).toBe(false)
    requests.length = 0
    network.onLine = false
    await act(async () => {
      page.dispatchEvent(new Event('offline'))
    })
    expect(warning('air')).toBe('Offline')
    for (const [check, delay] of timers) if (delay > 60_000) check()
    expect(requests).toHaveLength(0)
    network.onLine = true
    await act(async () => {
      page.dispatchEvent(new Event('online'))
    })
    expect(requests.filter((url) => url.includes('Permit_Applications'))).toHaveLength(1)
  } finally {
    if (screen) await act(async () => screen.unmount())
    registry.dispose()
    vi.unstubAllGlobals()
  }
  expect(timers.size).toBe(0)
})

it('rolls permits on the local day, dates prior observations and catches a suspended tab up once', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-01T06:59:15Z'))
  const { tab, timers } = stubPage()
  let failed = false
  const calls: string[] = []
  const registry = testRegistry({
    fetch: async (url) => {
      calls.push(url)
      if (failed) return new Response('', { status: 503 })
      if (url.includes('AQHIWebMap'))
        return Response.json([
          {
            AQHI_AREA: 'Prince George',
            URL: '',
            VALUE: '3',
            LATITUDE: '53.9',
            LONGITUDE: '-122.74',
            DATE_PST: '2026-12-31 22:00',
          },
        ])
      if (url.includes('Permit_Applications'))
        return Response.json({
          features: ['Oct 3 2026', 'Dec 31 2026'].map((day, id) => ({
            attributes: { ESRI_OID: id, FolderNumber: 'F' + id, DateIssued: day + ' 12:00AM', Value: null },
          })),
        })
      return Response.json({ features: [] })
    },
  })
  let screen!: ReactTestRenderer
  try {
    await act(async () => {
      screen = create(
        <RegistryContext.Provider value={registry}>
          <CityReadings />
        </RegistryContext.Provider>,
      )
    })
    const row = (id: string) => screen.root.findByProps({ 'data-city-feed': id })
    const brief = (id: string) => row(id).findByProps({ className: 'city-readings-brief' }).children.join('')
    const tick = () => {
      for (const [check, delay] of timers) if (delay === 60_000) check()
    }
    expect(row('permits').findByType('strong').children).toEqual(['2'])
    expect(brief('air')).toContain('23:00')
    expect(brief('air')).not.toContain('2026')
    calls.length = 0
    vi.setSystemTime(new Date('2027-01-01T07:00:15Z'))
    await act(async () => tick())
    expect(calls).toHaveLength(1)
    expect(new URL(calls[0]).searchParams.get('where')).toMatch(/2026.*OR.*2027/)
    expect(row('permits').findByType('strong').children).toEqual(['1'])
    expect(brief('permits')).toContain('2026')
    expect(brief('air')).toMatch(/2026.*23:00/)

    calls.length = 0
    failed = true
    tab.hidden = true
    vi.setSystemTime(new Date('2027-01-03T07:01:15Z'))
    await act(async () => tick())
    expect(calls).toHaveLength(0)
    tab.hidden = false
    await act(async () => {
      tab.dispatchEvent(new Event('visibilitychange'))
    })
    const permitCalls = () => calls.filter((url) => url.includes('Permit_Applications')).length
    expect(permitCalls()).toBe(1)
    expect(row('permits').findByProps({ className: 'city-readings-warning' }).children).toEqual(['Last check failed'])
    await act(async () => row('permits').props.onClick())
    expect(
      screen.root.findAllByType('span').some((n) => n.children.includes('The permit window ends before today.')),
    ).toBe(true)
    vi.setSystemTime(new Date('2027-01-03T07:02:15Z'))
    await act(async () => tick())
    expect(permitCalls()).toBe(1)
  } finally {
    if (screen) await act(async () => screen.unmount())
    registry.dispose()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('separates the earthquake origin, USGS response time, last successful check and refresh schedule', async () => {
  stubPage()
  // Selected public fields from USGS event us7000peye in the 30-day PG query ending 21 February 2025.
  const event = {
    id: 'us7000peye',
    properties: {
      mag: 4.7,
      time: 1740066065484,
      updated: 1746567557040,
      place: '68 km NE of Grande Cache, Canada',
      url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000peye',
    },
  }
  let response: 'success' | 'failed' | 'empty' = 'success'
  const registry = testRegistry({
    now: Date.parse('2025-02-21T18:30:00Z'),
    fetch: async (url) => {
      if (!url.includes('earthquake.usgs.gov')) return new Response('', { status: 503 })
      if (response === 'failed') return new Response('', { status: 503 })
      return new Response(
        JSON.stringify({
          metadata: { status: 200, generated: Date.parse('2025-02-21T18:28:00Z') },
          features: response === 'success' ? [event] : [],
        }),
        { headers: { 'Last-Modified': 'Fri, 21 Feb 2025 18:27:00 GMT' } },
      )
    },
  })
  let screen!: ReactTestRenderer
  try {
    await act(async () => {
      screen = create(
        <RegistryContext.Provider value={registry}>
          <CityReadings />
        </RegistryContext.Provider>,
      )
    })
    const row = () => screen.root.findByProps({ 'data-city-feed': 'quakes' })
    const detail = () => screen.root.findByProps({ id: row().props['aria-controls'] })
    const words = () =>
      detail()
        .findAllByType('span')
        .map((node) => node.children.join(''))
        .join(' ')
    await act(async () => row().props.onClick())
    expect(row().findByProps({ className: 'city-readings-brief' }).children.join('')).toContain('Max M4.7')
    expect(words()).toContain(event.properties.place)
    expect(detail().findByType('time').props.dateTime).toBe('2025-02-20T15:41:05.484Z')
    expect(detail().findByType('time').children.join('')).toContain('07:41')
    expect(detail().findByProps({ href: event.properties.url }).props.rel).toBe('noreferrer')
    expect(words()).toMatch(/USGS response generated .*10:28/)
    expect(words()).not.toContain('10:27')
    expect(words()).toMatch(/Last successful check .*10:30/)
    expect(words()).toContain('every 15 minutes')
    expect(screen.root.findAllByType('span').some((node) => node.children.includes('hourly'))).toBe(true)

    response = 'failed'
    await act(async () => registry.refresh(cityReadingAtom('quakes')))
    expect(words()).toContain('Showing an earlier result.')
    expect(words()).toContain(event.properties.place)
    response = 'empty'
    await act(async () => registry.refresh(cityReadingAtom('quakes')))
    expect(row().findByType('strong').children).toEqual(['0'])
    expect(words()).not.toContain(event.properties.place)
    expect(detail().findAllByType('time')).toHaveLength(0)
    expect(detail().findAllByProps({ href: event.properties.url })).toHaveLength(0)
  } finally {
    if (screen) await act(async () => screen.unmount())
    registry.dispose()
    vi.unstubAllGlobals()
  }
})
