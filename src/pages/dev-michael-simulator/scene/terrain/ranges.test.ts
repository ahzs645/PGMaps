import { readFileSync } from 'node:fs'
import { decode } from 'fast-png'
import * as T from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { terrainProfile } from '@/lib/photoMatching/skylineFit'
import { habitat, natural } from '../../core/habitat'
import { stages } from '../../core/route'
import { center, grade } from '../../core/trail'
import { stops } from '../../core/trip'
import { terrainElevation } from '../../matching/terrainElevation'
import { disposeScene } from '../shapes'
import { corridor } from './corridor'
import { horizonAt, lookouts, mountains } from './ranges'

const root = new T.Group()
const pixels = decode(readFileSync('src/pages/dev-michael-simulator/nevada.png'))
const data = new Uint8ClampedArray(pixels.data)
const grid = { data, at: terrainElevation(data) }
afterEach(() => disposeScene(root))

describe('The ranges behind the road', () => {
  it.each(['basin', 'mine'])('sets the sandstone faces into the uphill banks in %s', (land) => {
    const stage = stages.find((s) => s.land === land)!
    const height = corridor(root, stage, { red: new T.Vector4(), ed: new T.Vector4() }, new T.DataTexture(), (h) => h)!
    const { cliff = [] } = habitat(stage, natural, height)
    expect(cliff.length).toBeGreaterThan(0)
    for (const {
      p: [x, y, z],
      size,
      yaw,
    } of cliff) {
      const road = center(stage.land, -z)
      const bank = height(x, -z)
      expect(bank).toBeGreaterThan(height(road, -z))
      expect(-Math.sign(x - road) * Math.sin(yaw)).toBeGreaterThan(0.8)
      const exposed = y + 8.6 * size - bank
      expect(exposed).toBeGreaterThan(0)
      expect(exposed).toBeLessThan(2)
      for (const edge of [-11.55, 11.55]) {
        const end = height(x + edge * size * Math.cos(yaw), -z + edge * size * Math.sin(yaw))
        expect(y).toBeLessThan(end)
      }
    }
    expect(habitat(stage, natural, () => 0).cliff).toBeUndefined()
  })

  it.each(['pass', 'summit'])('continues below both shoulders and leaves a skyline at the %s camp', (land) => {
    const stage = stages.find((s) => s.land === land)!
    const mineral = new T.DataTexture()
    const height = corridor(root, stage, { red: new T.Vector4(), ed: new T.Vector4() }, mineral, (h) => h)!
    mountains(root, stage, grid, mineral, height)
    const ridge = root.getObjectByName('Mountain skyline') as T.Mesh<T.BufferGeometry>
    const p = ridge.geometry.attributes.position
    const width = ridge.geometry.index!.getX(2)
    let gap = Infinity,
      top = -Infinity
    const x = center(stage.land, stage.size)
    const y = grade(stage.land, stage.size) + 1.7
    for (let i = 0; i < p.count; i++) {
      const s = -p.getZ(i)
      if (i < width) gap = Math.min(gap, height(p.getX(i), s) - p.getY(i))
      const side = p.getX(i) - x
      const ahead = s - stage.size
      if (Math.abs(side) < ahead * 0.8) {
        top = Math.max(top, (Math.atan2(p.getY(i) - y, Math.hypot(side, ahead)) * 180) / Math.PI)
      }
    }
    expect(gap).toBeGreaterThan(4)
    expect(top).toBeGreaterThan(3)
    expect(top).toBeLessThan(13)
  })

  // The camera matching reads the film's ridges against this same profile, so
  // a matched shot and the simulator share one skyline at every stop.
  it.each(stages.filter((s) => s.size).map((s) => [s.title, s] as const))(
    'draws the real skyline round each stop of %s',
    (_title, stage) => {
      const mineral = new T.DataTexture()
      const show = mountains(root, stage, grid, mineral, (_x, s) => grade(stage.land, s) - 40)
      const group = root.getObjectByName('Mountain skylines')!
      for (const place of lookouts(stage).filter((p) => p.fraction === 1)) {
        show(place)
        const [mesh, ...rest] = group.children.filter((o) => o.visible) as T.Mesh<T.BufferGeometry>[]
        expect(rest).toHaveLength(0)
        expect(mesh.scale.y).toBe(1)
        const p = mesh.geometry.attributes.position
        const x = center(stage.land, place.s)
        const drawn = new Map<number, number>()
        for (let i = 0; i < p.count; i++) {
          const dx = p.getX(i) - x,
            ahead = -p.getZ(i) - place.s
          const bearing = (stage.bearing + (Math.atan2(dx, ahead) * 180) / Math.PI + 360) % 360
          const key = Math.round(bearing * 10) / 10
          drawn.set(
            key,
            Math.max(drawn.get(key) ?? -90, (Math.atan2(p.getY(i), Math.hypot(dx, ahead)) * 180) / Math.PI),
          )
        }
        const eye = { lng: place.lng, lat: place.lat, altitudeMeters: grid.at(place.lng, place.lat) + 1.6 }
        const errors = [...drawn].map(([bearing, up]) => {
          const [real] = terrainProfile(
            eye,
            { elevationAt: grid.at },
            {
              from: bearing,
              to: bearing,
              maxDistanceMeters: 75000,
              nearMeters: 357,
            },
          )
          return Math.abs(up - real.elevation)
        })
        errors.sort((a, b) => a - b)
        expect(errors[Math.floor(errors.length * 0.95)], stops[place.index].id).toBeLessThan(0.35)
      }
      mineral.dispose()
      disposeScene(root)
    },
  )

  it('hands one horizon to the next between two stops without a gap', () => {
    const stage = stages.find((s) => s.land === 'mine')!
    const places = lookouts(stage)
    const index = stage.first + 2
    let last = horizonAt(places, { index, fraction: 0 })
    const start = last
    for (let fraction = 0; fraction <= 1; fraction += 0.01) {
      const now = horizonAt(places, { index, fraction })
      if (now.from === last.from && now.to === last.to) expect(now.share).toBeGreaterThanOrEqual(last.share)
      last = now
    }
    expect(horizonAt(places, { index, fraction: 1 })).toMatchObject({ share: 1 })
    expect(start.from).not.toBe(horizonAt(places, { index, fraction: 1 }).to)
    // Arriving at one stop and leaving it look at the same mountains.
    const arrived = horizonAt(places, { index: index - 1, fraction: 1 })
    const leaving = horizonAt(places, { index, fraction: 0 })
    expect(leaving.share === 0 ? leaving.from : leaving.to).toBe(arrived.to)
  })
})
