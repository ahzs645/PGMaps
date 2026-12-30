import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import type { Map as MapGL } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { groundChanges } from '@pgmaps/geo-toolkit/map/map-ground'
import { useMap } from '@/components/ui/map'
import { MapTerrain } from '@/components/ui/map-layers'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import labSlab from './lab-slab.json'
import { sceneLayer, type SurfacePattern } from '@/lib/geo/sceneLayers'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { runCooperatively, runToCompletion } from '../dev-forestry-roads/cooperative'
import type { FittedTransformation } from '../dev-georeference/transforms'
import { campusShells, closedDoors, closedWith, type Materials } from './closedBuildings'
import { BURIED } from './courtyard'
import { inParts, plainSlab, shellUnder, standingWhole, type PartedShell } from './buildingParts'
import { onDeck } from './benches'
import { standingPlaces, standingVertices } from './outdoorPieces'
import type { CampusHistory, CampusThen } from './campusHistory'
import type { CampusSite } from './campusSite'
import { shellOwners, withoutBuildings } from './shellOwners'
import type { FloorPicker, WholeBuildings } from './FloorLayers'
import {
  deckElevation,
  exteriorCut,
  fallbackGround,
  raisedWallVertices,
  venueOf,
  shellGround,
  shellVertices,
  storeyElevation,
  terrainOffset,
  venueFrame,
  type DisplayStorey,
  type Frame,
  type Venue,
} from './mapFloors'
import raisedWalls from './raised-walls.json'
import { lngLat } from './mercator'
import standingGrounds from './standing-grounds.json'
import { SPORT_SKIRT } from './sportCentre'
import { groundBeside, likelyGround } from './standingGround'
import { LOWEST_ROAD, raiseCreekNames } from './creekNames'
import { groundSlack, thingDrawer, type StandingThing } from './standing'
import { pathCeiling } from './outdoorVisibility'
import { deckLayers, doorStrip, walkLayer, type DeckWalk, type DoorWalk } from './deckWalk'
import { emptyShell, withOutside } from './outside'
import { inSeason, outsideOf, seasonalGroups } from './outsideGroups'
import { buildingLookAtom, useBuildingMaterials, useMaterialsComing } from './state/buildingLook'
import { CAMPUS_DEM, openGround, standingHeight } from './groundGrade'
import type { CampusMark } from './campusMarks'
import { CURBS_FROM, useCurbs } from './useCurbs'
import type { Walking, XY } from './walking'

/** The side of the ground's textures while a phone's or tablet's map moves, a quarter of the full 21 MB each. */
const MOVING_TEXTURE = 1024

/**
 * Keep Mapterhorn terrain for placement even when drawings hide its relief shading.
 * Shadows from the smoothed ground can resemble walls through a cutaway.
 * `open` is whether Floor 1 is, whose rooms are lower than the ground under the closed buildings.
 */
export function CampusGround({ shaded, dark, open }: { shaded: boolean; dark: boolean; open: boolean }) {
  const { map, isLoaded } = useMap()
  const touch = useMediaQuery('(pointer: coarse)')
  useEffect(() => {
    if (map && isLoaded) raiseCreekNames(map)
  }, [map, isLoaded])
  useEffect(() => {
    // After the ground's own effects, which start it closed again for another style or for the dark.
    if (map && isLoaded) return openGround(map, open)
  }, [map, isLoaded, dark, open])
  return (
    <MapTerrain
      id="unbc-ground"
      dem={CAMPUS_DEM}
      terrain
      // The dark basemap has its first name over the roads, which is where the relief goes without this.
      beforeId={dark ? undefined : LOWEST_ROAD}
      movingTextureSize={touch ? MOVING_TEXTURE : undefined}
      hillshade={shaded}
      hillshadeIntensity={dark ? 0.35 : 0.3}
      hillshadeShadowColor={dark ? '#000000' : '#3d4a44'}
    />
  )
}

// Protomaps draws separate buildings for 03, 05, 06, 04, 08, 09, 10, 11 and 14.
// They protrude past the aligned walls and show through missing storeys
// (notably Floor 1 at 06). Keep neighbouring buildings on the basemap.
const modelFootprints = [
  35184413387655, 35184413387654, 35184413387659, 35184413387660, 35184413387661, 35184413387662, 35184413387664,
  35184413387652, 35184413387643,
]
const none: ReadonlySet<string> = new Set()
const nothing: readonly StandingThing[] = []
/** The same set for as long as it holds the same. */
function useSame(set?: ReadonlySet<string>) {
  const key = set && JSON.stringify([...set])
  return useMemo(() => (key === undefined ? undefined : new Set<string>(JSON.parse(key))), [key])
}
/** The basemap's own shapes of the other buildings, by number. */
const cityFootprints: Record<string, number[]> = {
  // With the shed and the container behind it.
  '11': [35185043059583, 35185043059584],
  '12': [35184413387676],
  '16': [35184413387651],
  '17': [35184413387650],
  '18': [35184458183219],
  '19': [35185435449315],
}
function useModelFootprints(left: ReadonlySet<string> = none) {
  const { map, isLoaded } = useMap()
  const hidden = JSON.stringify([
    ...modelFootprints,
    ...outsideOf('site').flatMap(({ footprints = [] }) => footprints),
    ...Object.entries(cityFootprints).flatMap(([id, shapes]) => (left.has(id) ? shapes : [])),
  ])
  useEffect(() => {
    if (!map || !isLoaded) return
    const restore: (() => void)[] = []
    for (const id of ['building', 'building-top']) {
      const layer = map.getLayer(id)
      if (!layer || layer.source !== 'protomaps') continue
      const filter = map.getFilter(id)
      const original = (filter ?? true) as ExpressionSpecification | boolean
      map.setFilter(id, ['all', original, ['!', ['in', ['id'], ['literal', JSON.parse(hidden)]]]])
      restore.push(() => {
        if (map.getLayer(id)?.source === 'protomaps') map.setFilter(id, filter ?? null)
      })
    }
    return () => restore.forEach((reset) => reset())
  }, [map, isLoaded, hidden])
}

/** Draw immediately with the local estimate. Take one complete reading per alignment,
 * then keep it across zooms even when the terrain tiles change resolution or leave view. */
function useShellGround(frame: Frame) {
  const { map, isLoaded } = useMap()
  const [sample, setSample] = useState<{ frame: Frame; ground: NonNullable<ReturnType<typeof shellGround>> }>()
  useEffect(() => {
    if (!map || !isLoaded || sample?.frame === frame) return
    const read = () => {
      if (map.isMoving() || !map.getTerrain()) return
      const ground = shellGround(campusShells.main, frame, (at) => standingHeight(map, at) ?? null)
      if (ground) {
        map.off('idle', read)
        setSample({ frame, ground })
      }
    }
    map.on('idle', read)
    read()
    return () => {
      map.off('idle', read)
    }
  }, [map, isLoaded, frame, sample])
  return sample?.frame === frame ? sample.ground : undefined
}

const COURTYARD = 'unbc-courtyard'
/** The buildings joined in the main drawing, from the first to open. */
const joined = ['03', '04', '05', '06', '07', '08', '09', '10']

const OTHERS = 'unbc-other-buildings'

/** The buildings that no drawing has, each standing on the ground: the power plant, the residences and so on. */
function useOthers(
  frame: Frame,
  dark: boolean,
  strength: ReadonlyRef<number>,
  onWhole: OnWhole,
  materials?: Materials,
  left?: ReadonlySet<string>,
  /** The small ones that were not there yet, by id. */
  pieces?: ReadonlySet<string>,
) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const month = new Date().getMonth() + 1
    const groups = [...outsideOf('site'), ...seasonalGroups.filter(({ months }) => inSeason(months!, month))].filter(
      ({ id, building }) => !left?.has(building) && !pieces?.has(id),
    )
    if (!groups.length) return
    const plain = withOutside(emptyShell(), groups, materials ? 'real' : 'simple')
    const real = materials?.dressShell(plain, 'main')
    const vertices = shellVertices(real ?? plain, frame, dark)
    const layer = sceneLayer(OTHERS, lngLat(frame.origin), vertices, 0, {
      opacity: () => strength.current ?? 1,
      offsetMetres: () => terrainOffset('main', map.getCenterElevation()),
      verticalUnit: frame.metre,
      surface: real && materials?.paintMaterials(vertices, real, dark, 0),
      slopeBias: true,
    })
    // After the exteriors, as the lights are. Those replace the terrain's depth, and would draw over a chimney in front.
    map.addLayer(layer, aboveExterior(map))
    onWhole({ apart: vertices })
    return () => {
      onWhole({ apart: undefined })
      if (map.getLayer(OTHERS)) map.removeLayer(OTHERS)
    }
  }, [map, isLoaded, frame, dark, strength, onWhole, materials, left, pieces])
}

const SIGNS_AND_FENCES = 'unbc-signs-and-fences'
const TREES = 'unbc-trees'
const CURBS = 'unbc-curbs'

/** The first layer an exterior has to stay under: the lights in front of it, or a floor. */
const aboveExterior = (map: MapGL) =>
  map
    .getLayersOrder()
    .find(
      (key) =>
        key === OTHERS ||
        key === COURTYARD ||
        key === SIGNS_AND_FENCES ||
        key === TREES ||
        key === CURBS ||
        key.startsWith('unbc-floor-'),
    )

/** What stands outdoors as a layer of its own, over the exteriors and under the floors. */
function addStanding(map: MapGL, id: string, frame: Frame, vertices: Float32Array, from = 15.7) {
  if (map.getLayer(id)) map.removeLayer(id)
  if (!vertices.length) return
  const layer = sceneLayer(id, lngLat(frame.origin), vertices, 0, {
    // Posts thinner than a pixel only shimmer.
    opacity: () => Math.max(0, Math.min(1, (map.getZoom() - from) / 0.5)),
    offsetMetres: () => terrainOffset('main', map.getCenterElevation()),
    verticalUnit: frame.metre,
  })
  // After the shell. That replaces the terrain's depth, and would draw over a lamp in front.
  map.addLayer(
    layer,
    map.getLayersOrder().find((key) => key.startsWith('unbc-floor-')),
  )
}

/** Hands over what a layer has standing outdoors, by the layer's name, for the floors to draw too. They ask for it once
 * they need it. */
export type OnWhole = (buildings: WholeBuildings) => void
export type OnStanding = (layer: string, vertices?: () => Float32Array) => void

/** The lights, stairs, ramps and the fire circle, each standing on the ground the map draws there. A floor
 * paints over this layer, so `onStanding` lets it draw the ones in front of its rooms again. */
function useCourtyard(frame: Frame, dark: boolean, onStanding: OnStanding, left?: ReadonlySet<string>) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    let heights: number[] = []
    let next: number[] = []
    const changed = groundChanges(map)
    const update = () => {
      // Until the terrain there arrives, the survey's height.
      if (changed()) next = standingPlaces.map((at, i) => standingHeight(map, at) || heights[i] || standingGrounds[i])
      const slack = groundSlack(map.getZoom(), map.getCenter().lat)
      if (next.every((h, i) => Math.abs(h - heights[i]) < slack)) return
      heights = next
      let own: Float32Array | undefined
      const read = next
      onStanding(COURTYARD, () => (own ??= standingVertices(frame, dark, read, 0, left)))
      addStanding(map, COURTYARD, frame, standingVertices(frame, dark, next, BURIED, left))
    }
    update()
    map.on('idle', update)
    return () => {
      map.off('idle', update)
      onStanding(COURTYARD)
      if (map.getLayer(COURTYARD)) map.removeLayer(COURTYARD)
    }
  }, [map, isLoaded, frame, dark, onStanding, left])
}

/**
 * The signs, fences, flagpoles and hydrants, which an editor can change, the trees and the curbs. Each waits for the
 * ground under it to arrive.
 */
function useThings(
  id: string,
  frame: Frame,
  dark: boolean,
  things: readonly StandingThing[],
  /** Without it, a floor leaves them out where they stand in front of its rooms. */
  onStanding?: OnStanding,
  /** The zoom that they start to show at. */
  from?: number,
) {
  const { map, isLoaded } = useMap()
  /** The heights read last, by place: one that is moved does not make the rest wait again. */
  const known = useRef(new Map<string, number>())
  useEffect(() => {
    if (!map || !isLoaded || !things.length) return
    const places = things.flatMap((thing) => thing.places)
    const beside = places.map(groundBeside)
    const standing = thingDrawer(frame, dark, things, BURIED)
    const onFloor = thingDrawer(frame, dark, things, 0)
    let shown: Float32Array | undefined
    let done = false
    const keys = places.map((at) => at.join(' '))
    function* read(): Generator<void, (number | undefined)[]> {
      const next: (number | undefined)[] = []
      for (const [i, at] of places.entries()) {
        if (i % 64 === 0) yield
        const height = standingHeight(map!, at) || known.current.get(keys[i])
        if (height !== undefined) known.current.set(keys[i], height)
        next.push(done ? height : likelyGround(height, beside[i]))
      }
      return next
    }
    const draw = (next: (number | undefined)[]) => {
      const slack = groundSlack(map.getZoom(), map.getCenter().lat)
      const vertices = standing(next, slack)
      if (vertices === shown) return
      shown = vertices
      onStanding?.(id, () => onFloor(next, slack))
      addStanding(map, id, frame, vertices, from)
    }
    // There are thousands of places, so the page has turns between them. The map asks again after a move.
    let reading: AbortController | undefined
    const stop = () => reading?.abort()
    /** What was read of the ground that is still there. None after a reading that was stopped. */
    let last: { next: (number | undefined)[]; done: boolean } | undefined
    const changed = groundChanges(map)
    const update = () => {
      if (changed() || last?.done !== done) last = undefined
      if (last) return draw(last.next)
      stop()
      const { signal } = (reading = new AbortController())
      runCooperatively(read(), { signal }).then(
        (next) => {
          last = { next, done }
          draw(next)
        },
        (error: unknown) => {
          if (!signal.aborted) throw error
        },
      )
    }
    // A slow map is busy for long after the ground is there. Look now and then until it is done, and once more after
    // the last frame.
    let timer: ReturnType<typeof setTimeout> | undefined
    const early = () => {
      timer ??= setTimeout(() => {
        timer = undefined
        update()
      }, 400)
    }
    const settled = () => {
      done = true
      map.off('render', early)
      clearTimeout(timer)
      update()
    }
    map.on('render', early)
    map.on('idle', settled)
    map.on('movestart', stop)
    // At once, so that nothing is gone for a moment when one of them changes.
    draw(runToCompletion(read()))
    return () => {
      map.off('render', early)
      map.off('idle', settled)
      map.off('movestart', stop)
      clearTimeout(timer)
      stop()
      onStanding?.(id)
      if (map.getLayer(id)) map.removeLayer(id)
    }
  }, [map, isLoaded, id, frame, dark, onStanding, things, from])
}

/** Keep each exterior underneath its floor, even if the exterior finishes loading last. */
function useExterior(
  id: string,
  venue: Venue,
  mesh: {
    center: [number, number]
    vertices: Float32Array
    base?: number
    shell: (typeof campusShells)['11'] & { hidden?: number; rooms?: number; rooted?: number }
    frame: Frame
    walk?: { upperWalk: DeckWalk; dark: boolean }
    /** Walls under the part of Floor 1 that stands above the cut. */
    raised?: Float32Array
    /** A plain floor under or round an open one that is smaller than the building. */
    slab?: { of: DisplayStorey; vertices: Float32Array }
    /** Which part of the buildings each corner belongs to. */
    parts?: PartedShell
    /** The patterns of their real materials. */
    surface?: SurfacePattern
    raisedSurface?: SurfacePattern
  },
  floors: ReadonlyRef<FloorPicker>,
  walkShown?: ReadonlyRef<boolean>,
  strength?: ReadonlyRef<number>,
  shown = true,
) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !shown) return
    const opacity = () => (1 - (floors.current?.cover(venue) ?? 0) ** 2) * (strength?.current ?? 1)
    const offsetMetres = () => terrainOffset(venue, map.getCenterElevation())
    const cut = () => {
      const storey = floors.current?.storey(venue)
      if (!storey || !floors.current?.cover(venue)) return undefined
      if (map.getPitch() > 0 || storey === '2') return exteriorCut(storey, mesh.base)
      // From straight above, only what stands whole.
      return mesh.parts && 0
    }
    const layer = sceneLayer(id, mesh.center, mesh.vertices, 0, {
      opacity,
      offsetMetres,
      opaqueBelowMetres: cut,
      verticalUnit: mesh.frame.metre,
      // The DEM can run through the walk, steps and lower roofs. Keep the
      // buried wall bases outside this range so the ground still cuts them.
      // On a closed building it hides the other walls and the rooms as well, where it is higher than their floor.
      replaceTerrain: () => {
        const { common, rooms, rooted } = mesh.shell
        const storey = floors.current?.storey(venue)
        const hidden = cut() === undefined ? rooted : storey === '1' || storey === 'B' ? rooms : common
        return [hidden ?? common, mesh.vertices.length / 6]
      },
      groups: mesh.parts && {
        of: mesh.parts.groups,
        ends: mesh.parts.ends,
        kept: () => mesh.parts!.whole(floors.current?.storey(venue) ?? '1'),
        from: mesh.shell.rooted,
      },
      hidden: mesh.shell.hidden,
      surface: mesh.surface,
      slopeBias: true,
    })
    // After the exterior, whose slab at the cut is drawn over the ground and over all that came before it.
    const raised =
      mesh.raised &&
      sceneLayer('unbc-raised-walls', mesh.center, mesh.raised, 0, {
        opacity: () => Number(map.getPitch() > 0 && floors.current?.storey(venue) === '1'),
        offsetMetres,
        verticalUnit: mesh.frame.metre,
        surface: mesh.raisedSurface,
      })
    const under = mesh.slab
    const slab =
      under &&
      sceneLayer(id + '-slab', mesh.center, under.vertices, 0, {
        opacity: () => (floors.current?.storey(venue) === under.of ? floors.current.cover(venue) : 0),
        offsetMetres,
        verticalUnit: mesh.frame.metre,
        replaceTerrain: [0, under.vertices.length / 6],
      })
    const before = aboveExterior(map)
    if (slab) map.addLayer(slab, before)
    const walk =
      mesh.walk &&
      deckLayers(
        mesh.frame,
        mesh.walk.upperWalk,
        mesh.base,
        (at) => standingHeight(map, at) ?? null,
        mesh.walk.dark,
        () => {
          if (!walkShown?.current) return 0
          const storey = floors.current?.storey(venue)
          return pathCeiling(storey) >= 2 || storey === 'B' ? 1 : opacity()
        },
        offsetMetres,
      )
    if (walk) map.addLayer(walk.ground, before)
    map.addLayer(layer, before)
    if (raised) map.addLayer(raised, before)
    if (walk) map.addLayer(walk.deck, before)
    return () => {
      if (walk && map.getLayer(walk.deck.id)) map.removeLayer(walk.deck.id)
      if (walk && map.getLayer(walk.ground.id)) map.removeLayer(walk.ground.id)
      if (map.getLayer(id)) map.removeLayer(id)
      if (raised && map.getLayer(raised.id)) map.removeLayer(raised.id)
      if (slab && map.getLayer(slab.id)) map.removeLayer(slab.id)
    }
  }, [map, isLoaded, id, venue, mesh, floors, walkShown, strength, shown])
}

function facilityShell(
  venue: '11' | '14',
  fit: FittedTransformation,
  dark: boolean,
  doors: string,
  materials?: Materials,
) {
  const frame = venueFrame(venue, fit)
  const base = storeyElevation(`${venue}-1`)
  const closed = closedWith(doors, materials)
  const real = materials && closed.real?.[venue]
  const shell = real ?? closed.simple[venue]
  const foot = base - (venue === '11' ? 2 : SPORT_SKIRT)
  const vertices = shellVertices(shell, frame, dark, { base, foot })
  const surface = real && materials.paintMaterials(vertices, real, dark, foot - base)
  const slab = venue === '11' ? { of: '11-2' as const, vertices: plainSlab(frame, dark, base, labSlab) } : undefined
  return { center: lngLat(frame.origin), frame, shell, slab, surface, vertices }
}

function Model({
  fit,
  dark,
  floors,
  upperWalk,
  outdoorPaths,
  walks,
  entrances,
  open = false,
  onStanding,
  onWhole,
  strength = 1,
  then,
  site,
  areas,
  things = nothing,
  curbsAt,
  curbGround,
  bumps,
  trees = nothing,
}: {
  fit: FittedTransformation
  dark: boolean
  floors: ReadonlyRef<FloorPicker>
  /** Whether Floor 1 is open, which takes the terraces off. */
  open?: boolean
  onStanding: OnStanding
  /** Hears of the buildings that stay whole while a floor is open. */
  onWhole: OnWhole
  upperWalk?: DeckWalk
  /** Show `upperWalk`, the part of the outdoor paths on the raised decks. */
  outdoorPaths: boolean
  walks?: DoorWalk[]
  /** The paths whose ways into the buildings get a door on the outside walls. */
  entrances: Walking
  /** How solid the walls and roofs are, from 0 to 1. */
  strength?: number
  /** The campus of another year, without what was not there. It needs `site` to tell the buildings apart. */
  then?: CampusThen
  site?: CampusSite
  areas?: CampusHistory['areas']
  /** The signs, fences, flagpoles and hydrants. The same list for as long as none of them changes. */
  things?: readonly StandingThing[]
  trees?: readonly StandingThing[]
  /** Whether the road at a place is there. Without it, no curbs or speed bumps. */
  curbsAt?: (at: XY) => boolean
  /** Whether the slopes and the gutter beside the curbs show. */
  curbGround?: boolean
  /** The same list for as long as none of them changes. */
  bumps?: readonly CampusMark[]
}) {
  // Nothing new was built in most years. The model stays as it is over those.
  const left = useSame(then?.buildings)
  const pieces = useSame(then?.pieces)
  useModelFootprints(left)
  const frame = useMemo(() => venueFrame('main', fit), [fit])
  const ground = useShellGround(frame)
  const { map, isLoaded } = useMap()
  // Every edit of a path makes a new network. Keep the buildings as they are while the doors stay the same.
  const doors = useMemo(() => closedDoors(entrances), [entrances])
  const look = useAtomValue(buildingLookAtom)
  const materials = useBuildingMaterials()
  const today = useMemo(() => {
    const closed = closedWith(doors, materials)
    const real = materials && closed.real
    const shell = real?.main ?? closed.simple.main
    const { base, foot } = ground ?? fallbackGround
    const vertices = shellVertices(shell, frame, dark, ground)
    const raised = real
      ? shellVertices(real.raised, frame, dark, { base, foot: base - 0.02 })
      : raisedWallVertices(raisedWalls, frame, dark, ground?.base)
    const surface = real && materials.paintMaterials(vertices, real.main, dark, foot - base)
    const { hidden = 0, common, rooms = common, rooted = common } = shell
    const parts = inParts(vertices, frame, foot, [hidden, common, rooms, rooted], surface?.values, dark)
    return {
      center: frame.at(0, 0),
      shell: {
        ...shell,
        hidden: parts.marks[0],
        common: parts.marks[1],
        rooms: parts.marks[2],
        rooted: parts.marks[3],
      },
      vertices: parts.vertices,
      parts,
      surface: surface && { ...surface, values: parts.extra! },
      base: ground?.base,
      frame,
      walk: upperWalk && { upperWalk, dark },
      raised,
      slab: { of: 'B' as const, vertices: plainSlab(frame, dark, base) },
      raisedSurface: real && materials.paintMaterials(raised, real.raised, dark, 0),
    }
  }, [frame, dark, ground, doors, upperWalk, materials])
  const lab = useMemo(() => facilityShell('11', fit, dark, doors, materials), [fit, dark, doors, materials])
  const centre = useMemo(() => facilityShell('14', fit, dark, doors, materials), [fit, dark, doors, materials])
  const asked = !!then && !!site
  const owners = useMemo(
    () =>
      asked && site
        ? {
            vertices: shellOwners(today.vertices, frame, site, joined, areas),
            raised: shellOwners(today.raised, frame, site, joined, areas),
          }
        : undefined,
    [asked, site, areas, today, frame],
  )
  const main = useMemo(
    () =>
      left && owners
        ? {
            ...today,
            vertices: withoutBuildings(today.vertices, owners.vertices, left),
            raised: withoutBuildings(today.raised, owners.raised, left),
          }
        : today,
    [today, owners, left],
  )
  useEffect(() => {
    const { parts, vertices, base } = main
    const known = new Map<string, Float32Array>()
    const joined = (storey: DisplayStorey) => {
      const from = exteriorCut(storey, base)! * frame.metre
      const found = known.get(storey) ?? standingWhole({ ...parts, vertices }, storey, from)
      known.set(storey, found)
      return found
    }
    const roofs = new Map<string, Float32Array>()
    const under = (storey: DisplayStorey) => {
      const found =
        roofs.get(storey) ??
        shellUnder({ ...parts, vertices }, storey, exteriorCut(storey, base)! * frame.metre, 0.05 * frame.metre)
      roofs.set(storey, found)
      return found
    }
    onWhole({ joined, under })
    return () => onWhole({ joined: undefined, under: undefined })
  }, [main, frame, onWhole])
  const walkShown = useRef(outdoorPaths)
  const solid = useRef(strength)
  useExterior('unbc-building-187676', 'main', main, floors, walkShown, solid)
  useExterior('unbc-building-187629', '11', lab, floors, undefined, solid, !left?.has('11'))
  useExterior('unbc-sport-roof', '14', centre, floors, undefined, solid, !left?.has('14'))
  useOthers(frame, dark, solid, onWhole, materials, left, pieces)
  // The benches on a terrace go with it.
  const outdoors = useMemo(() => (open ? new Set([...(pieces ?? none), ...onDeck]) : pieces), [open, pieces])
  useCourtyard(frame, dark, onStanding, outdoors)
  useThings(SIGNS_AND_FENCES, frame, dark, things, onStanding)
  useThings(TREES, frame, dark, trees)
  useThings(CURBS, frame, dark, useCurbs(curbsAt, look, dark, bumps, curbGround), undefined, CURBS_FROM)
  useEffect(() => {
    walkShown.current = outdoorPaths
    map?.triggerRepaint()
  }, [map, outdoorPaths])
  useEffect(() => {
    solid.current = strength
    map?.triggerRepaint()
  }, [map, strength])
  useEffect(() => {
    if (!map || !isLoaded || !walks) return
    // Ground paths are draped on the DEM, cutaways use a rigid model
    // datum. Bridge the two in 3D before the floor draws its own walls.
    // Keep the strips together per floor, never a GL layer per door.
    const ids = new Set<string>()
    const clear = () => {
      for (const id of ids) if (map.getLayer(id)) map.removeLayer(id)
      ids.clear()
    }
    let heights: number[] = []
    const update = () => {
      const z = map.getCenterElevation()
      const deck = deckElevation(ground?.base)
      const next = walks.map(({ path, storey, onDeck, rise = 0, sill, ramp }) => {
        if (ramp) {
          const foot = standingHeight(map, ramp.approach.start) || deck - ramp.approach.rise
          return foot + (deck + 0.01 - foot) * ramp.fraction
        }
        if (onDeck) return deck + rise + 0.01
        return z ? standingHeight(map, path[0]) || sill : -terrainOffset(venueOf(storey), 0)
      })
      if (next.every((h, i) => h === heights[i])) return
      heights = next
      clear()
      const before = aboveExterior(map)
      for (const level of new Set(walks.map((w) => w.storey))) {
        const venue = venueOf(level)
        const local = venue === 'main' ? frame : venue === '11' ? lab.frame : centre.frame
        const strips = walks.flatMap((w, i) => (w.storey === level ? [...doorStrip(local, w, next[i])] : []))
        const vertices = new Float32Array(strips)
        const offset = () => terrainOffset(venue, map.getCenterElevation())
        // A strip replaces terrain depth. Do that before the shell for
        // lower doors so it cannot overwrite a balcony or stair overhead.
        // Only the selected floor draws up to its sill after the shell.
        const add = (id: string, anchor: string | undefined, visible: () => boolean) => {
          const opacity = () => (visible() ? (floors.current?.cover(venue) ?? 0) : 0)
          map.addLayer(walkLayer(id, local, vertices, dark, offset, true, opacity), anchor)
          ids.add(id)
        }
        const id = 'unbc-entrance-' + level
        add(id, before, () => floors.current?.storey(venue) === level)
        if (venue === 'main')
          add(id + '-below', 'unbc-building-187676', () => {
            const shown = floors.current?.storey(venue)
            return !!shown && pathCeiling(level) < pathCeiling(shown)
          })
      }
    }
    update()
    map.on('idle', update)
    return () => {
      map.off('idle', update)
      clear()
    }
  }, [map, isLoaded, walks, frame, lab, centre, ground, floors, dark])
  return null
}

/** While the map is still loading it shows no building, so the model is not worked out in plain colours only to be
 * worked out again when the chosen materials arrive. A map that is there gets the plain ones until then. */
export function CampusModel(props: Parameters<typeof Model>[0]) {
  const { isLoaded } = useMap()
  const coming = useMaterialsComing()
  return !isLoaded && coming ? null : <Model {...props} />
}
