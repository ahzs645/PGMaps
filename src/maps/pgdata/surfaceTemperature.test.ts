import { describe, expect, it } from 'vitest'
import {
  surfaceOptions,
  defaultSurface,
  surfaceDates,
  surfaceLayer,
  surfacePeriod,
  SURFACE_OPACITIES,
} from './surfaceTemperature'

describe('Terra MODIS warm-season surface temperature', () => {
  it('starts composites eight days apart from the first of each year, including leap years', () => {
    const days = surfaceDates('2026-12-20')
    expect(days[0]).toBe('2026-09-30')
    expect(days).toContain('2024-08-04')
    expect(surfaceOptions('2026-08-05', days).inYear('2024')).toBe('2024-08-04')
    expect(days).toContain('2026-08-05')
    expect(days).not.toContain('2024-08-05')
    expect(days).toEqual([...new Set(days)].sort().reverse())
    for (const d of days) {
      expect(['05', '06', '07', '08', '09']).toContain(d.slice(5, 7))
      expect((Date.parse(d) - Date.parse(d.slice(0, 4) + '-01-01')) % (86400000 * 8)).toBe(0)
    }
  })
  it('keeps incomplete composites out of the picker and waits for an explicit request', () => {
    const days = surfaceDates('2026-08-31')
    expect(days[0]).toBe('2026-07-20')
    const choice = defaultSurface('2026-08-31')
    expect(choice.enabled).toBe(false)
    expect(days).toContain(choice.date)
    expect(SURFACE_OPACITIES).toContain(choice.opacity)
    expect(surfacePeriod('2026-08-05')).toMatch(/Aug.*5.*12.*2026/)
  })
  it('uses the NASA GIBS standard eight-day product with rows before columns and its published zoom limit', () => {
    const layer = surfaceLayer('2026-08-05')
    expect(layer).toMatchObject({ tileSize: 256, maxZoom: 7, fadeDuration: 0, resampling: 'nearest' })
    expect(layer.tiles[0]).toBe(
      'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_L3_Land_Surface_Temp_8Day_Day/default/2026-08-05/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png',
    )
    expect(() => surfaceLayer('invalid')).toThrow()
  })
})
