import { describe, expect, it, vi } from 'vitest'
import { parcelLineage, parcelRecordConflict } from './parcelLineage'
import { parseCivicAddress, readParcelRecords } from './parcelRecords'

describe('public parcel timeline', () => {
  it('matches the Glendale subdivision by original plan on both current parcels', async () => {
    const row = {
      ESRI_OID: 1,
      FolderNumber: 'SD100818',
      Type: 'SUBDIVISION - INFILL',
      Status: 'COMPLETED',
      Address: 3854,
      StreetName: 'GLENDALE DR',
      Lot: '8',
      PlanNumber: '16589',
      DistrictLot: '2433',
      DateCompleted: Date.parse('2025-08-18T07:00:00Z'),
    }
    const read = vi.fn<typeof fetch>(async (target) => {
      const url = new URL(target.toString())
      if (!url.pathname.endsWith('/query'))
        return Response.json({ editingInfo: { lastEditDate: Date.parse('2026-12-09T08:00:00Z') } })
      const subdivision = url.pathname.includes('Subdivision_Permits')
      if (subdivision) {
        expect(url.searchParams.get('where')).toContain("UPPER(PlanNumber) = '16589'")
        expect(url.searchParams.get('outFields')).not.toContain('Subject')
      }
      return Response.json({ features: subdivision ? [{ attributes: row }] : [] })
    })
    const lineage = parcelLineage('032592493')!
    expect(lineage.current).toEqual(['032592493', '032592507'])
    expect(parcelLineage('032592507')?.earlierLegal).toEqual(lineage.earlierLegal)
    const feeds = await readParcelRecords(
      ['3862 Glendale Drive Prince George'],
      [lineage.earlierLegal!],
      new AbortController().signal,
      read,
    )
    expect(feeds.find(({ kind }) => kind === 'subdivision')).toMatchObject({
      version: '2026-12-09T08:00:00.000Z',
      records: [{ basis: 'legal-description', id: 'SD100818', date: '2025-08-18', status: 'COMPLETED' }],
    })
  })

  it('keeps address matches, Council adoption conflicts and failed reads distinct', async () => {
    const read = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(input.toString())
      if (!url.pathname.endsWith('/query')) return Response.json({})
      if (url.pathname.includes('Subdivision_Permits')) return new Response(null, { status: 503 })
      if (url.pathname.includes('Current_Planning')) {
        return Response.json({
          features: [
            {
              attributes: {
                ESRI_OID: 5,
                FolderNumber: 'RZ100860',
                Type: 'REZONING',
                Status: 'IN-PROGRESS',
                Address: 7955,
                StreetName: 'OLD SUMMIT LAKE RD',
              },
            },
          ],
        })
      }
      return Response.json({
        features: [
          {
            attributes: {
              ESRI_OID: 3,
              FolderNumber: 'DD001266',
              Type: 'DEMOLITION PERMIT',
              Status: 'COMPLETED',
              Address: 4076,
              StreetName: 'WEISBROD RD',
              DateIssued: 'Nov  6 2025 12:00AM',
            },
          },
        ],
      })
    })
    const [permits, planning, subdivisions] = await readParcelRecords(
      ['7955 Old Summit Lake Road', '4076 Weisbrod Rd'],
      [],
      new AbortController().signal,
      read,
    )
    expect(permits.records[0]).toMatchObject({ id: 'DD001266', basis: 'civic-address', date: '2025-11-06' })
    expect(parcelRecordConflict('011689684', permits.records[0])?.detail).toContain('demolition permit')
    expect(parcelRecordConflict('005235847', planning.records[0])?.source.url).toContain('37910#page=7')
    expect(subdivisions).toMatchObject({ status: 'unavailable', records: [] })
    expect(parseCivicAddress('101 - 1234 First Street Prince George')).toEqual({
      unit: '101',
      number: 1234,
      street: 'FIRST ST',
    })
  })
})

describe('civic aliases and candidate parcels', () => {
  it('normalizes directions and recovers candidates without treating a substring as an address', async () => {
    const { readCivicCandidates } = await import('./parcelRecords')
    expect(parseCivicAddress('Suite 2 - 4076 Weisbrod Road North, Prince George BC')).toEqual({
      number: 4076,
      street: 'WEISBROD RD N',
      unit: '2',
    })
    const read = vi.fn<typeof fetch>(async () =>
      Response.json({
        features: [
          { attributes: { ParcelID: '011689684', CivicAddress: '4054 WEISBROD RD; 4076 WEISBROD RD' } },
          { attributes: { ParcelID: '011689685', CivicAddress: '4076 WEISBROD ROAD' } },
          { attributes: { ParcelID: '011689686', CivicAddress: '14076 WEISBROD RD' } },
          { attributes: { ParcelID: '011689687', CivicAddress: '4076 WEISBROD RD W' } },
        ],
      }),
    )
    const candidates = await readCivicCandidates(
      ['4076 Weisbrod Road', '4054 Weisbrod Rd'],
      new AbortController().signal,
      read,
    )
    expect(candidates.map(({ pid }) => pid)).toEqual(['011689684', '011689685'])
    expect(candidates[0].aliases).toEqual(['4054 WEISBROD RD', '4076 WEISBROD RD'])
  })
})
