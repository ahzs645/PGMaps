import { readFileSync } from 'node:fs'
import { decode } from 'fast-png'
import * as T from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { toPackage } from '@/lib/engines/liveScene'
import { localFrame } from '@/lib/routeTools/geometry'
import { habitat, natural } from '../../core/habitat'
import { stageFrame, stages } from '../../core/route'
import { center, grade } from '../../core/trail'
import { terrainElevation } from '../../matching/terrainElevation'
import { disposeScene } from '../shapes'
import { corridor } from './corridor'
import { mountains } from './ranges'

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

  it('reads the outer ring at its actual east and north offsets from the live scene origin', () => {
    const stage = stages.find((s) => s.land === 'mine')!
    const frame = stageFrame(stage)
    const origin = localFrame([stage.mid.lng, stage.mid.lat])
    const samples = new Set<string>()
    const key = (x: number, y: number) => [Math.round(x), Math.round(y)].join()
    const at = (lng: number, lat: number) => {
      samples.add(key(...origin.toXY([lng, lat])))
      return 1450
    }
    const mineral = new T.DataTexture()
    mountains(root, stage, { data, at }, mineral, () => 0)
    const mesh = root.getObjectByName('Mountain skyline') as T.Mesh<T.BufferGeometry>
    const p = mesh.geometry.attributes.position
    let forward = 0
    for (let j = 0; j < p.count; j++) if (p.getZ(j) < p.getZ(forward)) forward = j
    const [east, north] = toPackage(frame, [p.getX(forward), 0, p.getZ(forward)])
    expect(samples.has(key(12 * east, 12 * north))).toBe(true)
    mineral.dispose()
  })
})
