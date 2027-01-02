/**
 * The lockers of `locker-banks.json` for the first-person view, with doors where the map has one plain block for each
 * bank. The sheets give a bank's place and its numbers. Two doors over each other are assumed: with those, 24 of the 27
 * banks have doors of twelve inches. A photograph shows those of the Library, which are teal. None shows the ones by the
 * lecture theatres of Building 07, so they keep the map's own colours. No DOM, no map.
 */
import { lockerFaces, type LockerBank } from '@/lib/lockers/lockers'
import { hallSpots } from '../hallSpots'
import materials from '../indoor-materials.json'
import banks from '../locker-banks.json'
import type { Storey } from '../mapFloors'
import { drawingColours } from '../presentation'
import type { Collector } from './indoorFaces'

/** As deep as the map draws them. */
const DEPTH = 0.3
const plain = (hex: string) => ({
  row: 0,
  rgb: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number],
})
const mapped = {
  door: plain(drawingColours.lockers),
  case: plain(drawingColours.lockerSide),
  latch: plain(drawingColours.lockerSide),
}
const teal = materials.materials['teal-locker']
const library = { door: plain(teal.light), case: plain(teal.dark), latch: plain(teal.dark) }

/** The banks of a floor on the drawing's plan, with their doors to the hallway that directions end in. */
export const lockersOn = (floor: Storey) =>
  banks.flatMap(({ floor: own, building, range, a, b }): (Omit<LockerBank, 'foot'> & { building: string })[] => {
    const spot = own === floor && hallSpots.find(({ place }) => place === `Lockers ${range}`)
    if (!spot) return []
    const [from, to] = range.split('–').map(Number)
    return [
      { building, line: [a, b], on: 'middle', toward: spot.at, across: (to - from + 1) / 2, tiers: 2, depth: DEPTH },
    ]
  })

/** Puts them on the slab under them. */
export function addLockers(faces: Collector, floor: Storey, slabAt: (x: number, z: number) => number) {
  for (const bank of lockersOn(floor)) {
    const [[ax, az], [bx, bz]] = bank.line
    const foot = slabAt((ax + bx) / 2, (az + bz) / 2)
    if (Number.isNaN(foot)) continue
    const looks = bank.building === '05' ? library : mapped
    for (const { part, corners } of lockerFaces({ ...bank, foot }, true))
      faces.put(
        'halls',
        corners.map(([x, z, up]) => [x, up, z] as const),
        looks[part],
      )
  }
}
