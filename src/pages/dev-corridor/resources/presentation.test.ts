import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lngLatToMercator } from '@pgmaps/geo-toolkit/terrain'
import { models, type Mine, type Point } from './model'
import { labelSpace, provinceCamera } from './presentation'

const province: Point[][] = JSON.parse(readFileSync(new URL('./province.json', import.meta.url), 'utf8'))
const mines: Mine[] = JSON.parse(readFileSync(new URL('./mines.json', import.meta.url), 'utf8'))

function project(w: number, h: number, tilt: boolean) {
  const fov = (2 * Math.atan(1 / 3) * 180) / Math.PI
  const camera = provinceCamera(w, h, fov, tilt)
  const angle = (camera.bearing * Math.PI) / 180
  const pitch = (camera.pitch * Math.PI) / 180
  const size = 512 * 2 ** camera.zoom
  const [cx, cy] = lngLatToMercator(...camera.center)
  return (pt: Point): Point => {
    const [x, y] = lngLatToMercator(...pt)
    const u = ((x - cx) * Math.cos(angle) + (y - cy) * Math.sin(angle)) * size
    const v = ((y - cy) * Math.cos(angle) - (x - cx) * Math.sin(angle)) * size
    const depth = 1 - (v * Math.sin(pitch)) / (1.5 * h)
    return [w / 2 + u / depth, h / 2 + (v * Math.cos(pitch)) / depth]
  }
}

describe('BC overview framing', () => {
  it('keeps the NTS outline and every mine in the tilted frame on phones, short layouts and desktops', () => {
    for (const [w, h] of [
      [320, 345],
      [390, 440],
      [540, 425],
      [685, 444],
      [785, 606],
      [1035, 315],
      [1035, 755],
      [1350, 700],
    ]) {
      for (const tilt of [true, false]) {
        const camera = project(w, h, tilt)
        const frame = [...province.flat(), ...mines.map((m) => m.at)].map(camera)
        expect(frame.filter(([x, y]) => x < 8 || x > w - 41 || y < Math.min(59, h * 0.23) || y > h - 32)).toHaveLength(
          0,
        )
      }
    }
  })
  it('keeps the five featured mine labels clear of tools and of their markers', () => {
    const entries = Object.keys(models).map((id) => mines.find((m) => m.name.toLowerCase().replace(/ /g, '-') === id)!)
    for (const [w, h] of [
      [685, 444],
      [785, 606],
      [1035, 755],
    ]) {
      const camera = project(w, h, false)
      const points = entries.map((m) => camera(m.at))
      const place = labelSpace(
        w,
        h,
        points.map(([x, y]) => ({ x, y, width: 16, height: 16 })),
      )
      const boxes = points.map(([x, y], i) => place(x, y, entries[i].name.length * 6.8 + 36, 28))
      expect(boxes.filter(Boolean)).toHaveLength(5)
      for (const box of boxes) {
        expect(
          points.some(
            ([x, y]) => Math.abs(x - box!.x) < box!.width / 2 + 8 && Math.abs(y - box!.y) < box!.height / 2 + 8,
          ),
        ).toBe(false)
      }
    }
  })
})
