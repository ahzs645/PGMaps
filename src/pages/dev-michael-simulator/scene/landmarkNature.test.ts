import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { decodeDryland, type DrylandBank } from '@/lib/trees/dryland'
import { natural } from '../core/habitat'
import { locate } from '../core/route'
import { center, course, ground } from '../core/trail'
import { indexOf } from '../core/trip'
import { winchEye } from './landmarkNature'
import { landmarks } from './landmarks'
import { disposeScene } from './shapes'

const bank = decodeDryland(JSON.parse(gunzipSync(readFileSync('src/lib/trees/dryland.generated.json.gz')).toString()))
const root = new T.Group()
afterEach(() => disposeScene(root))

function mesh(name: string) {
  const object = root.getObjectByName(name)
  if (!(object instanceof T.Mesh)) throw Error('Missing ' + name)
  return object
}

describe('TreeGen objects on the route', () => {
  function obstacles(models: DrylandBank | null) {
    const { stage } = locate(indexOf('wheel'))
    const { land } = stage
    landmarks(root, stage, models, { ...natural, debris: false })
    const { position } = mesh('Obstacles').geometry.attributes
    const p = new T.Vector3()
    for (const { kind, s, x, size } of course[stage.chapter].obstacles) {
      const box = new T.Box3()
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i)
        if (Math.abs(p.z + s) > 1) continue
        p.y -= ground(land, p.x, -p.z)
        p.x -= center(land, s) + x
        box.expandByPoint(p)
      }
      expect(box.min.y).toBeLessThan(0)
      expect(box.max.y).toBeGreaterThan(0.15)
      const tolerance = !models ? 0.14 : kind === 'log' ? 0.04 : 0.001
      expect(Math.abs(box.min.x + size)).toBeLessThan(tolerance)
      expect(Math.abs(box.max.x - size)).toBeLessThan(tolerance)
    }
  }

  it('seats both log variants and the boulders within their collision widths with debris hidden', () => {
    const positions = bank.log.detail.positions.slice()
    obstacles(bank)
    expect(bank.log.detail.positions).toEqual(positions)
    const { color } = mesh('Obstacles').geometry.attributes
    expect(color.array.slice(0, 3)).toEqual(bank.granite.detail.colors.slice(0, 3))
  })

  it('keeps the cable on the buckle even with brush hidden and shades both representations', () => {
    const { stage, s } = locate(indexOf('winch'))
    landmarks(root, stage, bank, { ...natural, shrubs: false, brush: 'sage', canopyEV: 1 })
    const anchor = mesh('Winch anchor')
    const bush = mesh('Anchor bush')
    expect(anchor.position.toArray()).toEqual(winchEye(stage.land, s))
    expect(new T.Box3().setFromObject(bush).containsPoint(anchor.position)).toBe(true)
    expect(bush.material.map).toBeInstanceOf(T.DataTexture)
    expect(bush.material.alphaTest).toBeGreaterThan(0)
    expect(bush.geometry.attributes.uv.array).toBe(bank.sage.detail.uv)
    expect(bush.userData.solid.positions).toBe(bank.sage.solid.positions)
    expect(bush.geometry.attributes.color.array[0]).toBe(2 * bank.sage.detail.colors[0])
    expect(bush.userData.solid.colors[0]).toBe(2 * bank.sage.solid.colors[0])
  })

  it('keeps the crossing hazards and a marked post if the pack cannot load', () => {
    obstacles(null)
    const { stage, s } = locate(indexOf('winch'))
    landmarks(root, stage, null)
    expect(root.getObjectByName('Anchor bush')).toBeUndefined()
    const post = mesh('Winch anchor')
    expect(post.position.toArray()).toEqual(winchEye(stage.land, s))
    const box = new T.Box3().setFromObject(post)
    expect(box.min.y).toBeLessThan(ground(stage.land, post.position.x, -post.position.z))
    expect(box.max.y).toBeGreaterThan(post.position.y + 0.5)
  })

  it('uses one grass draw beside the spring and honours the ground-cover switch', () => {
    const { stage } = locate(indexOf('water'))
    landmarks(root, stage, bank)
    const grass = mesh('Spring grass')
    expect(grass).toBeInstanceOf(T.InstancedMesh)
    expect(grass.userData.solid.positions).toBe(bank.rice.solid.positions)
    expect(grass.geometry.attributes.uv.array).toBe(bank.rice.detail.uv)
    disposeScene(root)
    landmarks(root, stage, bank, { ...natural, groundCover: false })
    expect(root.getObjectByName('Spring grass')).toBeUndefined()
    expect(mesh('spring').visible).toBe(true)
  })
})
