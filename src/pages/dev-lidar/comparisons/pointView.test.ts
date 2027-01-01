import { readFileSync } from 'node:fs'
import { MercatorCoordinate } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { neuralCrop, type NeuralSnapshot } from './neuralData'
import { fitComparisonPoints, pickComparisonPoint } from './pointView'

const snapshot: NeuralSnapshot = JSON.parse(readFileSync(new URL('./neural.generated.json', import.meta.url), 'utf8'))
const canvas = { clientWidth: 320, clientHeight: 140, width: 640 }

describe('comparison point views', () => {
  it('frames high and low returns in short pitched views', () => {
    for (const sample of snapshot.samples) {
      const crop = neuralCrop(snapshot, sample)
      const view = fitComparisonPoints(crop, canvas, 36.87)
      const centre = MercatorCoordinate.fromLngLat(view.center)
      const scale = 512 * 2 ** view.zoom
      const angle = (view.pitch * Math.PI) / 180
      const focal = canvas.clientHeight / 2 / Math.tan((36.87 * Math.PI) / 360)
      let maxX = 0,
        maxY = 0
      for (const p of crop.points) {
        const position = MercatorCoordinate.fromLngLat([p.lon, p.lat], p.z - crop.ground_m)
        const x = (position.x - centre.x) * scale
        const y = (position.y - centre.y) * scale
        const z = position.z * scale
        const depth = focal - Math.sin(angle) * y - Math.cos(angle) * z
        maxX = Math.max(maxX, Math.abs((x * focal) / depth))
        maxY = Math.max(maxY, Math.abs(((Math.cos(angle) * y - Math.sin(angle) * z) * focal) / depth))
      }
      expect(maxX).toBeLessThan(canvas.clientWidth / 2 - 30)
      expect(maxY).toBeLessThan(canvas.clientHeight / 2 - 16)
      expect(Math.max(maxX, maxY)).toBeGreaterThan(40)
    }
  })

  it('picks by displayed elevation and CSS pixels, resolving overlap by depth and ignoring points behind the camera', () => {
    const crop = neuralCrop(snapshot, snapshot.samples[0])
    const [lon, lat] = crop.centre
    const base = { ...crop.points[0], lon, lat, z: crop.ground_m }
    const top = { ...crop.points[1], lon, lat, z: crop.ground_m + 10 }
    const pair = { ...crop, points: [top, base] }
    const origin = MercatorCoordinate.fromLngLat(pair.centre)
    const scale = 0.05 / origin.meterInMercatorCoordinateUnits()
    const m = new Float64Array(16)
    m[0] = m[5] = scale
    m[12] = -origin.x * scale
    m[13] = -origin.y * scale
    m[15] = 1
    m[10] = -scale
    const pick = (x: number, y: number) => pickComparisonPoint(pair, m, canvas, { x, y }, 2)
    expect(pick(160, 70)).toBe(top)
    m[9] = scale
    expect(pick(160, 70)).toBe(base)
    expect(pick(160, 35)).toBe(top)
    expect(pick(320, 70)).toBeNull()
    m[15] = -1
    expect(pick(160, 70)).toBeNull()
  })
})
