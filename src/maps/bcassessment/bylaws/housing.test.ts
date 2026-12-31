import { describe, expect, it } from 'vitest'
import { heritageEvidence } from './heritageEvidence'
import { reviewHousing } from './housing'
import type { OverlayResult, ParcelScreen } from './screen'
import { URBAN_CONTAINMENT_ID } from './sources'

function overlay(id: string, values: Partial<OverlayResult> = {}): OverlayResult {
  return {
    id,
    status: 'mapped',
    squareMetres: 100,
    labels: [],
    geometry: null,
    notes: [],
    ...values,
  }
}

function parcel(area: number, zone = 'RS2'): ParcelScreen {
  return {
    parcelArea: area,
    outsideCity: false,
    notes: [],
    overlays: [
      overlay('zoning', { labels: [{ name: zone, squareMetres: area }] }),
      overlay(URBAN_CONTAINMENT_ID, { status: 'no-overlap', squareMetres: 0 }),
    ],
  }
}

describe('small-scale housing interactions', () => {
  it('uses the regulation for the 280 and 281 square metre boundaries', () => {
    expect(reviewHousing(parcel(280))).toMatchObject({ areaBand: 3, transitSizeMet: false })
    expect(reviewHousing(parcel(280.99))).toMatchObject({ areaBand: 4, transitSizeMet: false })
    expect(reviewHousing(parcel(281))).toMatchObject({ areaBand: 4, transitSizeMet: true })
  })

  it('flags the City wording at 4,050 m² and suppresses the band above the statutory cutoff', () => {
    expect(reviewHousing(parcel(3999.99))?.areaNote).toBeUndefined()
    for (const area of [4000, 4025, 4049.99]) expect(reviewHousing(parcel(area))?.areaNote).toContain('4,000 m²')
    expect(reviewHousing(parcel(4050.01))?.areaNote).toContain('exceeds')
    expect(reviewHousing(parcel(4050))?.areaNote).toContain('exemption begins above 4,050 m²')
    expect(reviewHousing(parcel(4051))).toMatchObject({
      areaBand: null,
      areaNote: expect.stringContaining('exceeds 4,050 m²'),
    })
  })

  it('shows ordinance-backed zone, boundary and permit evidence without granting exemptions', () => {
    const input = parcel(650, 'AR3m')
    input.overlays.push(
      overlay('ocp-land-use', { labels: [{ name: 'Transit Oriented Area', squareMetres: 100 }] }),
      overlay('flood'),
      overlay('riparian'),
    )
    expect(reviewHousing(input)).toMatchObject({
      areaBand: 4,
      transitOrientedCue: true,
      permitAreas: ['flood hazard', 'riparian protection'],
      urbanSummary: expect.stringContaining('no mapped overlap'),
      zoneLinks: [expect.objectContaining({ url: expect.stringMatching(/#page=124$/) })],
    })
    expect(reviewHousing(parcel(650, 'C1l'))).toMatchObject({ areaBand: null, zoneLinks: [] })
    expect(reviewHousing({ ...input, outsideCity: true })).toBeNull()
  })

  it('flags Schedule K fill outside the current OCP boundary only when both sources support it', () => {
    const input = parcel(650)
    input.scheduleK = {
      assessment: { coverage: 'full', overlap: 'mapped', squareMetres: 500, geometry: null, pages: [243] },
      city: null,
    }
    expect(reviewHousing(input)?.scheduleKOutsideUrban).toBe(true)
    input.overlays[1].status = 'unavailable'
    expect(reviewHousing(input)?.scheduleKOutsideUrban).toBe(false)
  })

  it('links the actual RS4 density and subdivision provisions and keeps mixed minimums visible', () => {
    expect(reviewHousing(parcel(595, 'RS4'))).toMatchObject({
      zoneLinks: [expect.objectContaining({ label: expect.stringContaining('§ 10.4.6') })],
      subdivision: [
        expect.objectContaining({
          minimum: '225 m²',
          link: expect.objectContaining({ label: expect.stringContaining('§ 10.4.4') }),
        }),
      ],
    })
    expect(reviewHousing(parcel(1000, 'AR3m'))?.subdivision[0].review).toContain('50 m²')
    expect(reviewHousing(parcel(900, 'RT1'))?.subdivision[0].review).toContain('12 m maximum')
    expect(reviewHousing(parcel(850, 'Z9'))?.subdivision[0].minimum).toContain('7,500 m² for other housing')
  })

  it('shows historical PID evidence with a designation citation only at documented properties', () => {
    expect(heritageEvidence('009523243')?.designation?.description).toContain('5538')
    expect(heritageEvidence('025016181')?.designation?.description).toContain('4894')
    expect(heritageEvidence('012942154')?.designation).toBeUndefined()
    expect(heritageEvidence('006859020')).toBeNull()
  })
})
