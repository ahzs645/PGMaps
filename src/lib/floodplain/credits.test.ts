import { describe, expect, it } from 'vitest'
import { FLOODPLAIN_CREDIT, FLOODPLAIN_SOURCES } from './stac'
import { MRDEM_MAP_CREDIT } from './vcaRun'

describe('floodplain credits', () => {
  it("names each tile source with its licence's short name, short enough for a phone's map", () => {
    expect(FLOODPLAIN_CREDIT).toBe(
      'stac-floodplains-bc (CC BY 4.0) · IO LULC (CC BY 4.0) · MRDEM-30 (OGL-Canada) · FWA (OGL-BC)',
    )
    expect(FLOODPLAIN_CREDIT.length).toBeLessThanOrEqual(100)
  })

  it('lists every licence in full for the sidebar, with links', () => {
    expect(FLOODPLAIN_SOURCES.map((s) => s.licence)).toEqual(['CC BY 4.0', 'CC BY 4.0', 'OGL-Canada', 'OGL-BC', 'ODbL'])
    for (const source of FLOODPLAIN_SOURCES) {
      expect(source.licenceName.length).toBeGreaterThan(source.licence.length)
      expect(source.href).toMatch(/^https:\/\//)
      expect(source.licenceHref).toMatch(/^https:\/\//)
    }
  })

  it("keeps the valley floors' credit inside the tiles' so MapLibre shows it once", () => {
    // MapLibre drops an attribution that is a substring of another.
    expect(FLOODPLAIN_CREDIT).toContain(MRDEM_MAP_CREDIT)
  })
})
