import type { DrylandBank } from '@/lib/trees/dryland'
import type { Habitat } from '../core/habitat'
import { approachFurniture } from './approach'
import { paintHabitat } from './plants'
import * as T from 'three'
import { mountains } from './terrain/ranges'
import { ground } from '../core/trail'
import { corridor } from './terrain/corridor'
import { groundDetail } from './terrain/grain'
import { mix, type Location } from '../core/route'
import type { Elevations } from '../relief'
import { Shapes, type Point } from './shapes'

export type Stage = Location['stage']

export type Contacts = { red: T.Vector4; ed: T.Vector4 }

export function landscape(
  root: T.Group,
  stage: Stage,
  relief: Elevations | null,
  contacts: Contacts,
  bank: DrylandBank | null,
  habitat: Habitat,
) {
  const { land, size } = stage
  const mineral = groundDetail()
  // The same rendered triangles seat the ranges, stems and wheels. Far
  // from the tyres these can be several metres below the analytic ground.
  const trees = corridor(root, stage, contacts, mineral, (height) => {
    mountains(root, stage, relief, mineral, height)
    return bank ? paintHabitat(root, stage, bank, habitat, height) : undefined
  })
  if (habitat.groundEV) {
    const surface = root.getObjectByName('Dirt and tyre tracks')
    if (surface instanceof T.Mesh) {
      const colors = surface.geometry.attributes.color.array
      const gain = 2 ** habitat.groundEV
      for (let j = 0; j < colors.length; j++) colors[j] *= gain
    }
  }
  if (land === 'basin' || land === 'scrub' || land === 'crystal' || land === 'mine' || land === 'ghost') {
    const poles = new Shapes()
    let last: Point | undefined
    for (let s = -24; s < size + 170; s += 46) {
      const x = land === 'basin' ? 14 : -16
      const y = ground(land, x, s)
      const top: Point = [x, y + 6, -s]
      poles.rod(0x64452f, [x, y - 0.5, -s], top, 0.103, 'taper')
      poles.block(0x61472f, [x, y + 5.65, -s], [2.4, 0.12, 0.125])
      for (const side of [-1, 0, 1]) {
        poles.rod(0x3c3837, [x + side, y + 5.64, -s], [x + side, y + 5.99, -s], 0.057)
        if (last) {
          for (let j = 0; j < 6; j++) {
            const point = (q: number): Point => [
              x + side,
              mix(last![1], top[1], q) - 0.59 * Math.sin(q * Math.PI),
              mix(last![2], top[2], q),
            ]
            poles.rod(0x312e29, point(j / 6), point((j + 1) / 6), 0.019)
          }
        }
      }
      last = top
    }
    poles.mesh('Power line', root, new T.MeshStandardMaterial({ vertexColors: true }))
  }
  if (land === 'vegas') approachFurniture(root)
  return trees
}
