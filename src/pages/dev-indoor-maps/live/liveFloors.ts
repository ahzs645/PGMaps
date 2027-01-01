/**
 * Several floors of one building in one MapLibre layer, on the ground one at a time or apart above each other.
 * It draws with the campus map's own renderer (`floorMesh`), which gives each floor its own height: lifting a floor
 * moves its drawing, its picking and everything placed on it together.
 */
import type { CustomLayerInterface, Map as MapGL } from 'maplibre-gl'
import { floorFade } from '../floorLayer'
import { floorMesh } from '../floorMesh'
import { isOver } from './floorsOnly'
import { storeyElevation, type FloorScene, type Storey } from '../mapFloors'
import type { LiveBuilding } from './buildings'

const SPREAD = 650

type Point = [number, number]
interface Drawn {
  scene: FloorScene
  mesh: ReturnType<typeof floorMesh>
  fade: ReturnType<typeof floorFade>
  fill?: Float32Array
  uploaded?: boolean
}

interface LiveFloors extends CustomLayerInterface {
  setScene(scene: FloorScene): void
  /** Fills over the rooms, as `roomFill` makes them. */
  setFill(floor: Storey, fill: Float32Array | undefined): void
  show(floor: Storey, apart: boolean, still?: boolean): void
  /** The floors that can be seen, lowest first. */
  visible(): { floor: Storey; scene: FloorScene }[]
  project(floor: Storey, at: readonly number[], width: number, height: number): Point | null
  room(floor: Storey, x: number, y: number): string | undefined
  /** Whether a floor above this one is in front of a point of the canvas, while they are apart. */
  covered(floor: Storey, x: number, y: number): boolean
  /** Whether a floor or a camera move of its own is still under way. */
  moving(): boolean
}

export function liveFloors(id: string, { floors, start, gap }: LiveBuilding): LiveFloors {
  let map: MapGL | undefined
  let gl: WebGL2RenderingContext | undefined
  const drawn = new Map<Storey, Drawn>()
  let chosen: Storey = start
  let apart = false
  let from = 0
  let since = -Infinity
  const eased = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
  const spread = () => {
    const t = Math.min(1, (performance.now() - since) / SPREAD)
    return from + (Number(apart) - from) * eased(t)
  }
  const spreading = () => performance.now() - since < SPREAD
  // Apart, the middle floor is on the ground, so the camera looks at the middle of the stack.
  const lift = (floor: Storey) =>
    -storeyElevation(floor) + 0.2 + gap * spread() * (floors.indexOf(floor) - (floors.length - 1) / 2)
  const wanted = (floor: Storey) => apart || floor === chosen || (spreading() && from > 0)
  const list = () => floors.flatMap((floor) => (drawn.has(floor) ? [{ floor, ...drawn.get(floor)! }] : []))
  const moving = () => spreading() || list().some(({ fade }) => !fade.settled())
  const upload = (floor: Drawn) => {
    if (!gl || floor.uploaded) return
    floor.mesh.upload(gl)
    floor.uploaded = true
  }
  return {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(owner, context) {
      map = owner
      gl = context as WebGL2RenderingContext
      for (const floor of drawn.values()) upload(floor)
    },
    onRemove() {
      if (gl)
        for (const floor of drawn.values()) {
          floor.mesh.dispose(gl)
          floor.uploaded = false
        }
      map = gl = undefined
    },
    render(context, args) {
      const projection = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix
      if (!map || !projection) return
      const all = list()
      const ready = all.filter(({ floor }) => wanted(floor))
      for (const { fade } of ready) fade.setShown(true)
      // The last floor stays under the next one until that is solid, as on the campus map.
      const solid = ready.length > 0 && ready.every(({ fade }) => fade.settled())
      if (solid) for (const { floor, fade } of all) if (!wanted(floor)) fade.setShown(false)
      const order = all.filter(({ fade }) => fade.opacity() > 0)
      // On the ground they share one place, so the chosen one goes last. Apart, the higher one is in front.
      if (!spread()) order.sort((a, b) => Number(a.floor === chosen) - Number(b.floor === chosen))
      for (const { floor, mesh, fade, fill } of order)
        mesh.draw(
          context as WebGL2RenderingContext,
          projection,
          lift(floor),
          fade.opacity(),
          { theatre: 'flat', gates: 1 },
          map.getPitch() > 0,
          fill,
        )
      if (moving()) map.triggerRepaint()
    },
    setScene(scene) {
      const floor = scene.storey as Storey
      const last = drawn.get(floor)
      if (last?.scene === scene) return
      const next: Drawn = {
        scene,
        mesh: floorMesh(scene, () => map!.getCanvas()),
        fade: last?.fade ?? floorFade(),
        fill: last?.fill,
      }
      if (last && gl) last.mesh.dispose(gl)
      drawn.set(floor, next)
      upload(next)
      map?.triggerRepaint()
    },
    setFill(floor, fill) {
      const now = drawn.get(floor)
      if (!now || now.fill === fill) return
      now.fill = fill
      map?.triggerRepaint()
    },
    show(floor, together, still = false) {
      chosen = floor
      if (together !== apart) {
        from = spread()
        apart = together
        since = still ? -Infinity : performance.now()
      }
      map?.triggerRepaint()
    },
    visible: () =>
      list()
        .filter(({ floor, fade }) => fade.opacity() > 0.5 && wanted(floor))
        .map(({ floor, scene }) => ({ floor, scene })),
    project: (floor, at, width, height) => drawn.get(floor)?.mesh.project(at, width, height) ?? null,
    room: (floor, x, y) => drawn.get(floor)?.mesh.room(x, y),
    covered(floor, x, y) {
      if (!apart) return false
      return floors.slice(floors.indexOf(floor) + 1).some((higher) => {
        const over = drawn.get(higher)
        const at = over?.mesh.under(x, y, storeyElevation(higher) * over.scene.frame.metre)
        return !!at && isOver(over!.scene, at[0], at[1])
      })
    },
    moving,
  }
}
