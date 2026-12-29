/** The closed buildings: their shells out of the drawings, with their ways in and what `outside/` adds. No DOM, no map. */
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import type { DressedShell } from './buildingMaterials'
import buried from './buried-walls.json'
import exteriorUrl from './campus-exterior.bin?url&inline'
import { withTerrace } from './diningTerrace'
import { doorGroup, lookOf } from './doorShapes'
import exteriorPiers from './exterior-walls.json?raw'
import { wallDoors, type WallDoor } from './exteriorDoors'
import { hideWalls, plainShell, rootedWalls, storeyWalls, wallLedges } from './exteriorShell'
import { leavesOnGround } from './groundDoors'
import labUrl from './lab-exterior.bin?url&inline'
import { withLawn } from './labLawn'
import { withLoadingBay } from './loadingBay'
import type { Outline } from './campus'
import type { Venue } from './mapFloors'
import { withOutside } from './outside'
import { outsideOf } from './outsideGroups'
import raisedWalls from './raised-walls.json'
import type { Shell } from './shellFaces'
import sportUrl from './sport-exterior.bin?url&inline'
import storeys from './wall-storeys.json'
import type { Walking } from './walking'
import { dataUrlBytes } from '@/lib/bytes'

// The Revit and CAD shells use the same compact drawing.
// Decode once with the map chunk to avoid a second request when zooming out.
const decodeShell = (url: string) => decodeOpenIndoorDrawing(gunzipSync(dataUrlBytes(url)))
const exterior = withLawn(hideWalls(plainShell(decodeShell(exteriorUrl), JSON.parse(exteriorPiers)), buried))
/** The closed buildings. The floors keep the walls as drawn, which end at their own slabs. */
const walled = wallLedges(storeyWalls(exterior, storeys), storeys)
const whole = withTerrace(withLoadingBay(walled))
const coloured = rootedWalls(leavesOnGround(whole))
const sport = decodeShell(sportUrl)
const forestry = decodeShell(labUrl)
export const campusShells = { main: exterior, '11': forestry, '14': sport }
export type Materials = typeof import('./buildingMaterials')
interface Closed {
  doors: string
  /** In the drawing's own colours, worked out the first time that they are asked for: with materials nobody may. */
  readonly simple: Record<Venue, ReturnType<typeof withOutside>>
  /** In their real materials, worked out the first time that they are asked for. */
  real?: Record<Venue | 'raised', DressedShell>
}
let latest: Closed | undefined
/** The closed buildings with their ways in, and with what `outside/` adds to them and takes away. They are kept until
 * a door changes. */
export function closedWith(doors: string, materials?: Materials) {
  const list = JSON.parse(doors) as WallDoor[]
  const groups = list.map(doorGroup)
  // For someone inside, the model's own doors stay on their floor too.
  const main = list.some(({ inside }) => inside) ? rootedWalls(whole) : coloured
  const all = (look: 'simple' | 'real') => {
    const dress = (venue: Venue, shell: Shell) =>
      withOutside(shell, [...outsideOf(venue), ...groups.filter(({ on }) => on === venue)], look)
    return { main: dress('main', main), '11': dress('11', forestry), '14': dress('14', sport) }
  }
  if (latest?.doors !== doors) {
    let simple: Closed['simple'] | undefined
    latest = {
      doors,
      get simple() {
        return (simple ??= all('simple'))
      },
    }
  }
  if (materials && !latest.real) {
    const { dressShell, raisedOutline } = materials
    const { main, '11': lab, '14': centre } = all('real')
    latest.real = {
      main: dressShell(main, 'main'),
      '11': dressShell(lab, '11'),
      '14': dressShell(centre, '14'),
      raised: dressShell(raisedOutline(raisedWalls), 'main'),
    }
  }
  return latest
}

/** The doors in the outside walls, as `closedWith` takes them: the same text for as long as none of them changes. */
const known = new WeakMap<Walking, string>()
export function closedDoors(network: Walking) {
  const own = known.get(network) ?? JSON.stringify(wallDoors(network, campusShells).doors)
  known.set(network, own)
  return own
}

/** How far the ground at a door is really over the floor behind it, as the drawings have the two. */
export const doorStep = (door: WallDoor) => door.lift + (lookOf(door).up ?? 0)
/** The same doors for someone inside, on the floors that they lead to. The outdoors comes to them (`walk/outdoorsDrop.ts`). */
export const floorDoors = (network: Walking) =>
  JSON.stringify(
    (JSON.parse(closedDoors(network)) as WallDoor[]).map((door): WallDoor => ({ ...door, lift: 0, inside: true })),
  )

/** The closed exterior, with the name of what each corner is made of where the look has materials. */
export type ClosedFaces = Pick<Outline, 'positions' | 'colors' | 'indices'> & { material?: (index: number) => string }

/** A building from outside, for the walk through its rooms. */
export function closedFaces(doors: string, materials?: Materials, venue: Venue = 'main'): ClosedFaces {
  const closed = closedWith(doors, materials)
  const own = materials && closed.real?.[venue]
  if (!own) return closed.simple[venue]
  return { ...own, material: (corner) => materials.materialAt(own, corner) }
}
