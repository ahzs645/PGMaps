import type { CustomLayerInterface, Map as MapGL } from 'maplibre-gl'
import { exteriorWalls, terrainOffset, venueOf, type DisplayFloor } from './mapFloors'
import type { Outline } from './campus'
import { behindBuildings } from './behindBuildings'
import { floorMesh, type FloorProjection } from './floorMesh'
import { gateMotion } from '@/lib/foldingGate/foldingGate'
import type { Theatre } from './hallFrames'
import type { FloorSurround } from './floorSurround'

const FADE = 220

/**
 * Keeps a source's lines before everything drawn in 3D. The floors clear the depth of what is under them, so a line
 * drawn after one shows the sides of the terrain's tiles too, as long streaks down the screen.
 */
export function keepOnGround(map: MapGL, source: string) {
  const lower = () => {
    const order = map.getLayersOrder()
    const first = order.findIndex((id) => map.getLayer(id)?.type === 'custom')
    if (first < 0) return
    for (const id of order.slice(first)) if (map.getLayer(id)?.source === source) map.moveLayer(id, order[first])
  }
  lower()
  map.on('styledata', lower)
  return () => {
    map.off('styledata', lower)
  }
}

/**
 * Keeps the main building's floor drawn after the outdoor paths. Floor 2 holds the depth of the raised deck round
 * it, so a path drawn later disappears there, and adding any line moves all of them to the top. The other venues'
 * floors have no deck.
 */
export function keepPathsOnDeck(map: MapGL) {
  const raise = () => {
    const order = map.getLayersOrder()
    const line = Math.max(...order.map((id, i) => (id.startsWith('line-layer-') ? i : 0)))
    for (const id of order.slice(0, line)) if (id.startsWith('unbc-floor-main-')) map.moveLayer(id)
  }
  raise()
  map.on('styledata', raise)
  return () => {
    map.off('styledata', raise)
  }
}

type Terrain = NonNullable<MapGL['terrain']>
/** Those whose tiles have no sides for the rest of the frame. */
const sideless = new WeakSet<Terrain>()
const watched = new WeakSet<Terrain>()

/**
 * Leaves the sides off the terrain's tiles until the frame is done. MapLibre hangs a side from every edge of a tile
 * to cover the gaps between them, hidden by the ground in front. Once a floor has cleared the depth nothing hides
 * them, and every line drawn after it that crosses an edge runs down the side as a long streak. The ground is drawn
 * by then, so its gaps stay covered.
 */
export function dropTileSides(map: Pick<MapGL, 'terrain' | 'once'>) {
  const { terrain } = map
  if (!terrain || sideless.has(terrain)) return
  if (!watched.has(terrain)) {
    watched.add(terrain)
    const length = terrain.getSkirtLength.bind(terrain)
    terrain.getSkirtLength = (zoom) => (sideless.has(terrain) ? 0 : length(zoom))
  }
  sideless.add(terrain)
  void map.once('render', () => sideless.delete(terrain))
}

/** A change of direction continues from the visible fraction, even mid-gesture. */
export function floorFade(now = () => performance.now()) {
  let from = 0
  let target = 0
  let start = 0
  const opacity = () => {
    if (from === target) return target
    const elapsed = (now() - start) / FADE
    const value = target ? Math.min(1, from + elapsed) : Math.max(0, from - elapsed)
    if (value === target) from = target
    return value
  }
  return {
    opacity,
    settled: () => opacity() === target,
    setShown(shown: boolean) {
      if (target === Number(shown)) return
      from = opacity()
      target = Number(shown)
      start = now()
    },
  }
}

/**
 * Whether the floor before this one can go. It reaches past the new floor in places, so it stays until the new one is
 * opaque and then fades as well. Fading both at once would show the ground through them.
 */
export function floorReplaced(
  next: Pick<ReturnType<typeof floorFade>, 'settled'>,
  before: Pick<ReturnType<typeof floorFade>, 'settled' | 'setShown'>,
) {
  if (!next.settled()) return false
  before.setShown(false)
  return before.settled()
}

export interface FloorLayer extends CustomLayerInterface, FloorProjection {
  setTheatre: (theatre: Theatre) => void
  /** Has the folding gates open or shut, on their way there or at once. */
  setGates: (open: boolean, soon: boolean) => void
  setShown: (shown: boolean) => void
  /** How solid it is once it is there, from 0 to 1. `opacity` does not count it. */
  setStrength: (strength: number) => void
  /** The fraction on screen, from 0 to 1. */
  opacity: () => number
  /** Whether the transition has finished in either direction. */
  settled: () => boolean
}

/**
 * One floor, drawn over everything already on the map. The ground round the building is higher than
 * some floors and the map's own surface would otherwise cover them, so the floor starts from a clear
 * depth buffer. In a tilted view the perimeter below the cut still hides lower flights. `standing`
 * gives what stands outdoors beside the rooms, which the floor would otherwise paint over, `whole`
 * the buildings without this floor, `around` the ground beside it, and `hides` what is on the map and in front of some of
 * `standing`.
 */
export function floorLayer(
  id: string,
  scene: DisplayFloor,
  shell: Outline,
  standing?: () => Float32Array | undefined,
  whole?: () => Float32Array | undefined,
  around?: () => FloorSurround | undefined,
  hides?: () => Float32Array | undefined,
  walls = exteriorWalls(shell, scene.frame, scene.storey, scene),
): FloorLayer {
  const venue = venueOf(scene.storey)
  let map: MapGL | undefined
  const fade = floorFade()
  let theatre: Theatre = 'flat'
  const gates = gateMotion()
  let strength = 1
  const focus = (map: MapGL) => {
    const { lng, lat } = map.getCenter()
    return { at: scene.frame.locate([lng, lat], 0), zoom: map.getZoom() }
  }
  const mesh = floorMesh(scene, () => map!.getCanvas(), walls)
  let covered: { from: Float32Array; hides: ReturnType<typeof behindBuildings> } | undefined
  const behind = (at: readonly number[]) => {
    const from = whole?.()
    const eye = from?.length && mesh.eye()
    if (!from || !eye) return false
    if (covered?.from !== from) covered = { from, hides: behindBuildings(from, scene.frame.metre) }
    return covered.hides(at, eye)
  }
  return {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(owner, context) {
      map = owner
      mesh.upload(context as WebGL2RenderingContext)
    },
    render(context, args) {
      const alpha = fade.opacity() * strength
      const time = performance.now()
      if (!fade.settled() || gates.moving(time)) map?.triggerRepaint()
      const projection = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix
      if (!map || !alpha || !projection) return
      mesh.draw(
        context as WebGL2RenderingContext,
        projection,
        terrainOffset(venue, map.getCenterElevation()),
        alpha,
        { theatre, gates: gates.now(time) },
        map.getPitch() > 0,
        standing?.(),
        scene.look?.halls && focus(map),
        whole?.(),
        around?.(),
        hides?.(),
      )
      dropTileSides(map)
    },
    onRemove(_map, context) {
      mesh.dispose(context as WebGL2RenderingContext)
      map = undefined
    },
    project: mesh.project,
    room(x, y) {
      const id = mesh.room(x, y)
      const height = id === undefined ? undefined : scene.rooms.get(id)?.height
      const at = height !== undefined && mesh.under(x, y, height)
      return at && behind([...at, height]) ? undefined : id
    },
    behind,
    setTheatre(next) {
      theatre = next
      map?.triggerRepaint()
    },
    setGates(open, soon) {
      gates.toward(open ? 1 : 0, performance.now(), soon)
      map?.triggerRepaint()
    },
    setShown(shown) {
      fade.setShown(shown)
      map?.triggerRepaint()
    },
    setStrength(next) {
      if (strength === next) return
      strength = next
      map?.triggerRepaint()
    },
    opacity: fade.opacity,
    settled: fade.settled,
  }
}
