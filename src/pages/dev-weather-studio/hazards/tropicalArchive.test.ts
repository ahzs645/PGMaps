import { afterEach, expect, it, vi } from 'vitest'
import { highSeasAxes } from './highSeas'
import { currentBulletin } from './nhcText'
import { miltonAxes, TROPICAL_REPLAY_TIMES } from './milton'
import { HOUR } from './records'
import { selectHazards } from './selection'
import { tropicalAnalysis, tropicalBulletin } from './tropicalArchive'
import { discussionAxes, tropicalAxes } from './tropicalAxes'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('uses only previously released discussions from both basins at every Milton time', () => {
  const ids = new Set<string>()
  TROPICAL_REPLAY_TIMES.forEach((time, i) => {
    const stamps: number[] = []
    for (const basin of ['AT', 'EP'] as const) {
      const discussion = tropicalBulletin(time, basin)!
      expect(discussion.issued).toBeLessThanOrEqual(time)
      expect(discussion.issued).toBeGreaterThan(time - 6 * HOUR)
      expect(discussion.analysis).toBeLessThanOrEqual(discussion.issued)
      stamps.push(discussion.issued)
      ids.add(discussion.product)
      const records = tropicalAnalysis(time, basin)
      expect(records.length).toBeGreaterThan(0)
      for (const record of records) {
        expect(record.url).toBe(discussion.url)
        expect(record.from).toBe(discussion.analysis)
        expect(record.geometry.type).toBe('LineString')
      }
    }
    const feed = miltonAxes(time)
    expect(feed.asOf).toBe(Math.max(...stamps))
    expect(feed.records.some((r) => r.motionEstimate)).toBe(false)
    expect(miltonAxes(time, true).records.some((r) => r.motionEstimate)).toBe(i !== 7)
  })
  expect(ids.size).toBe(18)
  expect(tropicalBulletin(Date.UTC(2024, 9, 8, 12), 'AT')).toBeUndefined()
  expect(tropicalBulletin(Date.UTC(2024, 9, 14), 'EP')).toBeUndefined()
})

it('preserves gaps, omits incomplete endpoints and splits a trough-to-ITCZ transition', () => {
  const atlantic = tropicalAnalysis(TROPICAL_REPLAY_TIMES[2], 'AT')
  expect(atlantic.map((r) => r.geometry.coordinates)).toEqual([
    [
      [-21, 7],
      [-32, 7],
    ],
    [
      [-36, 5],
      [-48, 9],
    ],
  ])
  expect(tropicalAnalysis(TROPICAL_REPLAY_TIMES[6], 'AT').map((r) => r.title)).toEqual(['ITCZ', 'ITCZ'])
  const [trough, itcz] = tropicalAnalysis(TROPICAL_REPLAY_TIMES[4], 'EP')
  expect(trough.title).toBe('Monsoon trough')
  expect(trough.geometry.coordinates[trough.geometry.coordinates.length - 1]).toEqual([-121, 10])
  expect(itcz.title).toBe('ITCZ')
  expect(itcz.geometry.coordinates).toEqual([
    [-121, 10],
    [-125, 9],
    [-140, 10],
  ])
})

const issued = Date.UTC(2026, 11, 29, 16, 30)
const highSeas = `FZPN03 KNHC 291550
HSFEP2
HIGH SEAS FORECAST
NWS NATIONAL HURRICANE CENTER MIAMI FL
1630 UTC TUE DEC 29 2026
.24 HOUR FORECAST WITHIN 12N97W TO 14N98W TO 16N96W
.48 HOUR FORECAST WITHIN 14N96W TO 16N96W TO 16N94W
CONVECTION VALID AT 1500 UTC TUE DEC 29...
.INTERTROPICAL CONVERGENCE ZONE/MONSOON TROUGH...
MONSOON TROUGH FROM 07N78W TO 01N92W. ITCZ FROM 01N92W TO
02N125W. SCATTERED MODERATE S OF 03N E OF 81W AND S OF 07N
BETWEEN 100W AND 125W.
$$`

it('reads dated Pacific high seas analyses without mixing forecast areas or disconnected segments', () => {
  const records = highSeasAxes(highSeas, issued, 'source')
  expect(records.map((r) => r.geometry.coordinates)).toEqual([
    [
      [-78, 7],
      [-92, 1],
    ],
    [
      [-92, 1],
      [-125, 2],
    ],
  ])
  expect(records[0].rows).toContainEqual(['Convection section', '2026-12-29 15:00 UTC'])
  const split = highSeas.replace(
    '02N125W.',
    '02N100W. IT RESUMES FROM 05N111W TO 05N126W...THEN FROM 05N132W TO 01N140W.',
  )
  expect(
    highSeasAxes(split, issued, 'source')
      .slice(2)
      .map((r) => r.geometry.coordinates),
  ).toEqual([
    [
      [-111, 5],
      [-126, 5],
    ],
    [
      [-132, 5],
      [-140, 1],
    ],
  ])
  expect(highSeasAxes(highSeas.replace('CONVECTION VALID', 'FORECAST VALID'), issued, 'source')).toEqual([])
  expect(highSeasAxes(highSeas.replace('1500 UTC', '1700 UTC'), issued, 'source')).toEqual([])
  expect(highSeasAxes(highSeas, issued + 6 * HOUR, 'source')).toEqual([])
})

it('keeps the previous nominal HSFEP2 while the next slot is in the future, then expires the analysis', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(issued + 5 * HOUR)
  const future = highSeas.replace('291550', '292041').replace('1630 UTC', '2230 UTC').replace('1500 UTC', '2030 UTC')
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(future + '\n' + String.fromCharCode(3, 1) + '\n' + highSeas))
  vi.stubGlobal('fetch', fetch)
  const result = await tropicalAxes(new AbortController().signal)
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    'https://api.weather.gov/products/types/HSF/locations/EP2',
    'https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py?pil=HSFEP2&fmt=text&limit=2',
  ])
  expect(result.records[0].url).toContain('202612291630-KNHC-FZPN03-HSFEP2')
  expect(result.source).toContain('HSFEP2')
  expect(result.asOf).toBe(issued)
  expect(result.partial).toBe(true)
  expect(result.records).toHaveLength(2)
  expect(selectHazards('tropical-axes', result, { time: issued + 6 * HOUR }, issued).records).toEqual([])
})

it('checks the WMO transmission date and nominal date across midnight, rejecting future or stale products', () => {
  const nominal = Date.UTC(2026, 11, 1, 0, 15)
  const raw = 'AXNT20 KNHC 302305\nTWDAT\nTropical Weather Discussion\n0015 UTC Tue Dec 01 2026'
  expect(currentBulletin(raw, 'TWDAT', nominal)?.issued).toBe(nominal)
  expect(currentBulletin(raw, 'TWDEP', nominal)).toBeUndefined()
  expect(currentBulletin(raw, 'TWDAT', nominal - 1)).toBeUndefined()
  expect(currentBulletin(raw, 'TWDAT', nominal + 8 * HOUR)).toBeUndefined()
  expect(currentBulletin(raw.replace('302305', '010017'), 'TWDAT', nominal)).toBeUndefined()
})

it('retains the Atlantic basin and source suffix on a corrected discussion', () => {
  const raw = `AXNT20 KNHC 291641 CCA
TWDAT
Tropical Weather Discussion
1630 UTC Tue Dec 29 2026
...MONSOON TROUGH/ITCZ...
The ITCZ extends from 07N21W to 07N32W.`
  const report = currentBulletin(raw, 'TWDAT', issued + HOUR)!
  const [record] = discussionAxes(report.body, report.id, report.issued)
  expect(record.subtitle).toBe('Atlantic · NHC analysis')
  expect(record.url).toContain('TWDAT-CCA')
})

it('skips paused discussions, uses the official NWS product and rejects untrusted detail links', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(issued + HOUR)
  const id = 'e599a040-a736-4646-aaa2-140e312b47e2'
  const meta = { id, issuanceTime: '2026-12-29T15:50:00Z', wmoCollectiveId: 'FZPN03', issuingOffice: 'KNHC' }
  const fetch = vi.fn().mockImplementation(async (url: string) => {
    if (url.includes('/cgi-bin/')) return new Response(null, { status: 503 })
    if (url.endsWith('/types/HSF/locations/EP2'))
      return Response.json({ '@graph': [{ ...meta, id: 'https://untrusted.example/' }, meta] })
    if (url.endsWith(id)) return Response.json({ id, productText: highSeas })
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetch)
  const result = await tropicalAxes(new AbortController().signal)
  expect(result.source).toBe('NHC HSFEP2 via NWS')
  expect(result.records).toHaveLength(2)
  expect(result.records[0].url).toBe('https://api.weather.gov/products/' + id)
  expect(fetch).toHaveBeenCalledTimes(2)
})
