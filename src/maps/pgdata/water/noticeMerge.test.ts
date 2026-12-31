import { describe, expect, it } from 'vitest'
import { interiorHealthNotices, mergeInteriorHealthNotices, waterTodayNameText } from './noticeMerge'
import { noticeKindOf } from './noticeKinds'
import type { WaterNoticeRow } from './types'

function advisory(overrides: Record<string, unknown> = {}) {
  return {
    site_id: 'SITE-1',
    advisory_id: '10',
    name: 'Pine Hollow Resort Water System',
    notice_type: 'Boil Water Notice',
    reason: 'Unacceptable water quality results (microbiological)',
    start_date_iso: '2025-06-10',
    community: 'Pine Hollow',
    population: 40,
    latitude: 50,
    longitude: -120,
    ...overrides,
  }
}

function ihFile(...advisories: Record<string, unknown>[]) {
  return { source: 'Interior Health', scraped_at: '2026-12-04T21:00:00+00:00', advisories }
}

function waterToday(
  id: string,
  name: string,
  details: string,
  options: { type?: string; date?: string; lat?: number; lon?: number } = {},
): WaterNoticeRow {
  const type = options.type ?? 'Boil Water'
  const date = options.date ?? '2025-06-10'
  return {
    id,
    facilityId: '',
    facilityName: name,
    type,
    kind: noticeKindOf(type),
    status: 'Active',
    date: new Date(`${date}T00:00:00`),
    latitude: options.lat ?? 50.01,
    longitude: options.lon ?? -120,
    locationSummary: '',
    primarySource: 'WaterToday',
    mergeBucket: 'watertoday_only',
    sourceCount: 1,
    source: {
      id,
      primary_source: 'WaterToday',
      sources: [{ source: 'WaterToday', name, notice_type: type, details, details_url: `https://example.test/${id}` }],
    },
  }
}

describe('interiorHealthNotices', () => {
  it('reads each advisory as an active notice of its kind', () => {
    const [row] = interiorHealthNotices(ihFile(advisory()))
    expect(row.id).toBe('interior-health:SITE-1')
    expect(row.kind).toBe('boilWater')
    expect(row.primarySource).toBe('Interior Health')
    expect(row.date?.getFullYear()).toBe(2025)
    expect(row.locationSummary).toBe('Pine Hollow')
    expect(row.source.details).toBe('Unacceptable water quality results (microbiological)')
  })

  it('leaves out an advisory without a place or an id, and a file of another shape', () => {
    expect(interiorHealthNotices(ihFile(advisory({ latitude: null }), advisory({ site_id: '' })))).toEqual([])
    expect(interiorHealthNotices([advisory()])).toEqual([])
    expect(interiorHealthNotices(null)).toEqual([])
  })
})

describe('waterTodayNameText', () => {
  it('reads the system from the details, not the community name', () => {
    const notice = waterToday('wt', 'WILLIAMS LAKE', 'RUSSET BLUFF WS – WQA issued August 12')
    expect(waterTodayNameText(notice)).toBe('RUSSET BLUFF WS – WQA issued August 12')
    expect(waterTodayNameText(waterToday('wt', 'Brookmere', ''))).toBe('Brookmere')
  })
})

describe('mergeInteriorHealthNotices', () => {
  it('joins the same advisory listed by WaterToday on the same day, keeping both sources', () => {
    const notices = [waterToday('wt-1', 'PINE HOLLOW', 'PINE HOLLOW RESORT – BWN issued June 10')]
    const result = mergeInteriorHealthNotices(notices, interiorHealthNotices(ihFile(advisory())))
    expect(result).toMatchObject({ joined: 1, added: 0 })
    expect(result.notices).toHaveLength(1)
    const [row] = result.notices
    expect(row.primarySource).toBe('Interior Health')
    expect(row.sourceCount).toBe(2)
    expect(row.mergeBucket).toBe('same_notice')
    expect((row.source.sources as Array<{ source: string }>).map((source) => source.source)).toEqual([
      'Interior Health',
      'WaterToday',
    ])
  })

  it('joins by the system named in the details when the dates differ', () => {
    const notices = [
      waterToday('wt-1', 'PINE HOLLOW (2)', '02/FEB/2024 - PINE HOLLOW RESORT WATER SYSTEM BWN issued', {
        date: '2024-02-02',
      }),
    ]
    const result = mergeInteriorHealthNotices(notices, interiorHealthNotices(ihFile(advisory())))
    expect(result.joined).toBe(1)
    expect(result.notices[0].mergeBucket).toBe('same_system')
  })

  it('does not join a system named only by its community', () => {
    const notices = [
      waterToday('wt-1', 'KOOTENAY BAY', 'KOOTENAY BAY WS BWN Insufficient treatment', { date: '2024-01-01' }),
    ]
    const advisories = interiorHealthNotices(ihFile(advisory({ name: 'Kootenay Water Users' })))
    expect(mergeInteriorHealthNotices(notices, advisories)).toMatchObject({ joined: 0, added: 1 })
  })

  it('does not join two systems that only share a date and a landform', () => {
    const notices = [waterToday('wt-1', 'SANDY CREEK', 'SANDY CREEK WATER USERS COMMUNITY BWN issued')]
    const advisories = interiorHealthNotices(ihFile(advisory({ name: 'Eagle Creek Water Users Community' })))
    const result = mergeInteriorHealthNotices(notices, advisories)
    expect(result.joined).toBe(0)
    expect(result.notices).toHaveLength(2)
  })

  it('does not join across a long distance or a different kind on a shared date', () => {
    const far = [waterToday('wt-1', 'PINE HOLLOW', 'PINE HOLLOW RESORT – BWN', { lat: 51 })]
    expect(mergeInteriorHealthNotices(far, interiorHealthNotices(ihFile(advisory()))).joined).toBe(0)
    const otherKind = [waterToday('wt-1', 'PINE HOLLOW', 'PINE HOLLOW – WQA', { type: 'Water Quality Advisory' })]
    expect(
      mergeInteriorHealthNotices(
        otherKind,
        interiorHealthNotices(ihFile(advisory({ name: 'Pine Hollow Community Hall Water System' }))),
      ).joined,
    ).toBe(0)
  })

  it('uses each notice once, giving it to the advisory it fits best', () => {
    const notices = [waterToday('wt-1', 'PINE HOLLOW', 'PINE HOLLOW RESORT – BWN issued June 10')]
    const advisories = interiorHealthNotices(
      ihFile(
        advisory({ site_id: 'HALL', name: 'Pine Hollow Hall Water System', latitude: 50.02 }),
        advisory({ site_id: 'RESORT' }),
      ),
    )
    const result = mergeInteriorHealthNotices(notices, advisories)
    expect(result).toMatchObject({ joined: 1, added: 1 })
    expect(result.notices.find((row) => row.sourceCount === 2)?.id).toBe('interior-health:RESORT')
  })

  it('never joins a HealthSpace notice and keeps every unjoined notice', () => {
    const healthSpace: WaterNoticeRow = {
      ...waterToday('hs-1', 'PINE HOLLOW', ''),
      primarySource: 'HealthSpace',
      source: { sources: [{ source: 'HealthSpace', name: 'Pine Hollow Resort Water System' }] },
    }
    const other = waterToday('wt-9', 'ELSEWHERE', 'OTHER SYSTEM – BWN', { lat: 52 })
    const result = mergeInteriorHealthNotices([healthSpace, other], interiorHealthNotices(ihFile(advisory())))
    expect(result.joined).toBe(0)
    expect(result.notices.map((row) => row.id)).toEqual(['interior-health:SITE-1', 'hs-1', 'wt-9'])
  })

  it('returns the notices unchanged when there is nothing to add', () => {
    const notices = [waterToday('wt-1', 'PINE HOLLOW', '')]
    expect(mergeInteriorHealthNotices(notices, []).notices).toBe(notices)
  })
})
