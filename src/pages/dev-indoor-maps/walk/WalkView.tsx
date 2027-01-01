/**
 * Campus as someone who walks there sees it: `?view=walk`, with `at=lng,lat,bearing` for where. An engine draws it
 * where one can, and the view's own picture does until then and everywhere else (`docs/engine-live-scenes.md`).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAtom } from '@effect/atom-react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, Dices, Images, MapPinned, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConditionsFields, useNow, useStoredConditions } from '@/components/ui/light-conditions'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RendererChoiceField, useStoredEnginePreference } from '@/components/ui/renderer-choice'
import { CheckboxField } from '@/components/ui/form-field'
import { chooseEngine } from '@/lib/engines/chooseEngine'
import { rendererInfo } from '@/lib/engines/catalogue'
import { resolveLight, type ResolvedLight } from '@/lib/engines/conditions'
import { gateMotion } from '@/lib/foldingGate/foldingGate'
import { useRead } from '@/lib/state/web/hooks'
import { buildingShapes } from '../campusSite'
import { GateField } from '../GateChoice'
import { server } from '../photos/photoServer'
import { spotText } from '../photos/sight'
import { gateAtom, useGateNow } from '../state/gates'
import { floorOnMapAtom, floorOnMapIdle } from '../state/storeyPlan'
import { campusSiteAtom } from '../state/web'
import { useKeptSwitch } from '../useKeptSwitch'
import { floors, readSpot, spotAddress, type Spot } from './address'
import { aimed, firstHit } from './aim'
import { listen, STICK } from './controls'
import { MiniMap } from './MiniMap'
import { byGate, gateShows, gatesIn, withGates } from './gates'
import { hasSeats, seatShows } from './seats'
import {
  WALK_CONDITIONS,
  WALK_CONDITIONS_KEY,
  WALK_ENGINES,
  WALK_LIGHT,
  WALK_LIGHT_NAME,
  WALK_OWN_PICTURE,
  WALK_RENDERER_KEY,
} from './engines'
import { createEngineStage } from './engineStage'
import { footing } from './footing'
import { metres, placeOf } from './outdoors'
import { createWalkStage } from './stage'
import { useIndoors } from './useIndoors'
import { useWorld } from './useWorld'
import { doorAhead, facing, waysNear } from './ways'
import type { Indoors } from './indoor.worker'
import type { IndoorWay } from './indoorWays'
import { standsAt } from './storeys'
import { chanceFloor, chanceOn, chanceOutdoors } from './teleport'
import { drawnSpot } from './venueFrames'
import type { Theatre } from '../hallFrames'
import { storeyName, venueOf, type Storey } from '../mapFloors'
import { TheatreSeats } from '../TheatreSeats'
import { looking, standing, stepped, turned, type Looking, type Walker } from './walker'
import type { World } from './world'

const WalkMap = lazy(() => import('./WalkMap'))

/** What draws the view. */
interface Stage {
  size: (width: number, height: number, ratio: number) => void
  light: (light: ResolvedLight) => void
  draw: (looking: Looking) => void
  dispose: () => void
}
type OwnStage = ReturnType<typeof createWalkStage>
/** The month that the light is of: today's, unless a date was chosen. */
const monthOf = ({ moment }: ResolvedLight) => new Date(moment.instant).getMonth() + 1
/** Where someone is on their way to on a floor: the other end of a door, a stair or a lift, or a spot. */
type Going = { floor: Storey; way: IndoorWay; walked?: boolean } | { floor: Storey; spot: Spot }
/** The lens, degrees from top to bottom, as each stage has it. */
const lensOf = (box: HTMLElement) => (box.clientWidth < box.clientHeight ? 78 : 62)
/** Pixels that a click may move. More is looking round. */
const CLICK = 5
/** A still picture is drawn again this often, milliseconds, for what an engine has loaded since. */
const STILL = 500
/** Whether the corner has a map. */
const CORNER_KEY = 'pgmaps-campus-walk-map'
const PLACE = { lng: -122.814, lat: 53.8925 }

/** Someone set down at a spot, on the ground there and not on a roof. */
function setDown(spot: Spot, world: World, feet: ReturnType<typeof footing>): Walker {
  const [x, z] = metres.at([spot.lng, spot.lat])
  const ground = footing(world.parts.filter(({ ground }) => ground))
  return standing([x, feet.under(x, z, ground.under(x, z, 900, 0, 300) ?? 760, 0.6) ?? 760, z], spot.bearing)
}

const slabAt = (floor: Storey, x: number, z: number) => standsAt(floor, ...drawnSpot(venueOf(floor), [x, z]))
/** The same on a floor of a building. */
function setInside(going: Going, feet: ReturnType<typeof footing>, bearing: number): Walker {
  if ('way' in going) {
    const { at, y } = going.way.to
    return standing(
      [at[0], feet.under(...at, y, 0.6, 1.2) ?? y, at[1]],
      going.walked ? bearing : facing(going.way, bearing),
    )
  }
  const [x, z] = metres.at([going.spot.lng, going.spot.lat])
  const slab = slabAt(going.floor, x, z)
  const { up } = going.spot
  const foot = up === undefined ? feet.under(x, z, slab, 1.6, 3) : feet.under(x, z, slab + up, 0.3, 3)
  return standing([x, foot ?? slab, z], going.spot.bearing)
}

export default function WalkView() {
  const [params, setParams] = useSearchParams()
  const [preference, setPreference] = useStoredEnginePreference(WALK_RENDERER_KEY, WALK_ENGINES)
  const [conditions, setConditions] = useStoredConditions(WALK_CONDITIONS_KEY, WALK_CONDITIONS)
  const now = useNow(conditions.sun.kind === 'now')
  const light = useMemo(
    () => resolveLight(conditions, { place: PLACE, today: now, page: WALK_LIGHT }),
    [conditions, now],
  )
  const plan = useMemo(
    () =>
      chooseEngine({
        engines: WALK_ENGINES,
        preference,
        device: {
          webGpu: 'gpu' in navigator,
          coarsePointer: window.matchMedia('(pointer: coarse)').matches,
          secureContext: window.isSecureContext,
        },
        env: import.meta.env,
      }),
    [preference],
  )
  const answer = useWorld(!!plan.engine)
  const world = answer && 'world' in answer ? answer.world : undefined
  const [fellBack, setFellBack] = useState<string>()
  const [drawnBy, setDrawnBy] = useState<'own' | 'engine'>()
  const box = useRef<HTMLDivElement>(null)
  const stick = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const walker = useRef<Walker>(undefined)
  const lit = useRef(light)
  const stages = useRef<Stage[]>([])
  const ownStage = useRef<OwnStage>(undefined)
  const first = useRef(params.get('at'))
  useEffect(() => {
    lit.current = light
    for (const stage of stages.current) stage.light(light)
    ownStage.current?.season(monthOf(light))
  }, [light])
  const feet = useMemo(() => world && footing(world.parts, world.footholds), [world])

  const [going, setGoing] = useState<Going | undefined>(() => {
    const spot = readSpot(first.current)
    return spot.floor && { floor: spot.floor, spot }
  })
  const { indoors, trouble: shutOut } = useIndoors(going?.floor)
  const [near, setNear] = useState<IndoorWay[]>([])
  const [bySeats, setBySeats] = useState(false)
  const here = useRef<{ rooms?: Indoors; feet?: ReturnType<typeof footing>; ways: readonly IndoorWay[] }>({ ways: [] })
  /** Has the stages show where the viewer is now. */
  const arrange = useRef<() => void>(undefined)
  const [inside, setInsideOf] = useState<Storey>()
  const [theatre, setTheatre] = useState<Theatre>('seats')
  const seats = useRef(theatre)
  const [gate, setGate] = useAtom(gateAtom)
  const gateOpen = useGateNow()
  const gates = useRef(gateMotion())
  const [atGate, setAtGate] = useState(false)
  /** Nobody has seen the gate yet, so it needs no time to be where it should. */
  const gateSeen = useRef(false)
  useEffect(() => {
    const soon = !gateSeen.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    gates.current.toward(gateOpen ? 1 : 0, performance.now(), soon)
  }, [gateOpen])
  const turnGate = useRef<() => void>(undefined)
  useEffect(() => {
    turnGate.current = () => setGate(gateOpen ? 'shut' : 'open')
  }, [gateOpen, setGate])
  /** Whether a click looks for photos, and so opens no table. */
  const seeking = useRef(false)
  const goOutside = useCallback(
    (to: (feet: ReturnType<typeof footing>, world: World) => Walker) => {
      if (!world || !feet) return
      here.current = { feet, ways: world.doors }
      walker.current = to(feet, world)
      setGoing(undefined)
      setInsideOf(undefined)
      setNear([])
      arrange.current?.()
    },
    [world, feet],
  )
  // Once the floor is made, the viewer stands on it.
  const arrived = useRef<Going>(undefined)
  useEffect(() => {
    if (!going || !indoors || arrived.current === going) return
    arrived.current = going
    const made = withGates(footing(indoors.parts, indoors.footholds), gatesIn(indoors.parts), () =>
      gates.current.now(performance.now()),
    )
    gateSeen.current ||= gatesIn(indoors.parts).length > 0
    here.current = { rooms: indoors, feet: made, ways: indoors.ways }
    walker.current = setInside(going, made, walker.current?.bearing ?? 0)
    setInsideOf(indoors.floor)
    setNear([])
    arrange.current?.()
  }, [going, indoors])
  /** Someone who `walked` into a door goes on as they looked, or one who went backwards would turn and go back. */
  const take = useCallback(
    (way: IndoorWay, walked = false) => {
      const { to } = way
      if (to.floor !== 'outdoors') return setGoing({ floor: to.floor, way, walked })
      const before = walker.current?.bearing ?? 0
      const bearing = walked ? before : facing(way, before)
      goOutside((feet) => standing([to.at[0], feet.under(...to.at, to.y, 0.8, 1.5) ?? to.y, to.at[1]], bearing))
    },
    [goOutside],
  )
  /** Has someone who walks into a door go through it, once each time that they come to it. */
  const enter = useRef<(way: IndoorWay | undefined) => void>(undefined)
  useEffect(() => {
    let at: IndoorWay | undefined
    enter.current = (way) => {
      if (way && way !== at) take(way, true)
      at = way
    }
  }, [take])

  useEffect(() => {
    const host = box.current
    if (!world || !feet || !host || !stick.current || !knob.current) return
    walker.current ??= setDown(readSpot(first.current), world, feet)
    if (!here.current.rooms) here.current = { feet, ways: world.doors }
    const engineBox = document.createElement('div')
    engineBox.className = 'pointer-events-none invisible absolute inset-0'
    host.append(engineBox)
    let own: OwnStage | undefined
    let engine: Stage | undefined
    let ready = false
    let drop = () => {}
    let shown = ''
    const fit = () => {
      const ratio = Math.min(window.devicePixelRatio, 2)
      for (const stage of stages.current) stage.size(host.clientWidth, host.clientHeight, ratio)
      shown = ''
    }
    /** An engine has one world for as long as it runs, so the rooms are always in the view's own picture. */
    const settle = () => {
      const { rooms } = here.current
      const needed = !ready || !!rooms
      if (needed && !own)
        try {
          // The last picture gave its context back with its canvas, so this one is new.
          const canvas = document.createElement('canvas')
          canvas.className = 'absolute inset-0 size-full'
          own = createWalkStage(canvas, world)
          host.prepend(canvas)
          drop = () => canvas.remove()
        } catch {
          setFellBack('This browser could not start 3D drawing.')
        }
      if (!needed) {
        own?.dispose()
        drop()
        own = undefined
      }
      own?.show(rooms)
      own?.theatre(seats.current)
      own?.season(monthOf(lit.current))
      ownStage.current = own
      engineBox.classList.toggle('invisible', needed)
      stages.current = [own, ready && needed ? undefined : engine].filter((stage) => !!stage)
      for (const stage of stages.current) stage.light(lit.current)
      setDrawnBy(ready && !needed ? 'engine' : own && 'own')
      fit()
    }
    if (plan.engine)
      try {
        engine = createEngineStage(plan, engineBox, world, {
          drawn: () => {
            if (ready) return
            ready = true
            settle()
          },
          failed: (reason) => {
            setFellBack(reason)
            engine?.dispose()
            engine = undefined
            ready = false
            engineBox.remove()
            settle()
          },
        })
      } catch (error) {
        setFellBack(error instanceof Error ? error.message : 'The engine could not start.')
      }
    arrange.current = settle
    settle()
    const watch = new ResizeObserver(fit)
    watch.observe(host)
    const controls = listen(
      host,
      stick.current,
      knob.current,
      () => lensOf(host),
      (across, up) => {
        if (seeking.current || !own) return
        if (own.atGate(across, up)) turnGate.current?.()
        else if (own.turnTable(across, up)) shown = ''
      },
    )
    let frame = 0
    let last = performance.now()
    let shownAt = 0
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick)
      const seconds = Math.min(0.1, (time - last) / 1000)
      last = time
      const asked = controls.asked()
      walker.current = stepped(
        turned(walker.current!, asked.turn + asked.spin * 80 * seconds, asked.tilt),
        asked,
        seconds,
        here.current.feet ?? feet,
      )
      const walks = Math.hypot(asked.ahead, asked.right) > 0.05
      const heading = walker.current.bearing + (Math.atan2(asked.right, asked.ahead) * 180) / Math.PI
      enter.current?.(walks ? doorAhead(here.current.ways, walker.current.foot, heading) : undefined)
      const view = looking(walker.current)
      const open = gates.current.now(time)
      const picture = [...view.eye, view.bearing, view.pitch, open, JSON.stringify(lit.current)].join()
      if (picture === shown && time - shownAt < STILL) return
      shown = picture
      shownAt = time
      own?.gates(open)
      for (const stage of stages.current) stage.draw(view)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      arrange.current = undefined
      cancelAnimationFrame(frame)
      watch.disconnect()
      controls.stop()
      own?.dispose()
      engine?.dispose()
      stages.current = []
      host.replaceChildren()
      setDrawnBy(undefined)
      setFellBack(undefined)
    }
  }, [world, feet, plan])

  /** Where the walker is at this moment, as the address has it. */
  const where = useCallback((): Spot | undefined => {
    const at = walker.current
    if (!at) return
    const [lng, lat] = placeOf(at.foot[0], at.foot[2])
    const floor = here.current.rooms?.floor
    const up = floor && at.foot[1] - slabAt(floor, at.foot[0], at.foot[2])
    return { lng, lat, bearing: at.bearing, floor, up }
  }, [])
  // The address follows the walker once they stand still, for a link to what is seen.
  useEffect(() => {
    let told = ''
    const timer = window.setInterval(() => {
      const at = where()
      if (!at) return
      const address = spotAddress(at)
      if (address === told) return
      const moved = told !== ''
      told = address
      if (moved)
        setParams(
          (was) => {
            const next = new URLSearchParams(was)
            next.set('at', address)
            return next
          },
          { replace: true },
        )
    }, 1500)
    return () => window.clearInterval(timer)
  }, [setParams, where])

  // What can be done from here is looked for a few times a second, and Enter does the first of it.
  const nearest = useRef<IndoorWay>(undefined)
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!walker.current) return
      setBySeats(!!ownStage.current?.bySeats(looking(walker.current).eye))
      setAtGate(byGate(gatesIn(here.current.rooms?.parts ?? []), walker.current.foot))
      const found = waysNear(here.current.ways, walker.current.foot)
      nearest.current = found[0]
      setNear((was) => (was.length === found.length && was.every((way, i) => way === found[i]) ? was : found))
    }, 200)
    const enter = (event: KeyboardEvent) => {
      const free = !(
        event.target instanceof Element && event.target.closest('button, input, select, a, [role="dialog"]')
      )
      if (event.key === 'Enter' && !event.repeat && free && nearest.current) take(nearest.current)
    }
    window.addEventListener('keydown', enter)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('keydown', enter)
    }
  }, [take])

  /** The next click is for the photos of what is there. */
  const [finding, setFinding] = useState(false)
  useEffect(() => {
    seeking.current = finding
  }, [finding])
  const [missed, setMissed] = useState(false)
  const pressed = useRef<[number, number]>(undefined)
  function find(event: { clientX: number; clientY: number }) {
    const host = box.current
    const from = pressed.current
    if (!finding || !world || !host || !walker.current || !from) return
    if (Math.hypot(event.clientX - from[0], event.clientY - from[1]) > CLICK) return
    const { left, top, width, height } = host.getBoundingClientRect()
    const at = { x: (event.clientX - left) / width, y: (event.clientY - top) / height }
    const view = looking(walker.current)
    const { rooms } = here.current
    const open = gates.current.now(performance.now())
    const there = (rooms ?? world).parts.filter(({ id }) => seatShows(id, theatre) && gateShows(id, open))
    const hit = firstHit(there, view.eye, aimed(view, at, width / height, lensOf(host)))
    if (!hit) return setMissed(true)
    const [lng, lat] = placeOf(hit.at[0], hit.at[2])
    setParams({
      view: 'photos',
      spot: spotText({ lng, lat, height: hit.at[1], floor: rooms?.floor, facing: hit.facing }),
    })
  }
  const go = useCallback(
    (spot: Spot) => {
      if (spot.floor) setGoing({ floor: spot.floor, spot })
      else goOutside((feet, world) => setDown(spot, world, feet))
    },
    [goOutside],
  )
  /** The floor that chance picked, until its rooms are known and there is a place on it. */
  const [chance, setChance] = useState<Storey>()
  const { data: site } = useRead(campusSiteAtom)
  const { data: rooms, error: noRooms } = useRead(chance ? floorOnMapAtom(chance) : floorOnMapIdle)
  const chanceOutside = useCallback(() => {
    const at = site && chanceOutdoors(buildingShapes(site), Math.random)
    if (at) go(at)
  }, [site, go])
  useEffect(() => {
    if (!chance || (!rooms && !noRooms)) return
    const at = rooms && chanceOn(rooms, Math.random)
    setChance(undefined)
    if (at) go({ ...at, floor: chance })
    else chanceOutside()
  }, [chance, rooms, noRooms, go, chanceOutside])
  const goAnywhere = () => {
    const floor = chanceFloor(floors, Math.random)
    if (floor) setChance(floor)
    else chanceOutside()
  }
  /** The map is open, from here. */
  const [mapped, setMapped] = useState<Spot>()
  const openMap = useCallback(() => setMapped(where()), [where])
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'm' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('input, select, textarea, [role="dialog"]')) return
      openMap()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [openMap])
  const [corner, setCorner] = useKeptSwitch(CORNER_KEY, true)
  const touch = useMemo(() => window.matchMedia('(pointer: coarse)').matches, [])
  const trouble = answer && 'error' in answer ? answer.error : undefined
  const opening = !!going && going.floor !== inside && !shutOut

  return (
    <div
      // Over the site's own header on a phone, as the ski ride.
      className="relative h-full overflow-hidden bg-sky-100 dark:bg-slate-900 max-md:fixed max-md:inset-0 max-md:z-[1200] [@media(max-height:500px)]:fixed [@media(max-height:500px)]:inset-0 [@media(max-height:500px)]:z-[1200]"
      data-walk={drawnBy ?? 'loading'}
      data-floor={inside ?? 'outdoors'}
    >
      <div
        ref={box}
        role="application"
        aria-label="Campus on foot. Drag to look round. Walk with W, A, S and D or the arrow keys."
        className={'absolute inset-0 touch-none select-none ' + (finding ? 'cursor-crosshair' : '')}
        onPointerDown={(event) => {
          pressed.current = [event.clientX, event.clientY]
        }}
        onPointerUp={find}
      />
      {(!drawnBy || trouble) && (
        <p role="status" className="absolute inset-x-0 top-1/2 text-center text-sm">
          {trouble ?? 'Building campus…'}
        </p>
      )}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2 [&>*]:pointer-events-auto">
        <Button
          variant="secondary"
          onClick={() => {
            const next = new URLSearchParams(params)
            next.delete('view')
            next.delete('at')
            setParams(next)
          }}
        >
          <ArrowLeft /> Map
        </Button>
        <Button variant="secondary" disabled={!drawnBy} onClick={openMap}>
          <MapPinned /> Go to
        </Button>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Go to a random spot"
          title="Go to a random spot"
          disabled={!drawnBy || !!chance || opening}
          onClick={goAnywhere}
        >
          <Dices />
        </Button>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="secondary">
              <Settings2 /> View
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="max-h-[var(--radix-popover-content-available-height)] w-80 space-y-3 overflow-y-auto"
          >
            <CheckboxField label="Map in the corner" checked={corner} onCheckedChange={setCorner} />
            {inside && indoors && hasSeats(indoors.parts) && (
              <TheatreSeats
                value={theatre}
                onChange={(next) => {
                  seats.current = next
                  setTheatre(next)
                  arrange.current?.()
                }}
              />
            )}
            {inside && indoors && gatesIn(indoors.parts).length > 0 && <GateField value={gate} onChange={setGate} />}
            <ConditionsFields
              value={conditions}
              onChange={setConditions}
              pageLightLabel={WALK_LIGHT_NAME}
              place={PLACE}
            />
            <RendererChoiceField
              label="Drawn by"
              ownLabel={WALK_OWN_PICTURE}
              engines={WALK_ENGINES.map((id) => ({ id, label: rendererInfo(id).label }))}
              value={preference}
              onChange={setPreference}
              note={
                inside && plan.engine && !fellBack
                  ? 'Rooms are always drawn by PGMaps. The engine draws again outdoors.'
                  : (fellBack ?? plan.reason)
              }
            />
          </PopoverContent>
        </Popover>
        {server && (
          <Button
            variant={finding ? 'default' : 'secondary'}
            aria-pressed={finding}
            onClick={() => {
              setFinding(!finding)
              setMissed(false)
            }}
          >
            <Images /> Find photos
          </Button>
        )}
      </div>
      {drawnBy && (
        <div
          role="status"
          className="pointer-events-none absolute inset-x-3 top-16 flex justify-center text-sm [&>*]:rounded [&>*]:bg-black/50 [&>*]:px-2 [&>*]:py-1 [&>*]:text-white"
        >
          {shutOut ? (
            <p>{shutOut}</p>
          ) : finding ? (
            <p>
              {missed
                ? 'Nothing is there. Try a wall, a door or the ground.'
                : `${touch ? 'Tap' : 'Click'} anything to see its photos`}
            </p>
          ) : opening ? (
            <p>Opening {storeyName(going.floor)}…</p>
          ) : (
            inside && (
              <p>
                {storeyName(inside)}
                {bySeats && ` · ${touch ? 'Tap' : 'Click'} a seat to open its table or put it away`}
              </p>
            )
          )}
        </div>
      )}
      {(near.length > 0 || atGate) && !opening && (
        <div className="pointer-events-none absolute inset-x-3 bottom-40 flex flex-wrap justify-center gap-2 md:bottom-14 [&>*]:pointer-events-auto">
          {near.map((way) => (
            <Button key={way.label} onClick={() => take(way)}>
              {way.label}
            </Button>
          ))}
          {atGate && (
            <Button onClick={() => setGate(gateOpen ? 'shut' : 'open')}>{gateOpen ? 'Close' : 'Open'} the gate</Button>
          )}
        </div>
      )}
      <div
        ref={stick}
        aria-hidden
        className={
          'absolute bottom-8 left-6 grid touch-none place-items-center rounded-full border border-white/60 bg-black/25 ' +
          (touch && drawnBy ? '' : 'invisible')
        }
        style={{ width: 2 * STICK + 24, height: 2 * STICK + 24 }}
      >
        <div ref={knob} className="size-12 rounded-full bg-white/80 shadow" />
      </div>
      {drawnBy && corner && <MiniMap where={where} floor={inside} onOpen={openMap} />}
      {mapped && (
        <Suspense fallback={null}>
          <WalkMap
            here={mapped}
            onClose={() => setMapped(undefined)}
            onGo={(spot) => {
              setMapped(undefined)
              go(spot)
            }}
          />
        </Suspense>
      )}
      {drawnBy && !touch && (
        <p className="pointer-events-none absolute bottom-3 left-3 rounded bg-black/50 px-2 py-1 text-xs text-white">
          Drag to look. W A S D or arrows to walk, Shift to run. Walk into a door to go through it. Enter for stairs
          beside you. M for the map.
        </p>
      )}
    </div>
  )
}
