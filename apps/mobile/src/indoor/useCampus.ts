import { useEffect, useRef, useState } from 'react'
import { ARRIVE_AFTER } from '@/pages/dev-indoor-maps/stepCamera'
import type { NetworkSlopes } from '@/pages/dev-indoor-maps/campusGround'
import { lowerHall } from '@/pages/dev-indoor-maps/lowerFloors'
import { exactModelNumber, type ModelRoom } from '@/pages/dev-indoor-maps/modelNumbers'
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
  type Mode,
  type Occupants,
  type OfficeRow,
  type Panel,
  type Profile,
  type RouteInput,
  type SceneEvent,
  type Trip,
} from './model'

export function useCampus(link?: IndoorLink) {
  const [data, setData] = useState<CampusData>()
  const [failure, fail] = useState('')
  const [notices, setNotices] = useState('')
  const [loading, setLoading] = useState(true)
  // Keep every routine pan, pitch and room tap in MapLibre Native.
  const [webMesh, setWebMesh] = useState(false)
  const [exterior, setExterior] = useState(false)
  const [inspection, inspect] = useState<string>()
  const [theatre, setTheatre] = useState(false)
  const [rendered, setRendered] = useState<Level | null>(null)
  const [manualDrawing, preferDrawing] = useState(false)
  const [failedFloor, unavailable] = useState<Level>()
  const [nativeFloor, setNativeFloor] = useState<NativeFloor>()
  const [drawingError, drawingFailed] = useState('')
  const [location, setLocation] = useState<ModelRoom>()
  const [building, focusBuilding] = useState<string>()
  const [mode, setMode] = useState<Mode>('3d')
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
    if (next && isMainFloor(next)) setFloor(next)
    if (!next || isMainFloor(next)) {
      setFacility(undefined)
      setFacilityReady(false)
    } else setFacility(next)
  }
  const [reset, fit] = useState(0)
  const [panel, setPanel] = useState<Panel>()
  const [query, search] = useState('')
  const field = useSheetSearch('')
  const [results, setResults] = useState<Extract<SceneEvent, { type: 'results' }>>()
  const [occupants, setOccupants] = useState<Occupants>()
  const [from, setFrom] = useState<Destination>()
  const [to, setTo] = useState<Destination>()
  const [profile, setProfile] = useState<Profile>('walk')
  const [outside, setOutside] = useState(false)
  const [lift, setLift] = useState(false)
  const [excluded, setExcluded] = useState<string[]>([])
  const [slopes, showSlopes] = useState(false)
  const [grades, setGrades] = useState<NetworkSlopes['lines'] | null>()
  const [trip, setTrip] = useState<Trip>()
  const [index, setIndex] = useState<number>()
  /** Whether the floor a lift or stair reaches has taken the place of the one it leaves. */
  const [arrived, setArrived] = useState(false)
  const [reframe, again] = useState(0)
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
  const asked = useRef<number | undefined>(undefined)
  function send(action: Command) {
    const id = ++serial.current
    setCommand({ id, action })
    return id
  }
  function open(next?: Panel) {
    field.set('')
    search('')
    setError('')
    setPanel(next)
  }
  function clear() {
    asked.current = undefined
    inspect(undefined)
    setLocation(undefined)
    pending.current = undefined
    setRouting(false)
    setTrip(undefined)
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
    if (next !== 'campus') setInside(next)
    setMode(next)
    haptic.select()
  }
  function route(input: RouteInput) {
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
    pending.current = send({ type: 'route', input: { ...input, excluded } })
  }
  function show(next?: number) {
    if (!trip || (next !== undefined && !trip.steps[next])) return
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
    open()
    haptic.select()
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
          route(event.route)
          asked.current = event.index
        } else {
          setFrom(event.from)
          open('to')
        }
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
      case 'route':
        if (event.id !== pending.current) return
        pending.current = undefined
        setRouting(false)
        if (!event.trip) {
          setError(event.error || 'No route available.')
          haptic.refused()
          return
        }
        setTrip(event.trip)
        enterLevel(event.trip.overview ? undefined : event.trip.steps[0]?.level)
        setMode(stepView(event.trip, undefined, inside))
        if (asked.current !== undefined && event.trip.steps[asked.current]) {
          setIndex(asked.current)
          enterLevel(event.trip.steps[asked.current].level)
          angle.current ??= inside
          const view = stepAngle(event.trip, asked.current)
          setInside(view)
          setMode(stepView(event.trip, asked.current, view))
        }
        asked.current = undefined
        open()
        haptic.done()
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
    : location
      ? location.floor + '/' + location.number
      : to && ('key' in to ? to.floor + '/' + to.name : 'level' in to ? to.level + '/' + to.id : undefined)
  const here = occupants && occupants.key === place ? occupants : undefined
  const offices =
    results?.query === query && query.trim() ? results.offices.filter((row) => !ending || row.place || row.way) : []
  const exact = locations.some((room) => exactModelNumber(room, query))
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
    results: exact ? [] : query.trim() ? (results?.query === query ? results.places : undefined) : data?.suggestions,
    from,
    to,
    profile,
    outside,
    lift,
    excluded,
    allowEntrance: (room: string, allowed: boolean) => {
      clear()
      setExcluded((previous) => {
        const next = new Set(previous)
        if (allowed) next.delete(room)
        else next.add(room)
        return [...next]
      })
    },
    restoreEntrances: () => {
      clear()
      setExcluded([])
    },
    grades,
    slopes,
    setSlopes: (enabled: boolean) => {
      if (enabled && grades === null) setGrades(undefined)
      showSlopes(enabled)
    },
    trip,
    index,
    arrived,
    reframe,
    arrive: (next: Level) => {
      enterLevel(next)
      setArrived(true)
    },
    error,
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
      clear()
      setFrom(to)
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
  const arrive = useRef(c.arrive)
  const send = useRef(c.send)
  useEffect(() => {
    arrive.current = c.arrive
    send.current = c.send
  })
  useEffect(() => {
    if (!to) return
    const timer = setTimeout(() => arrive.current(to), ARRIVE_AFTER)
    return () => clearTimeout(timer)
  }, [trip, index, to, reframe])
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
