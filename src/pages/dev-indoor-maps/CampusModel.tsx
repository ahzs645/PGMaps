import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { useEffect, useMemo, useState } from 'react'
import { useMap } from '@/components/ui/map'
import { MapTerrain } from '@/components/ui/map-layers'
import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'
import { sceneLayer } from '@/lib/geo/sceneLayers'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { useRead } from '@/lib/state/web/hooks'
import type { FittedTransformation } from '../dev-georeference/transforms'
import exteriorUrl from './campus-exterior.bin?url&inline'
import { buildingVertices } from './campusBuildings'
import type { FloorPicker } from './FloorLayers'
import {
  exteriorCut,
  shellGround,
  shellVertices,
  storeyElevation,
  terrainOffset,
  venueFrame,
  type Frame,
  type Venue,
} from './mapFloors'
import { drawnRgb } from './presentation'
import { lngLat } from './mercator'
import sportUrl from './sport-exterior.bin?url&inline'
import { SPORT_SKIRT } from './sportCentre'
import { buildingsAtom } from './state/web'
import { deckLayers, type DeckWalk } from './deckWalk'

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

// The Forestry Laboratory retains its surveyed roof and walls.
const ROOF = [196, 219, 227]
const WALL = [132, 160, 171]

// prepare-exterior.py and prepare-sport.py use the same compact drawing.
// Decode once with the map chunk to avoid a second request when zooming out.
const decodeShell = (url: string) =>
  decodeOpenIndoorDrawing(gunzipSync(Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))))
const exterior = decodeShell(exteriorUrl)
const sport = decodeShell(sportUrl)

// Protomaps draws separate buildings for 03, 05, 06, 04, 08, 09, 10 and 14.
// They protrude past the aligned walls and show through missing storeys
// (notably Floor 1 at 06). Keep neighbouring buildings on the basemap.
const modelFootprints = [
  35184413387655, 35184413387654, 35184413387659, 35184413387660, 35184413387661, 35184413387662, 35184413387664,
  35184413387643,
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

/** Keep each exterior underneath its floor, even if the exterior finishes loading last. */
function useExterior(
  id: string,
  venue: Venue,
  mesh:
    | {
        center: [number, number]
        vertices: Float32Array
        base?: number
        shell?: typeof exterior
        frame?: Frame
        walk?: { upperWalk: DeckWalk; dark: boolean }
      }
    | undefined,
  floors: ReadonlyRef<FloorPicker>,
) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !mesh) return
    const opacity = () => 1 - (floors.current?.cover(venue) ?? 0) ** 2
    const offsetMetres = () => terrainOffset(venue, map.getCenterElevation())
    const cut = () => {
      const storey = floors.current?.storey(venue)
      return map.getPitch() > 0 || storey === '2' ? exteriorCut(storey, mesh.base) : undefined
    }
    const layer = sceneLayer(id, mesh.center, mesh.vertices, 0, {
      opacity,
      offsetMetres,
      opaqueBelowMetres: cut,
      verticalUnit: mesh.frame?.metre,
      // The DEM can run through the walk, steps and lower roofs. Keep the
      // buried wall bases outside this range so the ground still cuts them.
      replaceTerrain: mesh.shell && [mesh.shell.common, mesh.shell.solidEnd],
    })
    const before = map.getLayersOrder().find((key) => key.startsWith('unbc-floor-'))
    const walk =
      mesh.walk &&
      mesh.frame &&
      deckLayers(
        mesh.frame,
        mesh.walk.upperWalk,
        mesh.base,
        (at) => map.queryTerrainElevation(at),
        mesh.walk.dark,
        () => ((cut() ?? 0) >= exteriorCut('2', mesh.base)! ? 1 : opacity()),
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
  }, [map, isLoaded, id, venue, mesh, floors])
}

/** The main campus uses Revit, the Sport Centre uses CAD plans, and the lab uses surveyed roofs. */
export function CampusModel({
  fit,
  dark,
  floors,
  upperWalk,
}: {
  fit: FittedTransformation
  dark: boolean
  floors: ReadonlyRef<FloorPicker>
  upperWalk?: DeckWalk
}) {
  useModelFootprints()
  const buildings = useRead(buildingsAtom)
  const frame = useMemo(() => venueFrame('main', fit), [fit])
  const ground = useShellGround(frame)
  const main = useMemo(
    () => ({
      center: frame.at(0, 0),
      shell: exterior,
      vertices: shellVertices(exterior, frame, dark, ground),
      base: ground?.base,
      frame,
      walk: upperWalk && { upperWalk, dark },
    }),
    [frame, dark, ground, upperWalk],
  )
  const lab = useMemo(() => {
    const building = buildings.data?.find((b) => b.feature === 187629)
    return (
      building && {
        center: building.center,
        vertices: buildingVertices(building, drawnRgb(ROOF, dark), drawnRgb(WALL, dark)),
      }
    )
  }, [buildings.data, dark])
  const centre = useMemo(() => {
    const frame = venueFrame('14', fit)
    const base = storeyElevation('14-1')
    return {
      center: lngLat(frame.origin),
      frame,
      shell: sport,
      vertices: shellVertices(sport, frame, dark, { base, foot: base - SPORT_SKIRT }),
    }
  }, [fit, dark])
  useExterior('unbc-building-187676', 'main', main, floors)
  useExterior('unbc-building-187629', '11', lab, floors)
  useExterior('unbc-sport-roof', '14', centre, floors)
  return buildings.error || (buildings.data && !lab) ? (
    <div role="status" className="absolute left-3 top-32 rounded-lg border bg-background p-2 text-xs shadow">
      Forestry Laboratory could not be drawn
    </div>
  ) : null
}
