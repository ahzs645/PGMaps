import { describe, expect, it } from 'vitest'
import { imageryCitationUrl, parseImageryCitations } from './basemaps'

// How the basemaps hold the LiDAR layers through a theme or basemap change: `styleSwitch.test.ts`.

describe('imagery provenance', () => {
  it('queries longitude/latitude explicitly in WGS84 and requests source metadata without geometry', () => {
    const params = new URL(imageryCitationUrl(-122.8, 53.89)).searchParams
    expect(params.get('geometry')).toBe('-122.8,53.89')
    expect(params.get('inSR')).toBe('4326')
    expect(params.get('returnGeometry')).toBe('false')
  })
  it('preserves unknown dates/resolution and rejects impossible calendar dates instead of inventing provenance', () => {
    const rows = parseImageryCitations({
      features: [
        {
          attributes: {
            SRC_DATE: 20230515,
            SRC_RES: 0.075,
            NICE_DESC: 'City of Prince George',
            MinMapLevel: 12,
            MaxMapLevel: 18,
          },
        },
        { attributes: { SRC_DATE: null, SRC_RES: 15, NICE_NAME: 'TerraColor' } },
        { attributes: { SRC_DATE: 20230231, SRC_RES: -1 } },
      ],
    })
    expect(rows[0]).toMatchObject({ date: '2023-05-15', resolution: 0.075, minLevel: 12, maxLevel: 18 })
    expect(rows[1].date).toBeNull()
    expect(rows[2]).toMatchObject({ date: null, resolution: null })
    expect(() => parseImageryCitations({ error: { code: 499 } })).toThrow('metadata unavailable')
  })
})
