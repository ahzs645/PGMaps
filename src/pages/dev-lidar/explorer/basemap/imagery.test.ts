import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WaybackRelease } from '@/lib/wayback'
import { closestImagery, detailZoom, findImagery } from './imagery'

const release = (date: string): WaybackRelease => ({
  id: date.replace(/-/g, ''),
  date,
  tiles: 'https://wayback.maptiles.arcgis.com/tile/' + date + '/{z}/{y}/{x}',
  metadataUrl: 'https://metadata.maptiles.arcgis.com/' + date + '/MapServer',
})
const photo = (date: string | null, source = 'Ortho') => ({
  date,
  resolutionM: 0.1,
  accuracyM: null,
  provider: 'City',
  source,
})
const day = '2024-07-13'
const signal = new AbortController().signal

describe('choice of release', () => {
  it('goes by the photo’s date, not by the release that holds it', () => {
    const options = [
      { release: release('2026-12-17'), capture: photo('2026-05-05') },
      { release: release('2024-10-10'), capture: photo('2023-05-15') },
      { release: release('2024-06-27'), capture: photo('2016-08-20') },
      { release: release('2022-02-24'), capture: photo('2020-05-27') },
    ]
    expect(closestImagery(options, day)?.release.date).toBe('2024-10-10')
    expect(closestImagery(options, '2026-04-01')?.release.date).toBe('2026-12-17')
  })

  it('takes the release nearest the survey for one photo in several, or without any photo dates', () => {
    const dates = ['2026-01-29', '2024-03-28', '2023-04-05'].map(release)
    const same = dates.map((r) => ({ release: r, capture: photo('2016-08-20') }))
    expect(closestImagery(same, day)?.release.date).toBe('2024-03-28')
    const unknown = dates.map((r, i) => ({ release: r, capture: i ? null : photo(null) }))
    expect(closestImagery(unknown, day)?.release.date).toBe('2024-03-28')
    expect(closestImagery([], day)).toBeNull()
  })
})

afterEach(() => vi.unstubAllGlobals())

/** Answers like Esri's catalogue, tile map and photo records. */
function esri(photos: Record<string, { date: number; source?: string } | 'hangs'>, close = {} as typeof photos) {
  const catalogue = Object.fromEntries(
    Object.keys(photos).map((date) => [
      date.replace(/-/g, ''),
      {
        itemTitle: `World Imagery (Wayback ${date})`,
        itemURL: `https://wayback.maptiles.arcgis.com/tile/${date}/{level}/{row}/{col}`,
        metadataLayerUrl: `https://metadata.maptiles.arcgis.com/${date}/MapServer`,
      },
    ]),
  )
  const fetcher = vi.fn(async (input: string, _init?: RequestInit) => {
    let body: unknown = catalogue
    if (input.includes('/tilemap/')) body = { data: [1] }
    const record = /arcgis\.com\/([\d-]+)\/MapServer\/(\d+)\/query/.exec(input)
    if (record) {
      const answer = (Number(record[2]) < 5 && close[record[1]]) || photos[record[1]]
      if (answer === 'hangs') throw Error('Timed out')
      body = { features: [{ attributes: { SRC_DATE: answer.date, SRC_DESC: answer.source ?? 'Ortho' } }] }
    }
    return { ok: true, json: async () => body }
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

it('reads each release that changed the spot once, without cookies or the page address', async () => {
  const fetcher = esri({ '2024-10-10': { date: 20230515 }, '2024-03-28': { date: 20230427 } })
  const found = await findImagery([-122.75, 53.93], day, signal)
  expect([found.release.date, found.capture?.date, found.undated]).toEqual(['2024-10-10', '2023-05-15', 0])
  expect(fetcher).toHaveBeenCalledTimes(5)
  for (const [, init] of fetcher.mock.calls)
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' })
})

it('asks again for a photo date that did not come, and says when it is still missing', async () => {
  const fetcher = esri({ '2024-10-10': 'hangs', '2024-03-28': { date: 20230427 } })
  const found = await findImagery([-122.75, 53.93], day, signal)
  expect([found.release.date, found.undated]).toEqual(['2024-03-28', 1])
  expect(fetcher.mock.calls.filter(([url]) => url.includes('2024-10-10/MapServer'))).toHaveLength(2)
})

it('asks a second time after three seconds rather than waiting for a request that hangs', async () => {
  const fetcher = esri({ '2024-10-10': { date: 20230515 }, '2024-03-28': { date: 20230427 } })
  const answer = fetcher.getMockImplementation()!
  let hung = false
  fetcher.mockImplementation((url, init) => {
    if (hung || !url.includes('2024-10-10/MapServer')) return answer(url, init)
    hung = true
    return new Promise(() => {})
  })
  vi.useFakeTimers()
  try {
    const found = findImagery([-122.75, 53.93], day, signal)
    await vi.advanceTimersByTimeAsync(3_100)
    expect(await found).toMatchObject({ release: { date: '2024-10-10' }, undated: 0 })
  } finally {
    vi.useRealTimers()
  }
})

it('does not wait for a release too old to hold a closer photo', async () => {
  const fetcher = esri({
    '2024-10-10': { date: 20230515 },
    '2024-03-28': { date: 20230427 },
    '2019-12-12': { date: 20190601 },
  })
  const answer = fetcher.getMockImplementation()!
  fetcher.mockImplementation((url, init) =>
    url.includes('2019-12-12/MapServer') ? new Promise(() => {}) : answer(url, init),
  )
  const found = await findImagery([-122.75, 53.93], day, signal)
  expect([found.release.date, found.undated]).toEqual(['2024-10-10', 0])
})

it('sharpens the middle only with the same photo', async () => {
  const photos = { '2024-03-28': { date: 20230427, source: 'GE01' } }
  const wide = { release: release('2024-03-28'), capture: photo('2023-04-27', 'GE01') }
  esri(photos)
  expect(await detailZoom(wide, [-122.75, 53.93], signal)).toBe(20)
  esri(photos, { '2024-03-28': { date: 20200527, source: 'City ortho' } })
  expect(await detailZoom(wide, [-122.75, 53.93], signal)).toBeNull()
  expect(await detailZoom({ ...wide, capture: null }, [-122.75, 53.93], signal)).toBeNull()
})
