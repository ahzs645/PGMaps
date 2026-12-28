import { describe, it, expect } from 'vitest'
import { waterSamples, waterSampleDetails, waterNotices, waterNoticeDates, waterNoticeDetails } from './records'
import { normalizeFacility } from './utils'

describe('water records used by the map, sampling report and Field', () => {
  it('keeps the chemical package date, measurement units and unique IDs', () => {
    const rows = waterSamples(
      [
        {
          name: 'Spring',
          details_url: 'chemical-A',
          chemical_result_packages: [
            {
              date: '29-Feb-2024',
              results: [
                { type: 'Barium', value: 'L0.002 mg/L' },
                { type: 'Arsenic', value: 0 },
              ],
            },
            { date: '29-Feb-2025', results: [{ type: 'Iron', value: '0.1 mg/L' }] },
          ],
        },
      ],
      'chemical',
    )
    expect(rows.map((r) => r.id)).toEqual(['chemical-A-0-0', 'chemical-A-0-1', 'chemical-A-1-0'])
    expect(rows.map((r) => r.date)).toEqual([new Date(2024, 1, 29), new Date(2024, 1, 29), null])
    expect(waterSampleDetails(rows[0])).toEqual({ result: 'L0.002 mg/L', details: [] })
    expect(waterSampleDetails(rows[1]).result).toBe('0')
  })
  it('selects the facility before expanding the report, including zeros and missing results', () => {
    const data = {
      facilities: [
        {
          id: 'a',
          samples: [
            { date: '2026-02-01', location: 'Tap, Hall', total_coliform: 'LT1', e_coli: 0, fecal_coliform: '' },
          ],
        },
        { id: 'b', samples: [{ date: '2025-12-31' }] },
      ],
    }
    const all = waterSamples(data, 'bacteriological')
    const one = waterSamples(data, 'bacteriological', (r) => r.id === 'a')
    expect(one).toEqual([all[0]])
    expect(waterSampleDetails(one[0]).details).toEqual([
      ['Sample point', 'Tap'],
      ['Location context', 'Hall'],
      ['Total coliform', 'LT1'],
      ['E. coli', '0'],
    ])
    expect(waterSamples(data, 'bacteriological', (r) => r.id === 'c')).toEqual([])
  })
  it('distinguishes repeated IDs and keeps notice issue dates separate from extraction dates', () => {
    const notices = waterNotices({
      notices: ['A', 'B'].map((id) => ({
        id: 'truncated',
        name: id,
        notice_type: 'Water Quality Advisory',
        start_date_iso: '2025-12-31',
        primary_source: 'HealthSpace',
        sources: [
          { source: 'HealthSpace', source_id: id, raw: { scraped_at: '2026-04-01', underlying_problems: 'Example' } },
        ],
      })),
    })
    expect(new Set(notices.map((n) => n.id))).toHaveLength(2)
    expect(notices[0].date).toEqual(new Date(2025, 11, 31))
    expect(waterNoticeDetails(notices[0])).toMatchObject({
      sourceNames: ['HealthSpace'],
      underlyingProblems: 'Example',
    })
    expect(waterNoticeDates(notices)).toEqual([{ source: 'HealthSpace', date: new Date('2026-04-01') }])
  })
  it('does not create a coordinate at zero when a facility has no location', () => {
    expect(normalizeFacility({ name: 'One', latitude: null, longitude: '' }, 0)).toMatchObject({
      latitude: null,
      longitude: null,
    })
  })
})
