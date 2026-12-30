import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useSatelliteGrid, useSatelliteTimes } from './satellite'
import type { SatelliteRequest } from './satelliteGrid'

const now = Date.UTC(2026, 11, 29, 19, 45)
const key = 'ABI-L2-ACHAF/2026/363/19/OR_ABI-L2-ACHAF-M6_G19_s20263631920211_e20263631929519_c20263631932202.nc'
const listing = '<Key>' + key + '</Key><Key>' + key.replace('s20263631920', 's20263631910') + '</Key>'

let view: ReturnType<typeof create>
afterEach(() => {
  act(() => view?.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
function read() {
  return JSON.parse(view.root.findByType('output').children[0] as string)
}

it('uses actual NOAA keys when the IR service is offline, shares listings and ignores late worker replies', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes('list-type')) return new Response(url.includes('/363/19/') ? listing : '<ListBucketResult/>')
    return new Response(new Uint8Array([0]))
  })
  vi.stubGlobal('fetch', fetcher)
  const requests: SatelliteRequest[] = []
  const terminate = vi.fn()
  let reply!: (data: unknown) => void
  vi.stubGlobal(
    'Worker',
    class {
      onmessage!: (event: { data: unknown }) => void
      constructor() {
        reply = (data) => this.onmessage({ data })
      }
      postMessage(req: SatelliteRequest) {
        requests.push(req)
      }
      terminate = terminate
    },
  )
  function Harness({ index, refresh = 0 }: { index: number; refresh?: number }) {
    const { times } = useSatelliteTimes('goes-east', refresh)
    const status = useSatelliteGrid({
      source: 'goes-east',
      time: times[index] ?? null,
      bounds: [-95, 30, -80, 40],
      refreshKey: refresh,
    })
    return <output>{JSON.stringify({ times, ...status })}</output>
  }
  await act(async () => {
    view = create(<Harness index={0} />)
  })
  expect(read().times).toEqual([now - 35 * 60_000, now - 25 * 60_000])
  expect(requests).toHaveLength(1)
  expect(requests[0].time).toBe(now - 35 * 60_000)
  await act(async () => view.update(<Harness index={1} />))
  expect(requests).toHaveLength(2)
  expect(fetcher).toHaveBeenCalledTimes(6) // four hourly catalogues and two objects
  act(() => reply({ id: requests[0].id, error: 'stale worker response' }))
  expect(read()).toMatchObject({ loading: true, grid: null, error: null })
  act(() => reply({ id: requests[1].id, error: 'unusable cloud scan' }))
  expect(read()).toMatchObject({ loading: false, grid: null, error: 'unusable cloud scan' })
  await act(async () => view.update(<Harness index={1} refresh={1} />))
  expect(requests).toHaveLength(3)
  expect(requests[2].sourceUrl).toBe('https://noaa-goes19.s3.amazonaws.com/' + key)
  expect(fetcher).toHaveBeenCalledTimes(11)
  expect(terminate).toHaveBeenCalled()
})

it('returns an honest empty timeline when all four NOAA listing requests fail', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 503 })),
  )
  function Harness() {
    const status = useSatelliteTimes('goes', 1)
    return <output>{JSON.stringify(status)}</output>
  }
  await act(async () => {
    view = create(<Harness />)
  })
  expect(read()).toMatchObject({ loading: false, times: [], error: expect.stringContaining('NOAA') })
})

it('hides the previous NOAA timeline immediately when returning to the same satellite hours later', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const yesterday = now - 86_400_000
  vi.setSystemTime(yesterday)
  let resume!: () => void
  const waiting = new Promise<void>((resolve) => {
    resume = resolve
  })
  vi.stubGlobal('fetch', async (url: string) => {
    if (Date.now() !== yesterday) await waiting
    return new Response(url.includes('/362/19/') ? listing.replace(/363/g, '362') : '<ListBucketResult/>')
  })
  function Harness({ active }: { active: boolean }) {
    const status = useSatelliteTimes(active ? 'goes-east' : null)
    return <output>{JSON.stringify(status)}</output>
  }
  await act(async () => {
    view = create(<Harness active />)
  })
  expect(read().times).toEqual([yesterday - 35 * 60_000, yesterday - 25 * 60_000])
  await act(async () => view.update(<Harness active={false} />))
  vi.setSystemTime(yesterday + 6 * 3_600_000)
  await act(async () => view.update(<Harness active />))
  expect(read()).toMatchObject({ times: [], loading: true, error: null })
  await act(async () => resume())
  expect(read()).toMatchObject({ times: [], loading: false, error: expect.stringContaining('NOAA') })
})

it('rechecks a missing height product when the IR time was published before NOAA completed its listing', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response('<ListBucketResult/>'))
    .mockResolvedValueOnce(new Response(listing.replace(/G19/g, 'G18')))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  function Harness({ refreshKey }: { refreshKey: number }) {
    const status = useSatelliteGrid({
      source: 'goes',
      time: now - 25 * 60_000,
      bounds: [-128, 44, -118, 51],
      refreshKey,
    })
    return <output>{JSON.stringify(status)}</output>
  }
  await act(async () => {
    view = create(<Harness refreshKey={0} />)
  })
  expect(read().error).toContain('at this infrared time')
  await act(async () => view.update(<Harness refreshKey={1} />))
  expect(fetcher.mock.calls[2][0]).toBe('https://noaa-goes18.s3.amazonaws.com/' + key.replace('G19', 'G18'))
  expect(read().error).toContain('scan unavailable')
})
