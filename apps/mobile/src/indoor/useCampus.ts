import { useEffect, useMemo, useRef, useState } from 'react'
import { choiceAtPace, guideAtPace } from '@/lib/routeTools/indoorTiming'
import { resumeInstruction, routeChanged } from '@/pages/dev-indoor-maps/instructionLink'
import { remainingStop, returnWalk, type VisitChange } from '@/pages/dev-indoor-maps/routeHelp'
import { liveQuery, type Simulation } from '@/pages/dev-indoor-maps/live/preview'
import { tripRestrictions } from '@/pages/dev-indoor-maps/closureLink'
import { isLanding } from '@/pages/dev-indoor-maps/guideStep'
import { useLanding } from '@/pages/dev-indoor-maps/useLanding'
import type { NetworkSlopes } from '@/pages/dev-indoor-maps/campusGround'
import type { Theatre } from '@/pages/dev-indoor-maps/hallFrames'
import { lowerHall } from '@/pages/dev-indoor-maps/lowerFloors'
import type { ModelRoom } from '@/pages/dev-indoor-maps/modelNumbers'
import { DEFAULT_INDOOR_VIEW } from '@/pages/dev-indoor-maps/presentation'
import type { FigureTarget } from '@/pages/dev-indoor-maps/campusStatsLink'
import type { NativeFloor } from './nativeFloor'
import { haptic } from '../components/haptics'
import { useSheetSearch } from '../components/native/Sheet'
import {
  destinationId,
  isMainFloor,
  levelOf,
  stepAngle,
  stepView,
  type CampusData,
  type Command,
  type Destination,
  type Level,
  type Floor,
  type IndoorLink,
  type FacilityLevel,
  type FieldMark,
  type Mode,
  type Occupants,
  type OfficeRow,
  type Panel,
  type Profile,
  type RouteInput,
  type SceneEvent,
  type Trip,
  type WalksAsked,
  type WalkPreview,
} from './model'

export function useCampus(link: IndoorLink | undefined, dark: boolean) {
  const [data, setData] = useState<CampusData>()
  const [failure, fail] = useState('')
  const [notices, setNotices] = useState('')
  const [loading, setLoading] = useState(true)
  // Keep every routine pan, pitch and room tap in MapLibre Native.
  const [webMesh, setWebMesh] = useState(false)
  const [exterior, setExterior] = useState(false)
  const [inspection, inspect] = useState<string>()
  const [theatre, setTheatre] = useState<Theatre>('flat')
  const [rendered, setRendered] = useState<Level | null>(null)
  const [manualDrawing, preferDrawing] = useState(false)
  const [failedFloor, unavailable] = useState<Level>()
  const [nativeFloor, setNativeFloor] = useState<NativeFloor>()
  const [drawingError, drawingFailed] = useState('')
  const [location, setLocation] = useState<ModelRoom>()
  const [mark, setMark] = useState<FieldMark>()
  /** The safety points and the reserved parking, which the map leaves out until they are asked for. */
  const [safety, setSafety] = useState(false)
  const [grounds, setGrounds] = useState<string>()
  /** The walking paths outdoors, which stay off the map until they are asked for, as on the web. */
  const [outdoorPaths, showOutdoorPaths] = useState(false)
  /** What the rooms are coloured by, in place of what they are for. */
  const [tinted, tint] = useState<'study' | FigureTarget>()
  const [avoids, setAvoids] = useState(false)
  const [simulation, setSimulation] = useState<{ query: string; data?: Simulation | null }>(() => ({
    query: liveQuery(''),
  }))
  const [walks, setWalks] = useState<Extract<SceneEvent, { type: 'walks' }>>()
  const [studyId, setStudyId] = useState<number>()
  const [leaving, setLeaving] = useState<string>()
  const [building, focusBuilding] = useState<string>()
  const [mode, setMode] = useState<Mode>(DEFAULT_INDOOR_VIEW)
  const [inside, setInside] = useState<'plan' | '3d'>('3d')
  const [floor, setFloor] = useState<Floor>('1')
  const [rooms, setRooms] = useState(false)
  const [facility, setFacility] = useState<FacilityLevel>()
  const [facilityReady, setFacilityReady] = useState(false)
  const [refit, fitFacility] = useState(0)
  const level = facility ?? floor
  function enterLevel(next?: Level) {
    focusBuilding(undefined)
    inspect(undefined)
    setLocation(undefined)
    setMark(undefined)
    if (next && isMainFloor(next)) setFloor(next)
    if (!next || isMainFloor(next)) {
      setFacility(undefined)
      setFacilityReady(false)
    } else setFacility(next)
  }
  const [reset, fit] = useState(0)
  const [panel, setPanel] = useState<Panel>()
  const [preview, setPreview] = useState<WalkPreview>()
  const [checking, setChecking] = useState(false)
  const checkId = useRef<number | undefined>(undefined)
  const [query, search] = useState('')
  const field = useSheetSearch('')
  const [results, setResults] = useState<Extract<SceneEvent, { type: 'results' }>>()
  const [occupants, setOccupants] = useState<Occupants>()
  const [from, setFrom] = useState<Destination>()
  const [to, setTo] = useState<Destination>()
  const [profile, setProfile] = useState<Profile>('walk')
  const [outside, setOutside] = useState(false)
  const [lift, setLift] = useState(false)
  const [ownExclusions, setExcluded] = useState<string[]>([])
  const [avoiding, setAvoiding] = useState<string[]>([])
  const excluded = [...new Set([...ownExclusions, ...avoiding])]
  const [closed, setClosed] = useState<RouteInput['closed']>()
  const [shelter, setShelter] = useState(false)
  const [slopes, showSlopes] = useState(false)
  const [grades, setGrades] = useState<NetworkSlopes['lines'] | null>()
  const [standard, setTrip] = useState<Trip>()
  const [slower, setSlower] = useState(false)
  const trip = useMemo(
    () =>
      standard && slower
        ? {
            ...standard,
            guide: guideAtPace(standard.guide, true),
            alternative: choiceAtPace(standard.alternative, true),
            service: standard.slowerService,
          }
        : standard,
    [standard, slower],
  )
  const [contact, setContact] = useState<Trip['service']>()
  const [index, setIndex] = useState<number>()
  /** Whether the floor a lift or stair reaches has taken the place of the one it leaves. */
  const [arrived, setArrived] = useState(false)
  const [reframe, again] = useState(0)
  const transfer = index === undefined ? undefined : standard?.guide[index]
  const previewFloor = useLanding(
    transfer,
    (next) => {
      enterLevel(next)
      setArrived(transfer?.to === next)
    },
    reframe,
  )
  /** The angle to go back to after a trip, which chooses its own while it is followed. */
  const angle = useRef<'plan' | '3d' | undefined>(undefined)
  function leaveGuide() {
    const before = angle.current ?? inside
    angle.current = undefined
    setInside(before)
    setArrived(false)
    return before
  }
  const [error, setError] = useState('')
  const [routing, setRouting] = useState(false)
  const [command, setCommand] = useState<{ id: number; action: Command }>()
  const serial = useRef(0)
  const pending = useRef<number | undefined>(undefined)
  /** The step a link asks for, until its trip is found. */
  const linkedStep = useRef<{ index: number; ref?: string } | undefined>(undefined)
  function send(action: Command) {
    const id = ++serial.current
    setCommand({ id, action })
    return id
  }
  function cancelCheck() {
    if (checkId.current !== undefined) send({ type: 'cancelCheck' })
    checkId.current = undefined
    setChecking(false)
    setPreview(undefined)
    setError('')
  }
  function check(change: VisitChange) {
    if (!from || !to || !trip) return
    setError('')
    setPreview(undefined)
    setChecking(true)
    checkId.current = send({
      type: 'check',
      slower,
      change,
      input: {
        from,
        to,
        profile,
        lift,
        outside,
        shelter,
        closed,
        excluded,
        at: leaving,
        stop: remainingStop(trip.stop, index),
      },
    })
  }
  function confirmCheck() {
    if (!preview) return
    const { input, avoid } = preview
    if (avoid && 'door' in avoid) setAvoiding([...avoiding, avoid.door])
    if (avoid && 'lift' in avoid) setClosed(input.closed)
    route(input)
  }
  function simulate(query = simulation.query) {
    const next = liveQuery(query)
    open('live')
    setSimulation({ query: next })
    send({ type: 'simulation', query: next })
  }
  function open(next?: Panel) {
    cancelCheck()
    field.set('')
    search('')
    setPanel(next)
  }
  function clear() {
    linkedStep.current = undefined
    cancelCheck()
    inspect(undefined)
    setLocation(undefined)
    setMark(undefined)
    pending.current = undefined
    setRouting(false)
    setTrip(undefined)
    setContact(undefined)
    setIndex(undefined)
    leaveGuide()
    setError('')
    send({ type: 'clear' })
  }
  function locate(item: ModelRoom) {
    clear()
    setFrom(undefined)
    setTo(undefined)
    enterLevel(item.floor)
    setLocation(item)
    setMode(inside)
    open()
    haptic.select()
  }
  function choose(place: Destination) {
    clear()
    if (panel === 'from' || panel === 'to') {
      if (panel === 'from') setFrom(place)
      else setTo(place)
      open('directions')
    } else {
      setFrom(undefined)
      setTo(place)
      enterLevel(levelOf(place))
      setMode(levelOf(place) ? inside : 'campus')
      open()
      send({ type: 'focus', place })
    }
    haptic.select()
  }
  /** A mark opens where it stands. As an end of a trip it is the place directions to it lead to. */
  function chooseMark(id: string, way?: Destination) {
    const item = data?.marks.find((other) => other.id === id)
    if (!item || trip || routing) return
    if (panel === 'from' || panel === 'to') {
      if (way) choose(way)
      return
    }
    clear()
    setFrom(undefined)
    setTo(undefined)
    enterLevel(item.level)
    setMark(item)
    setMode(item.level ? inside : 'campus')
    open()
    haptic.select()
  }
  /** The floor with most of the study rooms, each coloured by when it is free. */
  function openStudy() {
    if (trip || routing) return
    tint('study')
    if (level !== '2' && level !== '3') changeLevel('2')
    else if (mode === 'campus') setMode(inside)
    open('study')
  }
  function colourRooms(target?: FigureTarget) {
    tint(target)
    if (target && mode === 'campus' && !trip) setMode(inside)
  }
  /** An office opens at its room. For an end of a trip it has to be somewhere directions can lead. */
  function chooseOffice(row: OfficeRow) {
    if (panel === 'from' || panel === 'to') {
      const goal = row.place ?? row.way
      if (goal) choose(goal)
    } else if (row.place) choose(row.place)
    else if (row.location) locate(row.location)
  }
  function enter(id: string) {
    if (routing || trip) return
    if (id === 'P01' && data) return choose(data.suggestions.find((p) => destinationId(p) === 'P01')!)
    clear()
    setTo(undefined)
    setFrom(undefined)
    setMode(inside)
    if (id === '14' || id === '11') enterLevel(id === '14' ? '14-2' : '11-1')
    else {
      const destination = data?.buildings.find((b) => b.id === id)
      enterLevel(destination?.floors?.includes(floor) ? floor : (destination?.initial ?? floor))
      focusBuilding(id)
      send({ type: 'building', id })
    }
  }
  function changeLevel(next: Level) {
    if (trip || routing) return
    setFrom(undefined)
    setTo(undefined)
    enterLevel(next)
    if (isMainFloor(next)) {
      send({ type: 'floor', level: next })
    }
    setMode(inside)
    haptic.select()
  }
  function changeMode(next: Mode) {
    inspect(undefined)
    if (next === 'campus') setLocation(undefined)
    if (mark && !mark.level !== (next === 'campus')) setMark(undefined)
    if (next !== 'campus') setInside(next)
    setMode(next)
    haptic.select()
  }
  function route(input: RouteInput, resetTripRestrictions = false) {
    if (destinationId(input.from) === destinationId(input.to)) {
      setError('Choose a different destination.')
      return
    }
    clear()
    setFrom(input.from)
    setTo(input.to)
    setProfile(input.profile)
    setLift(input.lift)
    setOutside(input.outside)
    setRouting(true)
    if (input.shelter !== undefined) setShelter(input.shelter)
    pending.current = send({
      type: 'route',
      input: {
        at: leaving,
        closed,
        shelter,
        ...input,
        excluded: resetTripRestrictions ? ownExclusions : [...new Set([...excluded, ...(input.excluded ?? [])])],
      },
    })
  }
  function switchWalk() {
    if (from && to && trip?.alternative) route({ from, to, profile, lift, outside, shelter: trip.alternative.shelter })
  }
  function show(next?: number) {
    if (!trip || (next !== undefined && !trip.steps[next])) return
    // First: it may cancel a check, and the map gets only the last command of a render.
    open()
    setIndex(next)
    enterLevel(next === undefined && trip.overview ? undefined : trip.steps[next ?? 0]?.level)
    if (next === undefined) {
      setMode(stepView(trip, next, leaveGuide()))
      send({ type: 'show' })
    } else {
      // The camera follows once the step's cards are laid out (`useFollowing`).
      angle.current ??= inside
      const view = stepAngle(trip, next)
      setInside(view)
      setMode(stepView(trip, next, view))
      setArrived(false)
      again((n) => n + 1)
    }
    haptic.select()
  }
  /** The map and the floor menu both keep the current step when it crosses this floor. */
  function showFloor(next: Level, first?: number) {
    if (!trip) return changeLevel(next)
    if (isLanding(transfer, next)) return previewFloor(next)
    const step = first ?? trip.steps.findIndex((step) => step.level === next)
    if (step >= 0) show(step)
  }
  function closePanel() {
    if (routing) clear()
    open()
  }
  async function report(event: SceneEvent) {
    switch (event.type) {
      case 'native':
        if (event.level !== level) return
        unavailable(event.floor ? undefined : event.level)
        setNativeFloor(event.floor)
        break
      case 'ready':
        setData(event.data)
        if (link?.query) send({ type: 'open', query: link.query })
        break
      case 'opened':
        if (event.route) {
          setLeaving(event.route.at)
          setAvoiding(event.route.excluded ?? [])
          setClosed(event.route.closed)
          route(event.route)
          linkedStep.current = event.index === undefined ? undefined : { index: event.index, ref: event.stepRef }
        } else {
          setFrom(event.from)
          open('to')
        }
        break
      case 'grounds':
        setGrounds(event.source)
        break
      case 'slopes':
        setGrades(event.lines ?? null)
        break
      case 'notices':
        setNotices(event.text)
        break
      case 'failure':
        fail(event.message)
        break
      case 'status':
        drawingFailed(
          event.status === 'failed' || event.status === 'unavailable'
            ? 'The floor drawing could not be displayed.'
            : '',
        )
        setLoading(event.status !== 'ready')
        break
      case 'floor':
        setFloor(event.level)
        break
      case 'rooms':
        setRooms(event.drawn)
        break
      case 'location':
        if (!trip && !routing) locate(event.location)
        break
      case 'pick':
        if (!trip && !routing) choose(event.place)
        break
      case 'results':
        setResults(event)
        break
      case 'here':
        setOccupants(event)
        break
      case 'openStudy':
        openStudy()
        break
      case 'openSimulation':
        simulate(event.query)
        break
      case 'simulation':
        setSimulation((current) => (current.query === event.query ? { query: event.query, data: event.data } : current))
        break
      case 'walks':
        setWalks(event)
        break
      case 'checked':
        if (event.id !== checkId.current) return
        checkId.current = undefined
        setChecking(false)
        setPreview(event.preview)
        setError(event.error ?? '')
        break
      case 'route': {
        if (event.id !== pending.current) return
        pending.current = undefined
        setRouting(false)
        if (!event.trip) {
          setContact(event.contact)
          setPanel('directions')
          setError(event.error || 'No route available.')
          haptic.refused()
          return
        }
        const bookmark = linkedStep.current
        const step = resumeInstruction(event.trip.guide, bookmark?.index, bookmark?.ref)
        setTrip(
          bookmark && step === undefined
            ? { ...event.trip, notices: [routeChanged, ...event.trip.notices] }
            : event.trip,
        )
        enterLevel(event.trip.overview ? undefined : event.trip.steps[0]?.level)
        setMode(stepView(event.trip, undefined, inside))
        if (step !== undefined) {
          setIndex(step)
          enterLevel(event.trip.steps[step].level)
          angle.current ??= inside
          const view = stepAngle(event.trip, step)
          setInside(view)
          setMode(stepView(event.trip, step, view))
        }
        linkedStep.current = undefined
        open()
        haptic.done()
      }
    }
  }
  // Never draw a journey from another floor across this one. If the route
  // worker could not establish a level, let the original visitor guide it.
  const routeFallback =
    trip &&
    mode !== 'campus' &&
    trip.steps.some((step) => step.level === level) &&
    !trip.floors?.lines.some((line) => line.level === level) &&
    !(index !== undefined && trip.floors?.steps[index]?.level === level)
  // The separate visitor only knows Building 10 on B. Keep both ends
  // of a lower-floor transfer on the integrated campus drawing.
  const integratedOnly = level === 'B' || !!lowerHall(from) || !!lowerHall(to)
  const drawing = !integratedOnly && (manualDrawing || failedFloor === level || !!routeFallback)
  const native = !drawing && nativeFloor?.level === level ? nativeFloor : undefined
  const ending = panel === 'from' || panel === 'to'
  const locations =
    results?.query !== query
      ? []
      : ending
        ? results.locations.filter((room) => room.way)
        : results.locations.filter((room) => !drawing || room.floor === 'B')
  /** The place on show, as the directory is asked about it. */
  const place = trip
    ? undefined
    : mark
      ? 'mark/' + mark.id
      : location
        ? location.floor + '/' + location.number
        : to && ('key' in to ? to.floor + '/' + to.name : 'level' in to ? to.level + '/' + to.id : undefined)
  const here = occupants && occupants.key === place ? occupants : undefined
  /** Where directions to the place on show end, and where those from it start. */
  const goal = to ?? here?.way
  const colour = tinted === 'study' || trip ? undefined : tinted
  const measuring = panel === 'walks' && !!place
  const asked: WalksAsked | undefined =
    measuring || colour
      ? { place: measuring ? place : undefined, profile: avoids ? 'nosteps' : 'walk', colour, dark }
      : undefined
  const walksAsked = asked && JSON.stringify(asked)
  // The colours stay while another place is measured.
  const shown = walks && asked && (JSON.parse(walks.asked) as WalksAsked)
  const coloured = shown && shown.colour === colour && shown.dark === dark && shown.profile === asked.profile
  const offices =
    results?.query === query && query.trim() && !(ending && (results.code || results.mapOnly))
      ? results.offices.filter((row) => !ending || row.place || row.way)
      : []
  const marks =
    results?.query === query
      ? results.marks.flatMap(({ id, way }) => {
          const item = data?.marks.find((other) => other.id === id)
          return item && (!ending || way) ? [{ ...item, way }] : []
        })
      : []
  const busy = !data || (mode !== 'campus' && (drawing ? (facility ? !facilityReady : loading) : !native))
  useEffect(() => {
    if (!busy) return
    const timeout = setTimeout(() => {
      if (data && !drawing) unavailable(level)
      else fail('The campus map took too long to open.')
    }, 30000)
    return () => clearTimeout(timeout)
  }, [busy, data, drawing, level])
  return {
    data,
    failure:
      failure ||
      (integratedOnly && failedFloor === level && mode !== 'campus'
        ? 'The campus floor for this level could not be displayed.'
        : drawing && !facility && mode !== 'campus'
          ? drawingError
          : ''),
    integratedOnly,
    native,
    drawing,
    webMesh,
    setWebMesh,
    exterior,
    setExterior,
    inspection,
    inspect: (room: string) => {
      if (trip || routing) return
      clear()
      setFrom(undefined)
      setTo(undefined)
      inspect(room)
      haptic.select()
    },
    theatre,
    setTheatre,
    rendered,
    setRendered,
    location,
    locate,
    locations,
    place,
    here,
    offices,
    chooseOffice,
    goal,
    mark,
    marks,
    chooseMark,
    safety,
    setSafety,
    grounds,
    outdoorPaths,
    showOutdoorPaths,
    tinted: trip ? undefined : tinted,
    clearTint: () => tint(undefined),
    colourRooms,
    openStudy,
    studyId,
    openRoom: (id: number) => {
      setStudyId(id)
      open('room')
    },
    avoids,
    setAvoids,
    simulation,
    simulate,
    walksAsked,
    walks: walks?.asked === walksAsked ? walks : undefined,
    colours: coloured ? walks?.colours : undefined,
    leaving,
    setLeaving: (at?: string) => {
      clear()
      setLeaving(at)
    },
    /** A trip asked for from the closest places, with the stairs left out when they were for the figures. */
    walkBetween: (a: Destination, b: Destination) => {
      // Where a trip that cannot be made says why.
      open('directions')
      route({ from: a, to: b, profile: avoids ? 'nosteps' : 'walk', outside: false, lift: false })
    },
    building,
    toggleDrawing: () => {
      inspect(undefined)
      setLocation(undefined)
      setFacilityReady(false)
      if (drawing) {
        unavailable(undefined)
        preferDrawing(false)
        drawingFailed('')
        fail('')
      } else preferDrawing(true)
      open()
    },
    notices,
    loading: busy,
    mode,
    inside,
    level,
    rooms,
    panel,
    query,
    field,
    search,
    editSign: (value: string) => {
      cancelCheck()
      search(value)
    },
    check,
    confirmCheck,
    preview,
    checking,
    facility,
    refit,
    facilityReady,
    ready: async (message?: string) => {
      if (message) fail(message)
      else setFacilityReady(true)
    },
    pick: async (id: string) => {
      const place = data?.facilities.find((p) => p.id === id)
      if (place && !trip && !routing) choose(place)
    },
    suggestion: results?.query === query && !marks.length ? results.suggestion : undefined,
    roomFirst: results?.query === query && results.roomFirst,
    mapOnly: results?.query === query ? results.mapOnly : undefined,
    results: query.trim() ? (results?.query === query ? results.places : undefined) : data?.suggestions,
    from,
    to,
    profile,
    outside,
    lift,
    excluded,
    allowEntrance: (room: string, allowed: boolean) => {
      clear()
      if (allowed) setAvoiding((previous) => previous.filter((item) => item !== room))
      setExcluded((previous) => {
        const next = new Set(previous)
        if (allowed) next.delete(room)
        else next.add(room)
        return [...next]
      })
    },
    restoreEntrances: () => {
      clear()
      setAvoiding([])
      setExcluded([])
    },
    grades,
    slopes,
    setSlopes: (enabled: boolean) => {
      if (enabled && grades === null) setGrades(undefined)
      showSlopes(enabled)
    },
    trip,
    slower,
    setSlower,
    index,
    arrived,
    reframe,
    previewFloor,
    showFloor,
    error,
    contact,
    routing,
    command,
    reset,
    report,
    send,
    show,
    choose,
    enter,
    open,
    closePanel,
    changeMode,
    changeLevel,
    route,
    switchWalk,
    returnTrip: () => {
      if (from && to) route({ ...returnWalk(from, to), profile, lift, outside })
    },
    restrictions: tripRestrictions(avoiding, closed),
    clearRestrictions: () => {
      setAvoiding([])
      setClosed(undefined)
      if (from && to)
        route({ from, to, profile, lift, outside, closed: undefined, stop: remainingStop(trip?.stop, index) }, true)
    },
    removeStop: () => {
      if (from && to) route({ from, to, profile, lift, outside })
    },
    fit: () => {
      if (mode === 'campus' || !drawing) {
        focusBuilding(undefined)
        fit((n) => n + 1)
      } else if (facility) fitFacility((n) => n + 1)
      else if (trip) show(index)
      else send({ type: 'fit' })
    },
    swap: () => {
      clear()
      setFrom(to)
      setTo(from)
    },
    /** Directions to a place that has only a location end at its door or in the hallway in front. */
    walkTo: (goal: Destination) => {
      clear()
      setTo(goal)
      open('directions')
    },
    startHere: () => {
      const start = goal
      clear()
      setFrom(start)
      setTo(undefined)
      open('to')
    },
    end: () => {
      clear()
      setFrom(undefined)
      setTo(undefined)
      setProfile('walk')
      setOutside(false)
      setLift(false)
      setLeaving(undefined)
      setSlower(false)
      setShelter(false)
      setAvoiding([])
      setClosed(undefined)
      open()
    },
    setProfile: (p: Profile) => {
      clear()
      setProfile(p)
      if (p !== 'walk') setOutside(false)
    },
    setOutside: (value: boolean) => {
      clear()
      setOutside(value)
    },
    setLift: (value: boolean) => {
      clear()
      setLift(value)
    },
  }
}

/**
 * Moves the main building's drawing with the step: the screen its cards cover, its angle, and the
 * floor a lift or stair reaches, shown a moment after the one it leaves.
 */
export function useFollowing(c: CampusController, cards: { top: number; bottom: number }, still: boolean) {
  const { trip, index, arrived, inside, reframe } = c
  const step = index === undefined ? undefined : trip?.guide[index]
  const to = step?.to
  const send = useRef(c.send)
  useEffect(() => {
    send.current = c.send
  })
  const storey = step?.storey
  const top = Math.round(cards.top)
  const bottom = Math.round(cards.bottom)
  useEffect(() => {
    if (!storey || !isMainFloor(storey)) return
    const floor = arrived && to && isMainFloor(to) ? to : undefined
    send.current({
      type: 'show',
      index,
      guide: { plan: inside === 'plan', top, bottom, floor, ms: still ? 0 : 600 },
    })
  }, [trip, index, storey, to, arrived, inside, top, bottom, still, reframe])
}
export type CampusController = ReturnType<typeof useCampus>
