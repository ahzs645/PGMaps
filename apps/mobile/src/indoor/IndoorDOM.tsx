'use dom'

import { useEffect, useRef, useState, type Ref } from 'react'
import { useDOMImperativeHandle, type DOMProps } from 'expo/dom'
import type { Floor, Visitor } from '@/pages/dev-indoor-maps/campus'
import { lowerHall } from '@/pages/dev-indoor-maps/lowerFloors'
import { indoors } from '@/pages/dev-indoor-maps/campusJourney'
import { groundReader, networkSlopes, type GroundHeight } from '@/pages/dev-indoor-maps/campusGround'
import grid from '@/pages/dev-indoor-maps/campus-ground.json'
import { drawingAppearance } from '@/pages/dev-indoor-maps/presentation'
import { isPoint } from '@/pages/dev-indoor-maps/hiddenPlaces'
import { visitorLabels } from '@/pages/dev-indoor-maps/roomLabels'
import { estimateWalk } from '@/lib/routeTools/indoorTiming'
import { describeWalk } from '@/pages/dev-indoor-maps/visitorTrip'
import { checkWalk, campusData, itinerary, loadCampus, located, openLink, solve } from './campus'
import { toByteArray } from 'base64-js'
import { campusStats, readStatsPacket } from '@/pages/dev-indoor-maps/campusStats'
import type { PlannedTrip } from '@/pages/dev-indoor-maps/planTrip'
import obstacles from '@/pages/dev-indoor-maps/route-obstacles.json?raw'
import { stepMap, type StepMap } from '@/pages/dev-indoor-maps/stepMap'
import { campusGrounds } from './grounds'
import { campusMarks } from './marks'
import { campusOffices } from './offices'
import { simulatedPreview } from '@/pages/dev-indoor-maps/live/preview'
import { campusWalks } from './walks'
import { isMainFloor, type SceneEvent, type Command, type Level, type WalksAsked } from './model'
import { floorScene, nativeFloor, nativeRoute, numberedRoom, visitorDrawing, visitorNumbers } from './nativeFloor'
import { useLiveAction } from '../components/useLiveAction'
import { openVisitor } from './visitor'
import { floorCanvas, type MeshOptions } from './floorCanvas'
import { floorCamera, screenPoint, type FloorHandle } from './meshCamera'
import type { FloorHit } from '@/pages/dev-indoor-maps/floorOverlay'

type Props = {
  dom?: DOMProps
  ref?: Ref<FloorHandle>
  mesh: MeshOptions
  rendered(level: Level | null): Promise<void>
  hit(target: FloorHit): Promise<void>
  plan: boolean
  /** Dark appearance draws the whole drawing, paper included, through the shared filter. */
  dark: boolean
  query: string
  /** The place on show, as `floor/number`, to say who is there. */
  place?: string
  /** The walking distances asked for (`WalksAsked`), as text so that only another request starts one. */
  walks?: string
  command?: { id: number; action: Command }
  level: Level
  drawing: boolean
  slopes: boolean
  loadGround(): Promise<string>
  loadSteps(): Promise<string>
  loadDetails(level: Floor): Promise<string>
  load(): Promise<string>
  report(event: SceneEvent): Promise<void>
}

function mount(
  host: HTMLElement,
  bundle: Awaited<ReturnType<typeof openVisitor>>,
  send: (event: SceneEvent) => void,
  surface: ReturnType<typeof floorCanvas>,
  loadGround: Props['loadGround'],
  loadSteps: Props['loadSteps'],
) {
  const { drawings, worker } = bundle
  const campus = loadCampus(bundle.campus)
  const locations = visitorNumbers(campus)
  const offices = campusOffices(campus, locations, located)
  const marks = campusMarks(campus, located)
  const listed = { offices: offices.browse(), marks: marks.marks }
  send({ type: 'ready', data: campusData(campus, visitorDrawing(drawings.campus), listed) })
  surface.places(marks.marks)
  send({ type: 'grounds', source: campusGrounds() })
  // Keep just the active scene. Switching theatre detail or returning from
  // the optional drawing reuses the decoded triangles without a second read.
  let prepared: ReturnType<typeof floorScene> | undefined
  let heights: Promise<GroundHeight | undefined> | undefined
  // Floor-only visits never open the ground file. A missing grid must not disable directions.
  function ground() {
    return (heights ??= loadGround()
      .then((bytes) => groundReader(grid, toByteArray(bytes)))
      .catch(() => {
        heights = undefined
        return undefined
      }))
  }
  // The walking network with every hallway, for the plain steps and the walking distances.
  let packet: Promise<ReturnType<typeof readStatsPacket>> | undefined
  const network = () =>
    (packet ??= loadSteps()
      .then((bytes) => readStatsPacket(toByteArray(bytes), campus.manifest))
      .catch((error) => {
        packet = undefined
        throw error
      }))
  let figures: Promise<{ stats: ReturnType<typeof campusStats>; walks: ReturnType<typeof campusWalks> }> | undefined
  const measured = () =>
    (figures ??= network()
      .then((bytes) => {
        const stats = campusStats(bytes)
        return { stats, walks: campusWalks(campus, stats, locations, marks.marks, located) }
      })
      .catch((error) => {
        figures = undefined
        throw error
      }))
  const quietly = () =>
    measured().then(
      ({ stats }) => stats,
      () => undefined,
    )
  let around: Promise<StepMap | undefined> | undefined
  // Read with the first directions. Without it a trip keeps the visitor's own steps.
  function steps() {
    return (around ??= network()
      .then((bytes) => stepMap(bytes, JSON.parse(obstacles)))
      .catch(() => {
        around = undefined
        return undefined
      }))
  }
  let sought = ''
  let view: Visitor | undefined
  let drawing = false
  let rooms = false
  let route: PlannedTrip | undefined
  let request: AbortController | undefined
  let checking: AbortController | undefined
  let level: Floor = '1'
  let plan = false
  let guiding = false
  /** A followed step brings its own angle; the drawing's returns with the end of it. */
  function follow(next: boolean) {
    if (guiding === next) return
    guiding = next
    if (!next) view?.setPlan(plan)
  }
  // Directions are a method of the pinned visitor. Browsing the native map
  // and searching its directory do not need its WebGL context or scene worker.
  function visitor() {
    if (view) return view
    view = campus.mount(
      host,
      (status) => send({ type: 'status', status }),
      (place) => !isPoint(place) && send({ type: 'pick', place: located(campus.directory.get(place.key) ?? place) }),
      (next) => {
        level = next
        if (drawing) send({ type: 'floor', level })
      },
      () => {},
      visitorLabels((floor, number) => campus.directory.pick(number, floor)?.description),
    )
    view.setPlan(plan)
    return view
  }
  // The visitor marks its host `data-layer="interior"` once rooms are drawn rather than the outline.
  const layers = new MutationObserver(() => {
    const drawn = (host.querySelector<HTMLElement>('[data-layer]') ?? host).dataset.layer === 'interior'
    if (drawn !== rooms) send({ type: 'rooms', drawn: (rooms = drawn) })
  })
  layers.observe(host, { attributes: true, subtree: true, attributeFilter: ['data-layer'] })

  function clear() {
    checking?.abort()
    request?.abort()
    request = undefined
    route = undefined
    surface.route()
    view?.clearRoute()
    follow(false)
  }
  return {
    dispose() {
      layers.disconnect()
      checking?.abort()
      request?.abort()
      view?.dispose()
      host.replaceChildren()
    },
    async slopes() {
      const height = await ground()
      send({ type: 'slopes', lines: height ? networkSlopes(campus.network, height).lines : undefined })
    },
    drawing(value: boolean, floor: Level) {
      drawing = value
      if (!drawing || !isMainFloor(floor)) return
      const drawingView = visitor()
      if (floor !== level && !route) drawingView.setFloor(floor)
    },
    async prepare(floor: Level, steps: boolean, load: Props['loadDetails'], signal: AbortSignal) {
      try {
        if (prepared?.storey !== floor) {
          const bytes = isMainFloor(floor) ? toByteArray(await load(floor)) : undefined
          if (signal.aborted) return
          prepared = floorScene(campus, floor, drawings, bytes, locations)
        }
        const vector = nativeFloor(prepared, steps)
        surface.prepare(prepared)
        send({ type: 'native', level: floor, floor: vector })
      } catch {
        if (!signal.aborted) send({ type: 'native', level: floor })
      }
    },
    mode(value: boolean) {
      plan = value
      if (!guiding) view?.setPlan(value)
    },
    async search(query: string) {
      sought = query
      const lookup = offices.lookup(query)
      const found = lookup.code ? [] : marks.search(lookup.term)
      const results = { type: 'results', query, ...lookup } as const
      send({ ...results, marks: found.map((mark) => marks.found(mark)) })
      if (!found.some(marks.measured)) return
      const stats = await quietly()
      if (stats && sought === query) send({ ...results, marks: found.map((mark) => marks.found(mark, stats)) })
    },
    async here(key: string) {
      if (!key.startsWith('mark/')) return send({ type: 'here', ...offices.here(key) })
      const id = key.slice(5)
      const mark = marks.marks.find((item) => item.id === id)
      const stats = mark && marks.measured(mark) ? await quietly() : undefined
      send({ type: 'here', key, ...marks.here(id, stats) })
    },
    async walks(asked: string) {
      const wanted = JSON.parse(asked) as WalksAsked
      try {
        const { walks } = await measured()
        send({ type: 'walks', asked, closest: walks.closest(wanted), colours: walks.colours(wanted) })
      } catch {
        send({ type: 'walks', asked, error: true })
      }
    },
    async run({ id, action }: NonNullable<Props['command']>) {
      switch (action.type) {
        case 'open': {
          const asked = openLink({ ...campus, modelRooms: locations }, action.query)
          if (asked) send(asked)
          break
        }
        case 'simulation': {
          const { query } = action
          const stats = await quietly()
          try {
            send({ type: 'simulation', query, data: stats ? simulatedPreview(stats, query) : null })
          } catch {
            send({ type: 'simulation', query, data: null })
          }
          break
        }
        case 'cancelCheck':
          checking?.abort()
          break
        case 'check': {
          checking?.abort()
          const controller = new AbortController()
          checking = controller
          try {
            const preview = checkWalk(campus, action.input, action.change)
            const trip = await solve(
              campus,
              { directions: (...args) => visitor().directions(...args) },
              preview.input,
              controller.signal,
              { worker, stepMap: await steps() },
            )
            if (!controller.signal.aborted)
              send({
                type: 'checked',
                id,
                preview: {
                  ...preview,
                  ...describeWalk(trip, action.slower),
                  input: { ...preview.input, stop: trip.stop?.key },
                  label: trip.stop?.label ?? preview.label,
                },
              })
          } catch (error) {
            if (!controller.signal.aborted)
              send({
                type: 'checked',
                id,
                error: error instanceof Error ? error.message : 'Could not check this walk.',
              })
          }
          break
        }
        case 'route': {
          clear()
          const controller = new AbortController()
          request = controller
          try {
            const trip = await solve(
              campus,
              { directions: (...args) => visitor().directions(...args) },
              action.input,
              controller.signal,
              { worker, stepMap: await steps() },
            )
            if (controller.signal.aborted) return
            if (!trip.steps.length) throw Error('Choose two different destinations.')
            const { floors } = trip
            const height = trip.overview?.walks.length ? await ground() : undefined
            if (controller.signal.aborted) return
            route = trip
            surface.route(floors)
            trip.show()
            const directions = itinerary(trip, action.input, height)
            const service = offices.service(action.input.to, trip.departure, directions.guide[0].left.seconds / 60)
            const { metres, transfer } = directions.guide[0].left
            const slowerService = offices.service(
              action.input.to,
              trip.departure,
              estimateWalk(metres, transfer, true).seconds / 60,
            )
            send({ type: 'route', id, trip: { ...directions, service, slowerService, floors: nativeRoute(floors) } })
          } catch (error) {
            if (!controller.signal.aborted)
              send({
                type: 'route',
                id,
                contact: offices.service(action.input.to),
                error: error instanceof Error ? error.message : 'No route available.',
              })
          }
          break
        }
        case 'show':
          route?.show(action.index, action.guide)
          follow(!!action.guide)
          break
        case 'clear':
          clear()
          break
        case 'room': {
          const place = numberedRoom(campus, action.level, action.number)
          if (place) send({ type: 'pick', place: located(place) })
          else {
            const location = locations.find((r) => r.floor === action.level && r.number === action.number)
            if (location) send({ type: 'location', location })
          }
          break
        }
        case 'path':
          send({ type: 'pick', place: campus.network.onEdge(action.edge, action.point) })
          break
        case 'fit':
          if (drawing) visitor().fit()
          break
        case 'floor':
          clear()
          // The floor already open may still be under the roofs, when only a closer view shows it.
          if (drawing) {
            if (action.level === level && !rooms) visitor().zoom(2)
            visitor().setFloor(action.level)
          }
          break
        case 'building':
          clear()
          if (drawing) visitor().focusBuilding(action.id)
          break
        case 'focus':
          clear()
          if (drawing && indoors(action.place) && !lowerHall(action.place)) visitor().focus(action.place.key)
          break
      }
    },
  }
}

export default function IndoorDOM({
  ref,
  load,
  loadDetails,
  loadGround,
  loadSteps,
  slopes,
  report,
  plan,
  dark,
  query,
  place,
  walks,
  command,
  level,
  drawing,
  mesh,
  rendered,
  hit,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const surface = useRef<ReturnType<typeof floorCanvas> | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const show = useLiveAction(rendered)
  const choose = useLiveAction(hit)
  useDOMImperativeHandle<FloorHandle>(
    ref ?? null,
    () => ({
      camera: (frame) => surface.current?.camera(floorCamera(frame) ? frame : null),
      tap: (point) => {
        if (screenPoint(point)) surface.current?.tap(point)
      },
    }),
    [],
  )
  useEffect(() => {
    const layer = floorCanvas(
      canvas.current!,
      overlay.current!,
      (level) => void show(level ?? null),
      (item) => void choose(item),
    )
    surface.current = layer
    return () => {
      layer.dispose()
      surface.current = null
    }
  }, [show, choose])
  const { enabled, real, theatre, selected, following, dark: mapDark, marks, fills, labelsOff } = mesh
  useEffect(() => {
    surface.current?.update({ enabled, real, theatre, selected, following, dark: mapDark, marks, fills, labelsOff })
  }, [enabled, real, theatre, selected, following, mapDark, marks, fills, labelsOff])
  const [scene, setScene] = useState<ReturnType<typeof mount>>()
  // The DOM bridge creates new prop wrappers for each update. A new query
  // must not reopen the visitor, decode a floor or repeat a route request.
  const read = useLiveAction(load)
  const details = useLiveAction(loadDetails)
  const ground = useLiveAction(loadGround)
  const around = useLiveAction(loadSteps)
  const latest = useLiveAction(report)
  const fail = useLiveAction(
    (error: unknown) =>
      void latest({
        type: 'failure',
        message: error instanceof Error ? error.message : 'Unable to load the campus map.',
      }),
  )
  useEffect(() => {
    const lifetime = new AbortController()
    let current: ReturnType<typeof mount> | undefined
    const send = (event: SceneEvent) => {
      if (!lifetime.signal.aborted) void latest(event)
    }
    void read()
      .then((data) => openVisitor(data, lifetime.signal))
      .then((bundle) => {
        if (lifetime.signal.aborted) return
        current = mount(host.current!, bundle, send, surface.current!, ground, around)
        send({ type: 'notices', text: bundle.notices })
        setScene(current)
      })
      .catch((error) => {
        if (!lifetime.signal.aborted) fail(error)
      })
    return () => {
      current?.dispose()
      lifetime.abort()
    }
  }, [latest, read, fail, ground, around])
  useEffect(() => {
    if (scene && slopes) void scene.slopes().catch(() => latest({ type: 'slopes' }))
  }, [scene, slopes, latest])
  useEffect(() => {
    if (!scene) return
    try {
      scene.drawing(drawing, level)
    } catch (error) {
      fail(error)
    }
  }, [scene, drawing, level, fail])
  const steps = theatre !== 'flat'
  useEffect(() => {
    if (!scene || drawing) return
    const request = new AbortController()
    void scene.prepare(level, steps, details, request.signal)
    return () => request.abort()
  }, [scene, level, steps, drawing, details])
  useEffect(() => scene?.mode(plan), [scene, plan])
  useEffect(() => {
    void scene?.search(query)
  }, [scene, query])
  useEffect(() => {
    if (place) void scene?.here(place)
  }, [scene, place])
  useEffect(() => {
    if (walks) void scene?.walks(walks)
  }, [scene, walks])
  const id = command?.id
  const dispatch = useLiveAction((current: ReturnType<typeof mount>) => {
    if (command) void current.run(command).catch(fail)
  })
  useEffect(() => {
    if (scene && id !== undefined) dispatch(scene)
  }, [scene, id, dispatch])
  const { paper, filter } = drawingAppearance(dark)
  return (
    <>
      <style>{`html,body,#root {margin:0;overflow:hidden;background:transparent}
        .floor-canvas {position:fixed;inset:0;width:100%;height:100%;visibility:hidden;pointer-events:none}`}</style>
      <canvas className="floor-canvas" ref={canvas} aria-hidden />
      <canvas className="floor-canvas" ref={overlay} aria-hidden />
      <div
        style={{ position: 'fixed', inset: 0, background: paper, filter, visibility: drawing ? 'visible' : 'hidden' }}
      >
        <div ref={host} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} />
      </div>
    </>
  )
}
