import { afterEach, describe, expect, it, vi } from 'vitest'
import { lookupHistory } from './bcHistory'

const signal = new AbortController().signal
const feature = (properties: Record<string, unknown>) => ({ properties, geometry: null })
const fire = feature({
  FIRE_LABEL: '2023-G12186',
  FIRE_YEAR: 2023,
  CREATION_METHOD: 'Non-corrected airborne GPS',
  OBJECTID: 3523993,
})
const cut = feature({
  VCCB_SYSID: 538632,
  DATA_SOURCE: 'RESULTS',
  HARVEST_START_YEAR_CALENDAR: 2021,
  HARVEST_MID_YEAR_CALENDAR: 2022,
  OBJECTID: 234131046,
})

afterEach(() => vi.unstubAllGlobals())

describe('DataBC point history', () => {
  it('keeps both events at a verified overlap and asks only for attributes at the selected BC Albers point', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ features: [fire] }))
      .mockResolvedValueOnce(Response.json({ features: [cut] }))
    vi.stubGlobal('fetch', fetch)
    const history = await lookupHistory(-122.305596, 53.642905, signal)
    expect(history.fire.events).toEqual([
      { id: '2023-G12186', year: 2023, basis: 'Fire perimeter', source: 'Non-corrected airborne GPS' },
    ])
    expect(history.harvest.events).toEqual([{ id: '538632', year: 2022, basis: 'Harvest midpoint', source: 'RESULTS' }])
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const [url] of fetch.mock.calls) {
      const params = new URL(url).searchParams
      expect(params.get('CQL_FILTER')).toBe('INTERSECTS(SHAPE,POINT(1243575.94 966115.75))')
      expect(params.get('propertyName')).not.toContain('SHAPE')
      expect(params.get('count')).toBe('50')
    }
  })

  it('preserves unknown dates, marks the start-year fallback and reports truncation', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ features: [] }))
        .mockResolvedValueOnce(
          Response.json({
            features: [
              feature({ OBJECTID: 42, HARVEST_START_YEAR_CALENDAR: 0 }),
              feature({ OBJECTID: 43, HARVEST_START_YEAR_CALENDAR: 2003 }),
              cut,
            ],
            numberMatched: 5,
          }),
        ),
    )
    const { fire, harvest } = await lookupHistory(-122.2, 53.5, signal)
    expect(fire).toEqual({ events: [], error: null, truncated: false })
    expect(harvest.truncated).toBe(true)
    expect(harvest.events.map(({ year, basis }) => [year, basis])).toEqual([
      [2022, 'Harvest midpoint'],
      [2003, 'Harvest start'],
      [null, 'Cutblock'],
    ])
  })

  it.each([
    new Response(null, { status: 503 }),
    Response.json({ error: 'unavailable' }),
    Response.json({ features: [{}] }),
  ])('does not treat errors as no history or drop the other service', async (bad) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(bad)
        .mockResolvedValueOnce(Response.json({ features: [cut] })),
    )
    const { fire, harvest } = await lookupHistory(-122.2, 53.5, signal)
    expect(fire.error).toBeTruthy()
    expect(harvest.events[0].year).toBe(2022)
  })

  it('skips out-of-region points and rejects cancelled requests', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const { harvest } = await lookupHistory(12, 49, signal)
    expect(harvest.error).toMatch(/British Columbia/)
    await expect(lookupHistory(-122, 53, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).not.toHaveBeenCalled()
  })
})
