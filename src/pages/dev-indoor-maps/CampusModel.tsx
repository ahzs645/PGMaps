import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import type { Map as MapGL } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { useMap } from '@/components/ui/map'
import { MapTerrain } from '@/components/ui/map-layers'
import { sceneLayer, type SurfacePattern } from '@/lib/geo/sceneLayers'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import type { FittedTransformation } from '../dev-georeference/transforms'
import exteriorPiers from './exterior-walls.json?raw'
import { plainShell, hideWalls, storeyWalls } from './exteriorShell'
import exteriorUrl from './campus-exterior.bin?url&inline'
import labUrl from './lab-exterior.bin?url&inline'
import { BURIED } from './courtyard'
import { standingPlaces, standingVertices } from './outdoorPieces'
import type { CampusHistory, CampusThen } from './campusHistory'
import type { CampusSite } from './campusSite'
import { shellOwners, withoutBuildings } from './shellOwners'
import type { FloorPicker } from './FloorLayers'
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
  type Frame,
  type Venue,
} from './mapFloors'
import buried from './buried-walls.json'
import raisedWalls from './raised-walls.json'
import { lngLat } from './mercator'
import standingGrounds from './standing-grounds.json'
import storeys from './wall-storeys.json'
import sportUrl from './sport-exterior.bin?url&inline'
import { SPORT_SKIRT } from './sportCentre'
import { groundBeside, likelyGround } from './standingGround'
import { thingVertices, type StandingThing } from './standing'
import { pathCeiling } from './outdoorVisibility'
import { deckLayers, doorStrip, walkLayer, type DeckWalk, type DoorWalk } from './deckWalk'
import { doorVertices, wallDoors, type WallDoor } from './exteriorDoors'
import type { DressedShell } from './buildingMaterials'
import { withLoadingBay } from './loadingBay'
import { withTerrace } from './diningTerrace'
import { withLawn } from './labLawn'
import { emptyShell, withOutside } from './outside'
import { outsideOf } from './outsideGroups'
import { buildingLookAtom, buildingMaterialsAtom, buildingMaterialsIdle } from './state/buildingLook'
import { CAMPUS_DEM } from './groundGrade'
import type { CampusMark } from './campusMarks'
import { CURBS_FROM, useCurbs } from './useCurbs'
import type { Walking, XY } from './walking'

/**
 * Keep Mapterhorn terrain for placement even when drawings hide its relief shading.
 * Shadows from the smoothed ground can resemble walls through a cutaway.
 */
export function CampusGround({ shaded, dark }: { shaded: boolean; dark: boolean }) {
  return (
    <MapTerrain
      id="unbc-ground"
      dem={CAMPUS_DEM}
      terrain
      hillshade={shaded}
      hillshadeIntensity={dark ? 0.35 : 0.3}
      hillshadeShadowColor={dark ? '#000000' : '#3d4a44'}
    />
  )
}

// The Revit and CAD shells use the same compact drawing.
// Decode once with the map chunk to avoid a second request when zooming out.
const decodeShell = (url: string) =>
  decodeOpenIndoorDrawing(gunzipSync(Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))))
const exterior = withLawn(hideWalls(plainShell(decodeShell(exteriorUrl), JSON.parse(exteriorPiers)), buried))
/** The closed buildings. The floors keep the walls as drawn, which end at their own slabs. */
const coloured = withTerrace(withLoadingBay(storeyWalls(exterior, storeys)))
const sport = decodeShell(sportUrl)
const forestry = decodeShell(labUrl)
export const campusShells = { main: exterior, '11': forestry, '14': sport }
/** With what `outside/` adds to them and takes away, for the closed buildings only. */
const closed = {
  main: withOutside(coloured, outsideOf('main'), 'simple'),
  '11': withOutside(forestry, outsideOf('11'), 'simple'),
  '14': withOutside(sport, outsideOf('14'), 'simple'),
}

type Materials = typeof import('./buildingMaterials')
/** The same in their real materials, worked out the first time that they are asked for. */
let dressed: Record<Venue | 'raised', DressedShell> | undefined
const dress = ({ dressShell, raisedOutline }: Materials) =>
  (dressed ??= {
    main: dressShell(withOutside(coloured, outsideOf('main'), 'real'), 'main'),
    '11': dressShell(withOutside(forestry, outsideOf('11'), 'real'), '11'),
    '14': dressShell(withOutside(sport, outsideOf('14'), 'real'), '14'),
    raised: dressShell(raisedOutline(raisedWalls), 'main'),
  })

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
      const ground = shellGround(exterior, frame, (at) => map.queryTerrainElevation(at))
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
  materials?: Materials,
  left?: ReadonlySet<string>,
  /** The small ones that were not there yet, by id. */
  pieces?: ReadonlySet<string>,
) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const groups = outsideOf('site').filter(({ id, building }) => !left?.has(building) && !pieces?.has(id))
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
    return () => {
      if (map.getLayer(OTHERS)) map.removeLayer(OTHERS)
    }
  }, [map, isLoaded, frame, dark, strength, materials, left, pieces])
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

/** Hands over what a layer has standing outdoors, by the layer's name, for the floors to draw too. */
export type OnStanding = (layer: string, vertices?: Float32Array) => void

/** The lights, stairs, ramps and the fire circle, each standing on the ground the map draws there. A floor
 * paints over this layer, so `onStanding` lets it draw the ones in front of its rooms again. */
function useCourtyard(frame: Frame, dark: boolean, onStanding: OnStanding, left?: ReadonlySet<string>) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    let heights: number[] = []
    const update = () => {
      // Until the terrain there arrives, the survey's height.
      const next = standingPlaces.map((at, i) => map.queryTerrainElevation(at) || heights[i] || standingGrounds[i])
      if (next.every((h, i) => Math.abs(h - heights[i]) < 0.02)) return
      heights = next
      onStanding(COURTYARD, standingVertices(frame, dark, heights, 0, left))
      addStanding(map, COURTYARD, frame, standingVertices(frame, dark, heights, BURIED, left))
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
    let drawn: (number | undefined)[] | undefined
    let done = false
    const update = () => {
      const next = places.map((at, i) => {
        const key = at.join(' ')
        const height = map.queryTerrainElevation(at) || known.current.get(key)
        if (height !== undefined) known.current.set(key, height)
        return done ? height : likelyGround(height, beside[i])
      })
      if (drawn && next.every((h, i) => h === drawn![i] || Math.abs((h ?? NaN) - (drawn![i] ?? NaN)) < 0.02)) return
      drawn = next
      onStanding?.(id, thingVertices(frame, dark, things, next, 0))
      addStanding(map, id, frame, thingVertices(frame, dark, things, next, BURIED), from)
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
    update()
    return () => {
      map.off('render', early)
      map.off('idle', settled)
      clearTimeout(timer)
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
    /** The end of what stands in front of the ground, as the drawing's own with its doors. */
    solidEnd: number
    base?: number
    shell: ReturnType<typeof decodeShell> & { hidden?: number }
    frame: Frame
    walk?: { upperWalk: DeckWalk; dark: boolean }
    /** Walls under the part of Floor 1 that stands above the cut. */
    raised?: Float32Array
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
      return map.getPitch() > 0 || storey === '2' ? exteriorCut(storey, mesh.base) : undefined
    }
    const layer = sceneLayer(id, mesh.center, mesh.vertices, 0, {
      opacity,
      offsetMetres,
      opaqueBelowMetres: cut,
      verticalUnit: mesh.frame.metre,
      // The DEM can run through the walk, steps and lower roofs. Keep the
      // buried wall bases outside this range so the ground still cuts them.
      replaceTerrain: [mesh.shell.common, mesh.solidEnd],
      hidden: mesh.shell.hidden,
      surface: mesh.surface,
      slopeBias: true,
    })
    // Before the exterior, which replaces the terrain's depth: the ground has to hide these where it is higher.
    const raised =
      mesh.raised &&
      sceneLayer('unbc-raised-walls', mesh.center, mesh.raised, 0, {
        opacity: () => Number(map.getPitch() > 0 && floors.current?.storey(venue) === '1'),
        offsetMetres,
        verticalUnit: mesh.frame.metre,
        surface: mesh.raisedSurface,
      })
    const before = aboveExterior(map)
    if (raised) map.addLayer(raised, before)
    const walk =
      mesh.walk &&
      deckLayers(
        mesh.frame,
        mesh.walk.upperWalk,
        mesh.base,
        (at) => map.queryTerrainElevation(at),
        mesh.walk.dark,
        () => (!walkShown?.current ? 0 : pathCeiling(floors.current?.storey(venue)) >= 2 ? 1 : opacity()),
        offsetMetres,
      )
    if (walk) map.addLayer(walk.ground, before)
    map.addLayer(layer, before)
    if (walk) map.addLayer(walk.deck, before)
    return () => {
      if (walk && map.getLayer(walk.deck.id)) map.removeLayer(walk.deck.id)
      if (walk && map.getLayer(walk.ground.id)) map.removeLayer(walk.ground.id)
      if (map.getLayer(id)) map.removeLayer(id)
      if (raised && map.getLayer(raised.id)) map.removeLayer(raised.id)
    }
  }, [map, isLoaded, id, venue, mesh, floors, walkShown, strength, shown])
}

function facilityShell(
  venue: '11' | '14',
  fit: FittedTransformation,
  dark: boolean,
  doors: readonly WallDoor[],
  materials?: Materials,
) {
  const frame = venueFrame(venue, fit)
  const base = storeyElevation(`${venue}-1`)
  const real = materials && dress(materials)[venue]
  const shell = real ?? closed[venue]
  const foot = base - (venue === '11' ? 2 : SPORT_SKIRT)
  const drawn = withDoors(shellVertices(shell, frame, dark, { base, foot }), frame, doors, venue, dark)
  const surface = real && materials.paintMaterials(drawn.vertices, real, dark, foot - base)
  return { center: lngLat(frame.origin), frame, shell, surface, ...drawn }
}

/** An exterior with its ways in on the end of it: they fade, are cut and hide the ground as its windows do.
 * Only the steps leave the ground its depth, which is where they stand. */
function withDoors(
  shell: Float32Array,
  frame: Frame,
  doors: readonly WallDoor[],
  venue: Venue,
  dark: boolean,
  base?: number,
  terrain?: (at: [number, number]) => number | null,
) {
  const own = doors.filter((door) => door.venue === venue)
  const { panels, steps } = doorVertices(frame, own, dark, base, terrain)
  const vertices = new Float32Array(shell.length + panels.length + steps.length)
  vertices.set(shell)
  vertices.set(panels, shell.length)
  vertices.set(steps, shell.length + panels.length)
  return { vertices, solidEnd: (shell.length + panels.length) / 6 }
}

export function CampusModel({
  fit,
  dark,
  floors,
  upperWalk,
  outdoorPaths,
  walks,
  entrances,
  onStanding,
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
  onStanding: OnStanding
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
  const doorsNow = useMemo(() => JSON.stringify(wallDoors(entrances, campusShells).doors), [entrances])
  const doors = useMemo(() => JSON.parse(doorsNow) as WallDoor[], [doorsNow])
  const look = useAtomValue(buildingLookAtom)
  const loaded = useAtomValue(look === 'real' ? buildingMaterialsAtom : buildingMaterialsIdle)
  const materials = AsyncResult.isSuccess(loaded) ? loaded.value : undefined
  const today = useMemo(() => {
    const real = materials && dress(materials)
    const shell = real?.main ?? closed.main
    const { base, foot } = ground ?? fallbackGround
    const drawn = withDoors(shellVertices(shell, frame, dark, ground), frame, doors, 'main', dark, ground?.base, (at) =>
      // Not before the terrain that `ground` was read from.
      ground ? (map?.queryTerrainElevation(at) ?? null) : null,
    )
    const raised = real
      ? shellVertices(real.raised, frame, dark, { base, foot: base - 0.02 })
      : raisedWallVertices(raisedWalls, frame, dark, ground?.base)
    return {
      center: frame.at(0, 0),
      shell,
      ...drawn,
      surface: real && materials.paintMaterials(drawn.vertices, real.main, dark, foot - base),
      base: ground?.base,
      frame,
      walk: upperWalk && { upperWalk, dark },
      raised,
      raisedSurface: real && materials.paintMaterials(raised, real.raised, dark, 0),
    }
  }, [map, frame, dark, ground, doors, upperWalk, materials])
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
  const walkShown = useRef(outdoorPaths)
  const solid = useRef(strength)
  useExterior('unbc-building-187676', 'main', main, floors, walkShown, solid)
  useExterior('unbc-building-187629', '11', lab, floors, undefined, solid, !left?.has('11'))
  useExterior('unbc-sport-roof', '14', centre, floors, undefined, solid, !left?.has('14'))
  useOthers(frame, dark, solid, materials, left, pieces)
  useCourtyard(frame, dark, onStanding, pieces)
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
      const next = walks.map(({ path, storey, onDeck, sill, ramp }) => {
        if (ramp) {
          const foot = map.queryTerrainElevation(ramp.approach.start) || deck - ramp.approach.rise
          return foot + (deck + 0.01 - foot) * ramp.fraction
        }
        if (onDeck) return deck + 0.01
        return z ? map.queryTerrainElevation(path[0]) || sill : -terrainOffset(venueOf(storey), 0)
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
