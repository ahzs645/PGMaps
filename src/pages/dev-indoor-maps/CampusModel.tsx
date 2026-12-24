import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import type { Map as MapGL } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapTerrain } from '@/components/ui/map-layers'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { sceneLayer } from '@/lib/geo/sceneLayers'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import type { FittedTransformation } from '../dev-georeference/transforms'
import exteriorPiers from './exterior-walls.json?raw'
import { plainShell, hideWalls, storeyWalls } from './exteriorShell'
import exteriorUrl from './campus-exterior.bin?url&inline'
import labUrl from './lab-exterior.bin?url&inline'
import { BURIED, courtyardPlaces, courtyardVertices } from './courtyard'
import type { FloorPicker } from './FloorLayers'
import {
  deckElevation,
  exteriorCut,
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
import { lngLat } from './mercator'
import storeys from './wall-storeys.json'
import sportUrl from './sport-exterior.bin?url&inline'
import { SPORT_SKIRT } from './sportCentre'
import { pathCeiling } from './outdoorVisibility'
import { deckLayers, doorStrip, walkLayer, type DeckWalk, type DoorWalk } from './deckWalk'

/**
 * Keep Mapterhorn terrain for placement even when drawings hide its relief shading.
 * Shadows from the smoothed ground can resemble walls through a cutaway.
 */
export function CampusGround({ shaded, dark }: { shaded: boolean; dark: boolean }) {
  return (
    <MapTerrain
      id="unbc-ground"
      dem={MAPTERHORN_DEM}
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
const exterior = hideWalls(plainShell(decodeShell(exteriorUrl), JSON.parse(exteriorPiers)), buried)
/** The closed buildings. The floors keep the walls as drawn, which end at their own slabs. */
const coloured = storeyWalls(exterior, storeys)
const sport = decodeShell(sportUrl)
const forestry = decodeShell(labUrl)
export const campusShells = { main: exterior, '11': forestry, '14': sport }

// Protomaps draws separate buildings for 03, 05, 06, 04, 08, 09, 10, 11 and 14.
// They protrude past the aligned walls and show through missing storeys
// (notably Floor 1 at 06). Keep neighbouring buildings on the basemap.
const modelFootprints = [
  35184413387655, 35184413387654, 35184413387659, 35184413387660, 35184413387661, 35184413387662, 35184413387664,
  35184413387652, 35184413387643,
]
function useModelFootprints() {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const restore: (() => void)[] = []
    for (const id of ['building', 'building-top']) {
      const layer = map.getLayer(id)
      if (!layer || layer.source !== 'protomaps') continue
      const filter = map.getFilter(id)
      const original = (filter ?? true) as ExpressionSpecification | boolean
      map.setFilter(id, ['all', original, ['!', ['in', ['id'], ['literal', modelFootprints]]]])
      restore.push(() => {
        if (map.getLayer(id)?.source === 'protomaps') map.setFilter(id, filter ?? null)
      })
    }
    return () => restore.forEach((reset) => reset())
  }, [map, isLoaded])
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

/** The first layer an exterior has to stay under: the lamp posts in front of it, or a floor. */
const aboveExterior = (map: MapGL) =>
  map.getLayersOrder().find((key) => key === COURTYARD || key.startsWith('unbc-floor-'))

/** The lamp posts and the fire circle, each standing on the ground the map draws there. A floor
 * paints over this layer, so `onStanding` lets it draw the ones in front of its rooms again. */
function useCourtyard(
  frame: Frame,
  dark: boolean,
  base: number | undefined,
  onStanding: (vertices?: Float32Array) => void,
) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    let heights: number[] = []
    const update = () => {
      // The court lies a little below Floor 1. Use that until its terrain arrives.
      const court = (base ?? storeyElevation('1')) - 0.8
      const next = courtyardPlaces.map((at) => map.queryTerrainElevation(at) || court)
      if (next.every((h, i) => Math.abs(h - heights[i]) < 0.02)) return
      heights = next
      onStanding(courtyardVertices(frame, dark, heights, 0))
      if (map.getLayer(COURTYARD)) map.removeLayer(COURTYARD)
      const layer = sceneLayer(COURTYARD, lngLat(frame.origin), courtyardVertices(frame, dark, heights, BURIED), 0, {
        offsetMetres: () => terrainOffset('main', map.getCenterElevation()),
        verticalUnit: frame.metre,
      })
      // After the shell. That replaces the terrain's depth, and would draw over a lamp in front.
      const floor = map.getLayersOrder().find((key) => key.startsWith('unbc-floor-'))
      map.addLayer(layer, floor)
    }
    update()
    map.on('idle', update)
    return () => {
      map.off('idle', update)
      onStanding(undefined)
      if (map.getLayer(COURTYARD)) map.removeLayer(COURTYARD)
    }
  }, [map, isLoaded, frame, dark, base, onStanding])
}

/** Keep each exterior underneath its floor, even if the exterior finishes loading last. */
function useExterior(
  id: string,
  venue: Venue,
  mesh: {
    center: [number, number]
    vertices: Float32Array
    base?: number
    shell: ReturnType<typeof decodeShell> & { hidden?: number }
    frame: Frame
    walk?: { upperWalk: DeckWalk; dark: boolean }
  },
  floors: ReadonlyRef<FloorPicker>,
  walkShown?: ReadonlyRef<boolean>,
  strength?: ReadonlyRef<number>,
) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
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
      replaceTerrain: [mesh.shell.common, mesh.shell.solidEnd],
      hidden: mesh.shell.hidden,
    })
    const before = aboveExterior(map)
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
    }
  }, [map, isLoaded, id, venue, mesh, floors, walkShown, strength])
}

function facilityShell(venue: '11' | '14', fit: FittedTransformation, dark: boolean) {
  const frame = venueFrame(venue, fit)
  const base = storeyElevation(`${venue}-1`)
  const shell = campusShells[venue]
  const foot = base - (venue === '11' ? 2 : SPORT_SKIRT)
  return { center: lngLat(frame.origin), frame, shell, vertices: shellVertices(shell, frame, dark, { base, foot }) }
}

export function CampusModel({
  fit,
  dark,
  floors,
  upperWalk,
  outdoorPaths,
  walks,
  onStanding,
  strength = 1,
}: {
  fit: FittedTransformation
  dark: boolean
  floors: ReadonlyRef<FloorPicker>
  /** Hands over what stands in the courtyard, for the floors to draw too. */
  onStanding: (vertices?: Float32Array) => void
  upperWalk?: DeckWalk
  /** Show `upperWalk`, the part of the outdoor paths on the raised decks. */
  outdoorPaths: boolean
  walks?: DoorWalk[]
  /** How solid the walls and roofs are, from 0 to 1. */
  strength?: number
}) {
  useModelFootprints()
  const frame = useMemo(() => venueFrame('main', fit), [fit])
  const ground = useShellGround(frame)
  const main = useMemo(
    () => ({
      center: frame.at(0, 0),
      shell: coloured,
      vertices: shellVertices(coloured, frame, dark, ground),
      base: ground?.base,
      frame,
      walk: upperWalk && { upperWalk, dark },
    }),
    [frame, dark, ground, upperWalk],
  )
  const lab = useMemo(() => facilityShell('11', fit, dark), [fit, dark])
  const centre = useMemo(() => facilityShell('14', fit, dark), [fit, dark])
  const walkShown = useRef(outdoorPaths)
  const solid = useRef(strength)
  useExterior('unbc-building-187676', 'main', main, floors, walkShown, solid)
  useExterior('unbc-building-187629', '11', lab, floors, undefined, solid)
  useExterior('unbc-sport-roof', '14', centre, floors, undefined, solid)
  useCourtyard(frame, dark, ground?.base, onStanding)
  const { map, isLoaded } = useMap()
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
