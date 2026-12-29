import * as T from 'three'
import { describe, expect, it } from 'vitest'
import { stakeOrder } from '../../core/fieldwork'
import { indexOf, type StopId } from '../../core/trip'
import { campSetup } from '../camp'
import { kneelAtCamp, michaelStyle } from '../rider'
import { disposeScene, group } from '../shapes'
import { mower, placeMower } from '../vehicle'
import { equipment } from './gear'
import { gear } from './gear.generated'

function campsite() {
  const root = new T.Group()
  const mower = new T.Group()
  root.add(mower)
  const head = group(group(mower, 'first'), 'Head', [0.3, 1, 0.25])
  const site = campSetup(root, mower)
  const object = (name: string) => site.camp.getObjectByName(name)!
  const pitch = (n: number, clock: number) => {
    site.update('epoxy', n, stakeOrder(indexOf('epoxy')), false, clock, undefined, false)
    root.updateMatrixWorld(true)
  }
  const replay = (id: StopId, time: number) => {
    site.update(id, site.replayPegs(id, time), stakeOrder(indexOf(id)), true, 0, time, true)
    root.updateMatrixWorld(true)
  }
  return { ...site, root, mower, object, pitch, replay, head }
}

describe('Campsite', () => {
  it('packs the two orange tents at the morning cut and rewinds on a seek', () => {
    const site = campsite()
    for (const [id, start, finish] of [
      ['canyon', 256, 260],
      ['basin', 998, 999.6],
    ] as const) {
      expect(site.replayPegs(id, start)).toBe(4)
      expect(site.replayPegs(id, (start + finish) / 2)).toBeLessThan(4)
      expect(site.replayPegs(id, finish)).toBe(0)
      expect(site.replayPegs(id, start)).toBe(4)
    }
    disposeScene(site.root)
  })
  it('keeps all four pegs out during the gust, then pitches in order and reverses on replay seek', () => {
    const site = campsite()
    const { orange, object, replay } = site
    const pegs = orange.children.filter((o) => o.name === 'Stake')
    const order = stakeOrder(indexOf('epoxy'))
    const fly = orange.getObjectByName('Rainfly')!
    const body = orange.getObjectByName('Inner, tub and poles')!
    const bed = object('Pad, pillow and sleeping bag')
    expect(pegs).toHaveLength(4)
    replay('epoxy', 1722)
    const low = new T.Box3().setFromObject(body, true).max.y
    replay('epoxy', 1728)
    expect(new T.Box3().setFromObject(body, true).max.y).toBeGreaterThan(low + 0.7)
    for (const n of [0, 1, 2, 3, 4, 0]) {
      replay('epoxy', 1728 + n)
      expect(pegs.map((peg) => peg.visible)).toEqual(pegs.map((_, i) => order.slice(0, n).includes(i)))
      expect(fly.visible).toBe(n === 4)
      expect(bed.visible).toBe(n === 4)
    }
    disposeScene(site.root)
  })

  it('keeps the installed stake and lower cord tip fixed while the pole sways', () => {
    const { pitch, orange, root } = campsite()
    pitch(1, 0)
    const cord = orange.children.find((o) => o.name === 'Guy line' && o.visible)!
    const tip = (end: number) => new T.Vector3(0, end, 0).applyMatrix4(cord.matrix)
    const stake = tip(-0.5),
      pole = tip(0.5)
    pitch(1, 0.33)
    expect(tip(-0.5).distanceTo(stake)).toBeLessThan(1e-6)
    expect(tip(0.5).distanceTo(pole)).toBeGreaterThan(0.01)
    disposeScene(root)
  })

  it('pivots around the hands, settles without a jump and leaves Ed’s tent clear of stakes', () => {
    const { replay, orange, green, root } = campsite()
    const body = orange.getObjectByName('Inner, tub and poles')!
    const grip = new T.Vector3(1.294, 0.182, 0.6)
    for (const t of [1722, 1725, 1728]) {
      replay('epoxy', t)
      const corner = body.localToWorld(new T.Vector3(1, 0.019, 1.065))
      expect(corner.distanceTo(grip)).toBeLessThan(1e-6)
    }
    replay('epoxy', 1728.999)
    const roof = body.localToWorld(new T.Vector3(0, 1.2, 0))
    replay('epoxy', 1729)
    expect(body.localToWorld(new T.Vector3(0, 1.2, 0)).distanceTo(roof)).toBeLessThan(0.005)
    replay('playa', 1242)
    for (const peg of orange.children.filter((o) => o.name === 'Stake')) {
      const p = green.worldToLocal(new T.Box3().setFromObject(peg, true).getCenter(new T.Vector3()))
      expect(Math.abs(p.x) > 1.14 || Math.abs(p.z) > 1.59).toBe(true)
    }
    disposeScene(root)
  })

  it('puts out the wood fire after supper, even when seeking back', () => {
    const { update, flames, root, object } = campsite()
    for (const time of [390, 397, 388]) {
      update('spam', 4, stakeOrder(indexOf('spam')), time < 396, 0, time, true)
      expect(flames.visible).toBe(time < 396)
      expect(object('Fried slices').visible).toBe(time < 396)
    }
    disposeScene(root)
  })

  it('follows the active outfit when seeking between the solo and snow camps', () => {
    const root = new T.Group()
    const red = mower(root, false)
    const site = campSetup(root, red.root)
    const lamp = site.camp.getObjectByName('Headlamp')!
    site.camp.position.set(-3.61, 0, -10)
    for (const time of [1422, 642, 1422]) {
      const solo = time === 1422
      const id = solo ? 'rice' : 'frozen'
      const index = indexOf(id)
      const outfit = michaelStyle(index, time)
      placeMower(red, solo ? 'beatty' : 'summit', 10, 0, 0, 0, outfit, false)
      kneelAtCamp(red.parts, site.camp, 4, time)
      site.update(id, 4, stakeOrder(index), false, time, time, true)
      root.updateMatrixWorld(true)
      expect(lamp.visible).toBe(true)
      const head = red.parts[outfit].head
      expect(lamp.getWorldPosition(new T.Vector3()).distanceTo(head.getWorldPosition(new T.Vector3()))).toBeLessThan(
        1e-6,
      )
    }
    disposeScene(root)
  })

  it('follows the mower at breakfast, resets on the salt flat and keeps the last chili off a fire', () => {
    const { replay, object, mower, root, camp, flames, head } = campsite()
    mower.position.set(4, 1, -32)
    mower.rotation.y = 0.3
    camp.position.set(1, 1, -32)
    const stove = object('Canister stove')
    const position = () => stove.getWorldPosition(new T.Vector3())
    replay('rice', 1422)
    expect(object('Headlamp').visible).toBe(true)
    replay('rice', 1446)
    expect(object('Headlamp').visible).toBe(false)
    const offset = position()
    mower.position.x += 2
    replay('rice', 1447)
    expect(position().x - offset.x).toBeCloseTo(2)
    replay('playa', 1242)
    expect(position().y).toBeCloseTo(camp.position.y)
    expect(object('Steam').visible).toBe(true)
    replay('frozen', 642)
    expect(flames.visible).toBe(true)
    expect(object('Deep pot').visible).toBe(true)
    const lamp = object('Headlamp')
    expect(lamp.visible).toBe(true)
    expect(lamp.getWorldPosition(new T.Vector3()).distanceTo(head.getWorldPosition(new T.Vector3()))).toBeLessThan(1e-6)
    replay('glow', 2196)
    expect(flames.visible).toBe(false)
    expect(lamp.visible).toBe(false)
    expect(object('Cooking slab').visible).toBe(true)
    expect(object('Steam').visible).toBe(false)
    expect(object('Tinned dinner').visible).toBe(true)
    disposeScene(root)
  })

  it('decodes each licensed part into finite indexed geometry for both renderers', () => {
    for (const name of Object.keys(gear) as (keyof typeof gear)[]) {
      const g = equipment(name, [0x323439, 0x444444, 0xeeeeee, 0x0])
      const geometry = g.geometry()
      expect(g.i.length).toBeGreaterThan(0)
      expect(g.i.length % 3).toBe(0)
      expect(Math.max(...g.i)).toBeLessThan(g.p.length / 3)
      for (const attribute of ['position', 'normal', 'color']) {
        const a = geometry.getAttribute(attribute)
        expect(a.count).toBe(g.p.length / 3)
        expect(a.array.every(Number.isFinite)).toBe(true)
      }
      geometry.dispose()
    }
  })
})
