import { useEffect, useRef, useState } from 'react'
import { ARRIVE_AFTER } from '@/pages/dev-indoor-maps/stepCamera'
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
  type FacilityLevel,
  type Mode,
  type Panel,
  type Profile,
  type RouteInput,
  type SceneEvent,
  type Trip,
} from './model'

export function useCampus() {
  const [data, setData] = useState<CampusData>()
  const [failure, fail] = useState('')
  const [notices, setNotices] = useState('')
  const [loading, setLoading] = useState(true)
  const [mode, setMode] = useState<Mode>('3d')
  const [inside, setInside] = useState<'plan' | '3d'>('3d')
  const [floor, setFloor] = useState<Floor>('1')
  const [rooms, setRooms] = useState(false)
  const [facility, setFacility] = useState<FacilityLevel>()
  const [facilityReady, setFacilityReady] = useState(false)
  const [refit, fitFacility] = useState(0)
  const level = facility ?? floor
  function enterLevel(next?: Level) {
    if (!next || isMainFloor(next)) {
      setFacility(undefined)
      setFacilityReady(false)
    } else setFacility(next)
  }
  const [reset, fit] = useState(0)
  const [panel, setPanel] = useState<Panel>()
  const [query, search] = useState('')
  const field = useSheetSearch('')
  const [results, setResults] = useState<{ query: string; places: Destination[] }>()
  const [from, setFrom] = useState<Destination>()
  const [to, setTo] = useState<Destination>()
  const [profile, setProfile] = useState<Profile>('walk')
  const [outside, setOutside] = useState(false)
  const [lift, setLift] = useState(false)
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
    pending.current = undefined
    setRouting(false)
    setTrip(undefined)
    setIndex(undefined)
    leaveGuide()
    setError('')
    send({ type: 'clear' })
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
  function enter(id: string) {
    if (routing || trip) return
    if (id === 'P01' && data) return choose(data.suggestions.find((p) => destinationId(p) === 'P01')!)
    clear()
    setTo(undefined)
    setFrom(undefined)
    setMode(inside)
    if (id === '14' || id === '11') enterLevel(id === '14' ? '14-2' : '11-1')
    else {
      enterLevel()
      send({ type: 'building', id })
    }
  }
  function changeLevel(next: Level) {
    if (trip || routing) return
    setFrom(undefined)
    setTo(undefined)
    enterLevel(next)
    if (isMainFloor(next)) {
      setFloor(next)
      send({ type: 'floor', level: next })
    }
    setMode(inside)
    haptic.select()
  }
  function changeMode(next: Mode) {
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
    pending.current = send({ type: 'route', input })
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
      case 'ready':
        setData(event.data)
        break
      case 'notices':
        setNotices(event.text)
        break
      case 'failure':
        fail(event.message)
        break
      case 'status':
        if (event.status === 'failed' || event.status === 'unavailable')
          fail('The floor drawing could not be displayed.')
        setLoading(event.status !== 'ready')
        break
      case 'floor':
        setFloor(event.level)
        break
      case 'rooms':
        setRooms(event.drawn)
        break
      case 'pick':
        if (!trip && !routing) choose(event.place)
        break
      case 'results':
        setResults(event)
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
        open()
        haptic.done()
    }
  }
  const busy = !data || (facility ? !facilityReady : loading)
  useEffect(() => {
    if (!busy) return
    const timeout = setTimeout(() => fail('The campus map took too long to open.'), 30000)
    return () => clearTimeout(timeout)
  }, [busy])
  return {
    data,
    failure,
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
    results: query.trim() ? (results?.query === query ? results.places : undefined) : data?.suggestions,
    from,
    to,
    profile,
    outside,
    lift,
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
      if (mode === 'campus') fit((n) => n + 1)
      else if (facility) fitFacility((n) => n + 1)
      else if (trip) show(index)
      else send({ type: 'fit' })
    },
    swap: () => {
      clear()
      setFrom(to)
      setTo(from)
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
