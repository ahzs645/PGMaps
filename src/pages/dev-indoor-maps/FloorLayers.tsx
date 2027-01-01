import type { IndoorPaths } from './indoorPaths'
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from 'react'
import { useAtomValue } from '@effect/atom-react'
import type { Map as MapGL } from 'maplibre-gl'
import { groundChanges } from '@pgmaps/geo-toolkit/map/map-ground'
import { mapSize } from '@pgmaps/geo-toolkit/map/map-size'
import { Button } from '@/components/ui/button'
import { useMap } from '@/components/ui/map'
import { HANDOFF_NOTE_DELAY_MS } from '@/components/ui/map-raster-handoff'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { lastRead } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import type { FittedTransformation } from '../dev-georeference/transforms'
import type { Campus, Floor } from './campus'
import { pointOnFloor, type RoomTint } from './campusStatsView'
import type { StatPoint } from './campusStatsTypes'
import { mainOpenings } from './doorOpenings'
import { openingOf } from './doorPlaces'
import type { FacilityLevel } from './facilityRoutes'
import { floorLayer, floorReplaced, type FloorLayer } from './floorLayer'
import type { Theatre } from './hallFrames'
import { planStrokes, type PlanDrawing, type PlanDrawingMode } from './drawing/planDrawing'
import { beside, besideWell, edgePoints, evened, floorSurround, type FloorSurround } from './floorSurround'
import { groundOver, groundPlaces } from './groundOver'
import { dugIn } from './outdoorPieces'
import { tapsAt, type Tap } from './editorMapView'
import { campusShells } from './closedBuildings'
import { markPath } from './campusMarkIcons'
import type { CampusMark } from './campusMarks'
import {
  areaAt,
  drawOverlay,
  pointed,
  labelFades,
  type Hits,
  type FloorHit,
  type OverlayRoute,
  type OverlayState,
} from './floorOverlay'
import {
  facilityFloorScene,
  storeyElevation,
  storeyName,
  venueFrame,
  venueOf,
  venues,
  type DisplayFloor,
  type DisplayStorey,
  type Storey,
  type Venue,
  type DoorDisplay,
  type VestibuleMode,
} from './mapFloors'
import type { LabelRoom } from './markLayout'
import { markPicture } from './placeMarks'
import { mapScale } from './roomLabels'
import { belowToolbar } from './mobileToolbar'
import type { ShutPlace } from './shutPlaces'
import { fifthFloorScene } from './fifthFloor'
import { logoOverlayAtom } from './state/logoPictures'
import { useIndoorMaterials } from './state/buildingLook'
import { useGateNow } from './state/gates'
import { mainFloorAtom, type FloorAsk } from './state/mainFloor'
import { fifthCampusAtom, fifthCampusIdle, floorAtom, interiorAtom } from './state/web'

export type Storeys = Record<Venue, DisplayStorey>

/** Tells a path under a floor whether the click belongs to the floor. */
export interface FloorPicker {
  covers: (at: [lng: number, lat: number]) => boolean
  /** Each exterior waits for its own floor, including when another venue failed to load. */
  cover: (venue: Venue) => number
  /** Use the drawing actually on screen while its replacement loads. */
  storey: (venue: Venue) => DisplayStorey | undefined
  /** The place on a floor under a point of the screen, on `storey` if one is asked for. */
  spot: (screen: { x: number; y: number }, storey?: Storey) => StatPoint | undefined
  /** The mark drawn under a point of the screen. */
  mark: (screen: { x: number; y: number }) => CampusMark | undefined
  /** Draws this in place of the mark with its id, while that is dragged. */
  hold: (mark?: CampusMark) => void
  /** The place on the floor on show under a point of the screen. */
  pointAt: (screen: { x: number; y: number }) => StatPoint | undefined
  /** Where a place on a floor on show is on the screen. */
  screenOf: (point: StatPoint) => readonly [number, number] | undefined
}

interface DrawnFloor {
  scene: DisplayFloor
  layer: FloorLayer
  previous?: FloorLayer
}

function coverage(floor?: DrawnFloor) {
  return floor ? Math.max(floor.layer.opacity(), floor.previous?.opacity() ?? 0) : 0
}

/**
 * The floors on show, one for each building, drawn in place. They mount before they are wanted
 * (`shown` is false) so their files are already here when the map comes close enough to see inside.
 */
export function FloorLayers({
  campus,
  fit,
  dark,
  storeys,
  compareFourth,
  shown,
  theatre,
  doors,
  vestibuleMode,
  indoorPaths,
  route,
  selected,
  tint,
  named,
  marks,
  areas,
  shut,
  still = false,
  onArea,
  onPoint,
  onHit,
  onCover,
  venue,
  onOpen,
  standing,
  whole,
  labels,
  without,
  strength = 1,
  plan,
  room,
  onSeveral,
  ref,
}: {
  campus: Campus
  fit: FittedTransformation
  dark: boolean
  storeys: Storeys
  compareFourth: boolean
  shown: boolean
  /** The lecture theatres' flat floor, their steps, or those with the seats. */
  theatre: Theatre
  doors: DoorDisplay
  vestibuleMode: VestibuleMode
  indoorPaths?: IndoorPaths
  route?: OverlayRoute
  selected?: OverlayState['selected']
  /** Colours for the rooms, in place of their own. */
  tint?: RoomTint
  named?: OverlayState['named']
  marks?: readonly CampusMark[]
  areas?: OverlayState['areas']
  shut?: readonly ShutPlace[]
  /** An editor takes the clicks, so the rooms do not answer. */
  still?: boolean
  onArea?: (id: string) => void
  /** Takes every click on a floor, rooms and corridors alike, in place of `onHit`. */
  onPoint?: (point: StatPoint, room?: string) => void
  onHit: (hit: FloorHit) => void
  /** The floor covering the main building while a new selection loads. */
  onCover: (storey: DisplayStorey | undefined) => void
  /** The building in the middle of the map. */
  venue: Venue
  /** Whether that building shows a floor in place of its roof yet. */
  onOpen: (open: boolean) => void
  /** What stands in the courtyard, from the campus model. */
  standing: ReadonlyRef<Float32Array | undefined>
  /** The buildings that stay whole, from the campus model. */
  whole: ReadonlyRef<WholeBuildings>
  /** False leaves the rooms' names out. */
  labels?: boolean
  /** Labels of these ranks are left out. */
  without?: OverlayState['without']
  /** How solid the floors are, from 0 to 1. */
  strength?: number
  /** UNBC's floor plan drawing over the main building's open floor. */
  plan?: { drawing: PlanDrawing; mode: PlanDrawingMode }
  /** Shares what the chosen place and the marks outdoors cover, so that neither hides the other. */
  room?: LabelRoom
  /** Several things were under one tap. False leaves it to the first of them. */
  onSeveral?: (taps: readonly Tap[], at: [lng: number, lat: number]) => boolean
  ref?: Ref<FloorPicker>
}) {
  const { map, isLoaded } = useMap()
  const reviewFifth = storeys.main === '5'
  const level = reviewFifth ? '4' : (storeys.main as Floor)
  const main = useRead(floorAtom(level))
  const fifth = useRead(reviewFifth ? fifthCampusAtom : fifthCampusIdle)
  const others = useRead(interiorAtom)
  const frames = useMemo(() => new Map(venues.map((v) => [v, venueFrame(v, fit)])), [fit])
  // While the materials are on their way no floor is worked out, only to be worked out again with them.
  const { materials, coming } = useIndoorMaterials(!reviewFifth)
  // The materials are found by the drawing's light colours, and have dark ones of their own.
  const night = dark && !materials
  const [result, build] = useOwnedRun(mainFloorAtom)
  const ask = useMemo(
    (): FloorAsk | undefined =>
      main.data && !coming && (!reviewFifth || compareFourth)
        ? {
            level,
            drawing: main.data,
            directory: campus.directory,
            frame: frames.get('main')!,
            dark,
            doors,
            vestibuleMode,
            dress: materials?.dressFloorSteps,
          }
        : undefined,
    [main.data, coming, reviewFifth, compareFourth, level, campus, frames, dark, doors, vestibuleMode, materials],
  )
  useEffect(() => {
    if (ask) build(ask)
  }, [ask, build])
  const built = lastRead(result)
  // The same floor stays while its doors or its colours change. Another one waits, with the last still drawn.
  const ready = built.data?.level === level ? built.data : undefined
  const regular = ready?.scene
  const mainScene = useMemo(() => {
    if (!reviewFifth) return regular
    if (!fifth.data || (compareFourth && !regular)) return undefined
    return fifthFloorScene(fifth.data, frames.get('main')!, dark, doors, compareFourth ? regular : undefined)
  }, [reviewFifth, fifth.data, compareFourth, regular, frames, dark, doors])
  const floors = others.data?.buildings.flatMap((b) => b.floors)
  const scene = (venue: '14' | '11') => {
    const floor = floors?.find((f) => f.id === storeys[venue])
    return floor && { floor, level: storeys[venue] as FacilityLevel, frame: frames.get(venue)! }
  }
  const sport = scene('14')
  const lab = scene('11')
  const facility = (venue: ReturnType<typeof scene>) => {
    if (!venue || coming) return undefined
    const drawing = facilityFloorScene(venue.level, venue.floor, venue.frame, night, doors)
    return materials ? materials.dressFloor(drawing, dark) : drawing
  }
  const sportScene = useMemo(
    () => facility(sport),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the parts are what change
    [sport?.level, sport?.floor, sport?.frame, dark, doors, materials, coming],
  )
  const labScene = useMemo(
    () => facility(lab),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the parts are what change
    [lab?.level, lab?.floor, lab?.frame, dark, doors, materials, coming],
  )
  const shutHere = useMemo(() => {
    const openings = shut?.some((p) => p.kind && p.floor === level) && main.data ? mainOpenings(main.data) : []
    return shut?.map((place) => {
      const { kind, at, floor } = place
      return { place, opening: kind && floor === level ? openingOf(openings, { kind, at }) : undefined }
    })
  }, [shut, level, main.data])
  const logos = useAtomValue(logoOverlayAtom)
  const drawn = useRef(new Map<Venue, DrawnFloor>())
  const hits = useRef<Hits>([])
  const hovered = useRef<FloorHit | undefined>(undefined)
  const held = useRef<CampusMark | undefined>(undefined)
  const inspected = useRef<{ scene: DisplayFloor; id: string } | undefined>(undefined)
  const visibleLayers = useRef<DrawnFloor[]>([])
  const [fades] = useState(labelFades)
  const reported = useRef<DisplayStorey | undefined>(undefined)
  const open = useRef(false)

  // Each building keeps its last floor until the next one is here, then shows the new one over it.
  const own = mainScene === regular ? ready : undefined
  useVenueLayer('main', shown, mainScene, theatre, strength, drawn, standing, whole, own?.night ?? night, own?.walls)
  useVenueLayer('14', shown, sportScene, 'flat', strength, drawn)
  useVenueLayer('11', shown, labScene, 'flat', strength, drawn)

  useEffect(() => () => room?.choose(undefined), [room])
  const overlay = useEffectEvent((context: CanvasRenderingContext2D, width: number, height: number) => {
    const visible = [...drawn.current.values()].filter((floor) => coverage(floor) > 0)
    visibleLayers.current = shown ? visible : []
    if (!shown || (inspected.current && !visible.some((f) => f.scene === inspected.current?.scene)))
      inspected.current = undefined
    const main = drawn.current.get('main')
    const covered = shown && coverage(main) === 1 ? main?.scene.storey : undefined
    if (covered !== reported.current) {
      reported.current = covered
      onCover(covered)
    }
    const opened = shown && coverage(drawn.current.get(venue)) === 1
    if (opened !== open.current) {
      open.current = opened
      onOpen(opened)
    }
    if (!visible.length) {
      if (context.canvas.style.opacity !== '0') {
        context.canvas.style.opacity = '0'
        hits.current = []
        room?.choose(undefined)
        fades.alpha.clear()
      }
      return
    }
    const scale = mapScale(map!.getZoom(), map!.getCenter().lat)
    const states = visible.map(({ scene, layer }) => ({
      scene,
      layer,
      scale,
      dark,
      // The previous slab may remain on screen while the new one loads.
      // Its directions stop belonging to the view as soon as the user switches.
      route: shown && scene.storey !== '5' && storeys[venueOf(scene.storey)] === scene.storey ? route : undefined,
      projectGround: (at: [number, number]) => {
        const { x, y } = map!.project(at)
        return [x, y] as const
      },
      paths:
        shown && scene.storey !== '5' && storeys[venueOf(scene.storey)] === scene.storey
          ? indoorPaths?.get(scene.storey)
          : undefined,
      plan:
        shown && plan && scene.storey === plan.drawing.floor
          ? { strokes: planStrokes(plan.drawing, plan.mode, scale), rooms: plan.drawing.rooms }
          : undefined,
      tint: scene.storey === '5' ? undefined : tint?.get(scene.storey),
      labels,
      without,
      named,
      marks: marks && {
        all: held.current ? marks.map((mark) => (mark.id === held.current!.id ? held.current! : mark)) : marks,
        icon: markPath,
      },
      picture: (mark: string) => markPicture(mark, () => map!.triggerRepaint(), logos, dark),
      areas: shown ? areas : undefined,
      shut: shown ? shutHere : undefined,
      outdoors: room?.marks,
      selected,
      hovered: hovered.current,
      inspected: inspected.current?.scene === scene ? inspected.current.id : undefined,
    }))
    const { hits: found, fading, chosen } = drawOverlay(context, width, height, states, fades)
    room?.choose(shown ? chosen : undefined)
    hits.current = shown ? found : []
    if (fading) map!.triggerRepaint()
    const opacity = String(Math.max(...visible.map(coverage)))
    if (context.canvas.style.opacity !== opacity) context.canvas.style.opacity = opacity
  })
  const spotAt = useCallback(
    (screen: { x: number; y: number }, wanted?: Storey) => {
      if (!map) return undefined
      const { lng, lat } = map.unproject([screen.x, screen.y])
      const { clientWidth, clientHeight } = map.getCanvas()
      let best: { point: StatPoint; away: number } | undefined
      for (const { scene, layer } of visibleLayers.current) {
        const { frame, storey, labels } = scene
        if (storey === '5' || storeys[venueOf(storey)] !== storey || (wanted && wanted !== storey)) continue
        const at = pointOnFloor(
          frame,
          storeyElevation(storey) + 0.05,
          (p) => layer.project(p, clientWidth, clientHeight),
          screen,
          [lng, lat],
        )
        if (!at) continue
        // The buildings stand apart, so a corridor belongs to the floor with the closest name.
        const [x, y] = frame.put(...at, 0)
        const away = Math.min(...labels.map((l) => Math.hypot(l.at[0] - x, l.at[1] - y)))
        if (!best || away < best.away) best = { point: { storey, at }, away }
      }
      return best?.point
    },
    [map, storeys],
  )
  useImperativeHandle(
    ref,
    () => ({
      covers: (at) => !!map && !!pointed(hits.current, visibleLayers.current, map.project(at)),
      cover: (venue) => coverage(drawn.current.get(venue)),
      storey: (venue) => drawn.current.get(venue)?.scene.storey,
      spot: spotAt,
      mark: (screen) => {
        const hit = pointed(hits.current, visibleLayers.current, screen)
        return hit && 'mark' in hit ? hit.mark : undefined
      },
      pointAt: (screen) => spotAt(screen),
      screenOf: ({ storey, at }) => {
        const floor = visibleLayers.current.find((f) => f.scene.storey === storey)
        if (!map || !floor) return undefined
        const { clientWidth, clientHeight } = map.getCanvas()
        const [x, y, z] = floor.scene.frame.put(...at, storeyElevation(storey) + 0.05)
        return floor.layer.project([x, y, z], clientWidth, clientHeight) ?? undefined
      },
      hold: (mark) => {
        held.current = mark
        map?.triggerRepaint()
      },
    }),
    [map, spotAt],
  )
  const choose = useEffectEvent((hit: FloorHit) => onHit(hit))
  const isStill = useEffectEvent(() => still)
  const inspectArea = useEffectEvent((id: string) => onArea?.(id))
  /** Whether the page wanted the place itself, wherever on a floor it is. */
  const place = useEffectEvent((screen: { x: number; y: number }, hit?: FloorHit) => {
    if (!onPoint || !map || (hit && 'go' in hit)) return false
    const point = spotAt(screen, hit?.storey)
    if (point) onPoint(point, hit && 'room' in hit ? hit.room : undefined)
    return true
  })
  const several = useEffectEvent((point: { x: number; y: number }) => {
    if (!onSeveral || !map) return false
    const taps = tapsAt(hits.current, visibleLayers.current, point)
    if (taps.length < 2) return false
    const { lng, lat } = map.unproject([point.x, point.y])
    return onSeveral(taps, [lng, lat])
  })
  const leave = useEffectEvent(() => {
    if (reported.current) onCover(undefined)
    if (open.current) onOpen(false)
  })
  useEffect(() => () => leave(), [])

  useEffect(() => {
    if (!map || !isLoaded) return
    const under = map.getCanvas()
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.className = 'pointer-events-none absolute inset-0 size-full'
    canvas.dataset.testid = 'floor-overlay'
    // Straight after the map's own canvas, so its markers stay on top.
    under.after(canvas)
    const context = canvas.getContext('2d')!
    const draw = () => {
      const { width, height } = mapSize(map)
      if (canvas.width !== under.width || canvas.height !== under.height) {
        canvas.width = under.width
        canvas.height = under.height
      }
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
      overlay(context, width, height)
    }
    const at = (point: { x: number; y: number }) => pointed(hits.current, visibleLayers.current, point)
    let pointing = false
    const click = (e: { point: { x: number; y: number } }) => {
      if (isStill()) return
      if (several(e.point)) return
      const area = areaAt(hits.current, e.point)
      if (area) return inspectArea(area)
      const hit = at(e.point)
      if (place(e.point, hit)) return
      const scene =
        hit && 'room' in hit && hit.unlisted && visibleLayers.current.find((f) => f.scene.storey === hit.storey)?.scene
      if (scene || inspected.current) {
        inspected.current = scene ? { scene, id: hit.room } : undefined
        map.triggerRepaint()
      }
      if (hit) choose(hit)
    }
    const hover = (hit?: FloorHit) => {
      const before = hovered.current
      if (before && hit) {
        if ('mark' in before && 'mark' in hit && before.mark === hit.mark) return
        if ('room' in before && 'room' in hit && before.storey === hit.storey && before.room === hit.room) return
      }
      hovered.current = hit
      if (before || hit) map.triggerRepaint()
      const over = !!hit
      if (over === pointing) return
      pointing = over
      under.style.cursor = over ? 'pointer' : ''
    }
    const move = (e: { point: { x: number; y: number } }) => {
      if (!map.isMoving()) hover(isStill() ? undefined : at(e.point))
    }
    const clear = () => hover()
    map.on('render', draw)
    map.on('click', click)
    map.on('mousemove', move)
    map.on('movestart', clear)
    map.on('mouseout', clear)
    map.triggerRepaint()
    return () => {
      map.off('render', draw)
      map.off('click', click)
      map.off('mousemove', move)
      map.off('movestart', clear)
      map.off('mouseout', clear)
      hovered.current = undefined
      if (pointing) under.style.cursor = ''
      canvas.remove()
    }
  }, [map, isLoaded])
  useEffect(() => {
    held.current = undefined
  }, [marks])
  useEffect(() => {
    if (selected || route) inspected.current = undefined
    map?.triggerRepaint()
  }, [map, route, selected, shown, dark, indoorPaths, plan, storeys, tint, labels, without, named, marks, areas, shut])

  const needsMain = !reviewFifth || compareFourth
  const unbuilt = needsMain && built.error ? { retry: () => ask && build(ask) } : undefined
  const problem =
    shown && (fifth.error ? fifth : needsMain && main.error ? main : (unbuilt ?? (others.error ? others : undefined)))
  if (problem)
    return (
      <div
        role="status"
        data-map-chrome
        style={belowToolbar}
        className="absolute left-3 top-28 flex items-center gap-2 rounded-lg border bg-background p-2 text-xs shadow"
      >
        {fifth.error
          ? 'Floor 5'
          : needsMain && (main.error || unbuilt)
            ? storeyName(level)
            : 'The other buildings’ floors'}{' '}
        could not be opened
        <Button size="xs" variant="outline" onClick={problem.retry}>
          Retry
        </Button>
      </div>
    )
  const scenes = { main: mainScene, '14': sportScene, '11': labScene }
  // The floor button already names the floor chosen, while the map still shows the last one or the roof.
  if (shown && !scenes[venue]) return <OpeningFloor key={storeys[venue]} storey={storeys[venue]} />
  return null
}

/** Names the floor on its way, once it has taken long enough to notice. */
function OpeningFloor({ storey }: { storey: DisplayStorey }) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), HANDOFF_NOTE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    late && (
      <div
        role="status"
        data-map-chrome
        style={belowToolbar}
        className="pointer-events-none absolute left-3 top-28 rounded-lg border bg-background p-2 text-xs shadow"
      >
        Opening {storeyName(storey)}…
      </div>
    )
  )
}

/** The closed buildings, for the floors to stay behind those without them. */
export interface WholeBuildings {
  /** Those of the joined buildings that stand whole on a floor. */
  joined?: (storey: DisplayStorey) => Float32Array
  /** The ones that stand apart, which have no floors here. */
  apart?: Float32Array
  /** The roofs and decks under a floor, of the buildings that it opens. */
  under?: (storey: DisplayStorey) => Float32Array
}

/** Both together. They change with the look, the year and the doors, so rarely. */
function wholeOn(whole: ReadonlyRef<WholeBuildings>, storey: DisplayStorey) {
  let from: WholeBuildings = {}
  let all: Float32Array | undefined
  return () => {
    const { joined, apart } = whole.current ?? {}
    if (joined === from.joined && apart === from.apart) return all
    from = { joined, apart }
    const parts = [joined?.(storey), apart].filter((part) => !!part?.length) as Float32Array[]
    all = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0))
    parts.reduce((at, part) => (all!.set(part, at), at + part.length), 0)
    return all
  }
}

/** What is on the map and hides some of what stands outdoors: the roofs under a floor, and the ground there. */
function hidesOn(map: MapGL, whole: ReadonlyRef<WholeBuildings>, { storey, frame }: DisplayFloor) {
  const places = groundPlaces(dugIn)
  let heights: number[] = []
  let ground = new Float32Array()
  let from: { under?: WholeBuildings['under']; ground?: Float32Array } = {}
  let all: Float32Array | undefined
  const changed = groundChanges(map)
  const update = () => {
    if (!changed()) return
    const next = places.map((at, i) => map.queryTerrainElevation(at) || (heights[i] ?? 0))
    if (next.every((h, i) => Math.abs(h - heights[i]) < 0.05)) return
    heights = next
    ground = groundOver(frame, dugIn, places, next)
    map.triggerRepaint()
  }
  update()
  map.on('idle', update)
  return {
    current() {
      const { under } = whole.current ?? {}
      if (from.ground === ground && from.under === under) return all
      from = { under, ground }
      const roofs = under?.(storey) ?? new Float32Array()
      all = new Float32Array(roofs.length + ground.length)
      all.set(roofs)
      all.set(ground, roofs.length)
      return all
    },
    stop: () => void map.off('idle', update),
  }
}

/** The ground beside a floor of the joined buildings, read again whenever the map has settled. */
function groundBesideFloor(map: MapGL, { storey, frame }: DisplayFloor, dark: boolean) {
  const pieces = edgePoints(storey)
  const places = pieces.map((piece) => piece.map((point) => frame.at(...beside(point))))
  let heights: number[][] = []
  let around: FloorSurround | undefined
  const changed = groundChanges(map)
  const update = () => {
    if (!changed()) return
    // Zero is ground that is not here yet.
    const next = places.map((pair, i) => pair.map((at, k) => map.queryTerrainElevation(at) || (heights[i]?.[k] ?? 0)))
    if (around && next.every((pair, i) => pair.every((h, k) => Math.abs(h - heights[i][k]) < 0.02))) return
    heights = next
    around = floorSurround(
      frame,
      storey,
      dark,
      pieces,
      evened(pieces, next as [number, number][], (point) => besideWell(storey, point)),
    )
    map.triggerRepaint()
  }
  // A slow map is busy for long after its ground is there.
  let timer: ReturnType<typeof setTimeout> | undefined
  const early = () => {
    timer ??= setTimeout(() => {
      timer = undefined
      update()
    }, 400)
  }
  const settled = () => {
    map.off('render', early)
    clearTimeout(timer)
    update()
  }
  update()
  map.on('render', early)
  map.on('idle', settled)
  return {
    current: () => around,
    stop() {
      map.off('render', early)
      map.off('idle', settled)
      clearTimeout(timer)
    },
  }
}

function useVenueLayer(
  venue: Venue,
  shown: boolean,
  scene: DisplayFloor | undefined,
  theatre: Theatre,
  strength: number,
  held: RefObject<Map<Venue, DrawnFloor>>,
  standing?: ReadonlyRef<Float32Array | undefined>,
  whole?: ReadonlyRef<WholeBuildings>,
  dark = false,
  /** What hides the ground under the scene, where it is worked out already. */
  walls?: Float32Array<ArrayBuffer>,
) {
  const { map, isLoaded } = useMap()
  const count = useRef(0)
  useEffect(() => {
    if (!map || !isLoaded || !scene) return
    const drawn = held.current
    const ground = whole && groundBesideFloor(map, scene, dark)
    const hides = whole && hidesOn(map, whole, scene)
    const stop = () => {
      ground?.stop()
      hides?.stop()
    }
    const layer = floorLayer(
      `unbc-floor-${venue}-${count.current++}`,
      scene,
      campusShells[venue],
      () => standing?.current ?? undefined,
      whole && wholeOn(whole, scene.storey),
      ground?.current,
      hides?.current,
      walls,
    )
    const current = { scene, layer, previous: drawn.get(venue)?.layer }
    map.addLayer(layer)
    drawn.set(venue, current)
    if (!current.previous) return stop
    // Only a change of drawing retires a layer. Zooming back out keeps the buffers ready.
    const retire = () => {
      map.off('render', clear)
      const id = current.previous?.id
      current.previous = undefined
      if (id && map.getLayer(id)) map.removeLayer(id)
    }
    const clear = () => {
      if (!current.previous || floorReplaced(layer, current.previous)) retire()
    }
    map.on('render', clear)
    return () => {
      stop()
      retire()
    }
  }, [map, isLoaded, scene, venue, held, standing, whole, dark, walls])
  useEffect(() => {
    const floor = held.current.get(venue)
    floor?.layer.setShown(shown)
    if (!shown) floor?.previous?.setShown(false)
    floor?.layer.setTheatre(theatre)
    floor?.layer.setStrength(strength)
    floor?.previous?.setStrength(strength)
  }, [map, isLoaded, theatre, strength, shown, scene, venue, held])
  const gateOpen = useGateNow()
  const seenGate = useRef<FloorLayer>(undefined)
  useEffect(() => {
    const layer = held.current.get(venue)?.layer
    // A floor that comes has its gate as it should be. After that one sees it move.
    const soon = seenGate.current !== layer || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    layer?.setGates(gateOpen, soon)
    seenGate.current = layer
  }, [map, isLoaded, gateOpen, shown, scene, venue, held])
  useEffect(() => {
    if (!map || !isLoaded) return
    const drawn = held.current
    return () => {
      const last = drawn.get(venue)
      drawn.delete(venue)
      if (last && map.getLayer(last.layer.id)) map.removeLayer(last.layer.id)
    }
  }, [map, isLoaded, venue, held])
}
