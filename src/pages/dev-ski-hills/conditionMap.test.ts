import { readFileSync } from 'node:fs'
import { loadHill } from '@hart-ski-hill'
import { afterEach, expect, it, vi } from 'vitest'
import { HOUR, type SnowPoint } from '@/lib/weather/skiConditions'
import { conditionGrid, conditionPixels, nordicGrid, snowValue, type MapChoice } from './conditionMap'
import { resorts, skiWeather } from './skiWeather'
import type { SkiHill } from './skiHill'

afterEach(() => vi.unstubAllGlobals())
const at = Date.parse('2026-12-27T20:00Z')
const choice: MapChoice = { at, layer: 'sun', sun: 'hour', snow: 'depth' }
const weather: SnowPoint = {
  elevation: 1050,
  location: [-122.8, 53.98],
  hours: Array.from({ length: 200 }, (_, i) => ({
    time: '',
    at: at + (i - 100) * HOUR,
    temperature: -4,
    from: 260,
    wind: 24,
    gust: 31,
    depth: 64,
    snow: i <= 100 ? 0.5 : 1,
  })),
}
it('separates past from next and rejects partial snow windows', () => {
  expect(snowValue(weather, 100, '24')).toBe(12)
  expect(snowValue(weather, 100, 'next72')).toBe(72)
  expect(snowValue(weather, 100, 'depth')).toBe(64)
  expect(snowValue(weather, 100, '168')).toBeNull()
  expect(snowValue(weather, 180, 'next24')).toBeNull()
})
it.each(resorts)(
  'paints every condition inside the actual $id boundary with no need for a forecast for sun',
  async ({ id, ride, forecastPoint }) => {
    const hill = JSON.parse(readFileSync('src/pages/dev-ski-hills/data/' + id + '.json', 'utf8')) as SkiHill
    const source = skiWeather(id, hill, at)
    expect(source.forecast.url).toContain('models=gem_seamless')
    expect(source.warnings.url).toContain('weather-alerts')
    expect(source.operator.reportUrl).toMatch(/^https:/)
    const loadRideGrid = async (folder: string) => {
      vi.stubGlobal(
        'fetch',
        async (file: string) =>
          new Response(new Uint8Array(readFileSync('vendor/hart-ski-hill/public/hills/' + folder + '/' + file))),
      )
      const { terrain, projection } = await loadHill((f) => f)
      return conditionGrid(
        {
          width: terrain.localWidth,
          height: terrain.localHeight,
          elevation: (x, z) => terrain.elevationAt(x, z),
          xy: (lng, lat) => projection.toLocal(lng, lat),
          location: (x, z) => {
            const { lon, lat } = projection.toLngLat(x, z)
            return [lon, lat]
          },
        },
        hill.boundary.map(([x, y]) => [x, y]),
        forecastPoint,
      )
    }
    const grid = ride ? await loadRideGrid(ride.package) : nordicGrid(hill, forecastPoint)
    if (!ride) {
      expect(hill.lifts).toEqual([])
      expect(hill.runs.some((r) => r.name === 'Northern Lights')).toBe(true)
      expect(hill.runs.every((r) => r.parts.length === 1 && r.groomed === null && r.lengthM > 0)).toBe(true)
      expect(grid.heights.every(Number.isFinite)).toBe(true)
      const { x, z } = grid.xy(...forecastPoint)
      const club = Math.floor(z / grid.step) * grid.cols + Math.floor(x / grid.step)
      expect(grid.mask[club]).toBe(1)
      expect(grid.heights[club]).toBeCloseTo(607, -1)
      expect(source.operator.operationsUrl).toContain('Caledonia-Nordic')
    }
    const covered = grid.mask.reduce((a, b) => a + b, 0)
    expect(covered).toBeGreaterThan(1000)
    expect(covered).toBeLessThan(grid.mask.length)
    const points = [{ ...weather, location: forecastPoint }]
    for (const layer of ['wind', 'powder', 'surface', 'snow'] as const) {
      expect(conditionPixels(grid, points, { ...choice, layer }, 13).painted).toBe(covered)
      expect(conditionPixels(grid, [], { ...choice, layer }, 13).painted).toBe(0)
    }
    const noon = conditionPixels(grid, [], choice, 13)
    const midnight = conditionPixels(grid, [], { ...choice, at: at + 12 * HOUR }, 1)
    expect(noon.painted).toBe(covered)
    expect(noon.pixels.some((v, i) => v !== midnight.pixels[i])).toBe(true)
    expect(conditionPixels(grid, [], { ...choice, sun: 'day' }, 13).painted).toBe(covered)
    expect(conditionPixels(grid, points, { ...choice, layer: 'snow', snow: '168' }, 13).painted).toBe(0)
  },
)
