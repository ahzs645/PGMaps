import * as Clock from 'effect/Clock'
import * as Effect from 'effect/Effect'
import { AsyncResult, Atom } from 'effect/reactivity'
import { notAsked } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles, Fetch } from '@/lib/state/services'
import {
  accessChanges,
  changeAccess,
  goodAccess,
  ontoAccess,
  redoAccess,
  startAccess,
  undoAccess,
  type AccessChange,
  type AccessHistory,
} from '../accessDraft'
import {
  accessLists,
  accessProblems,
  formatAccess,
  noAccess,
  readAccess,
  type AccessList,
  type AccessProblem,
  type AccessRules,
} from '../accessFiles'
import type { XZ } from '../areaShape'
import type { Floor, Visitor } from '../campus'
import { journeyChecks } from '../journeyChecks'
import { readCampusTime, writeCampusTime } from '../openHours'
import type { Surface } from '../accessMap'
import type { CampusFloor } from '../campusRules'
import { campusClimbs } from '../climbs'
import areasUrl from '../closed-areas.json?url'
import { cutOffRooms, type CutOff } from '../cutOffRooms'
import doorsUrl from '../door-hours.json?url'
import { doorKey, entranceSpots, networkSpots, type DoorSpot } from '../doorPlaces'
import { entranceCandidates } from '../entrances'
import { facilityShapes, mainShapes, type FloorShapes } from '../floorShapes'
import linksUrl from '../link-edits.json?url'
import { venueOf, type Storey } from '../mapFloors'
import outagesUrl from '../out-of-service.json?url'
import { floorOf, planOf } from '../routeGraph'
import { shippedRules } from '../shippedRules'
import { campusAtom, floorAtom, interiorAtom, routeWorkerAtom, stepMapAtom } from './web'
import { sha256Hex } from '@/lib/sha256'

const failed = (error: unknown) => (error instanceof Error ? error : new Error('The door times could not be opened.'))
type SavedAccess = { hash: string; rules: AccessRules }
const urls: Record<AccessList, string> = { doors: doorsUrl, areas: areasUrl, outages: outagesUrl, links: linksUrl }

/** The project's four files as they are now, with one digest for all of them. */
const readAccessAtom = toolRuntime
  .atom(
    Effect.gen(function* () {
      const files = yield* DataFiles
      return yield* Effect.tryPromise({
        try: async (signal): Promise<SavedAccess> => {
          const read = await Promise.all(accessLists.map((list) => files.bytes(urls[list], signal)))
          const all = new Uint8Array(await new Blob(read as Uint8Array<ArrayBuffer>[]).arrayBuffer())
          const hash = await sha256Hex(all)
          const lists = read.map((bytes) => readAccess(JSON.parse(new TextDecoder().decode(bytes))))
          return {
            hash,
            rules: Object.assign({}, noAccess, ...lists) as AccessRules,
          }
        },
        catch: failed,
      })
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:access-read'))
/** The files as this page last saved them. */
const savedAccessAtom = Atom.make<SavedAccess | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:access-saved'),
)
/** What the page goes by outside the editor: the files it was built with, or as it has saved them since. */
export const siteRulesAtom = Atom.make((get) => get(savedAccessAtom)?.rules ?? shippedRules).pipe(
  Atom.withLabel('indoor-maps:site-rules'),
)

const key = 'pgmaps-indoor-access'
/** `was` is what the project had when the changes were made. */
type Kept = { was: AccessRules; history: AccessHistory }
/** As text, since what is half typed is no rule yet. */
const lists = (value: unknown): AccessRules => {
  const all = value as AccessRules
  if (!accessLists.every((list) => Array.isArray(all?.[list]) && (all[list] as unknown[]).every((v) => !!v)))
    throw Error('These changes cannot be read.')
  return all
}
const keptAccessAtom = Atom.writable(
  (): { kept?: Kept; saved: boolean } => {
    try {
      const stored = localStorage.getItem(key)
      if (!stored) return { saved: true }
      const { was, now } = JSON.parse(stored) as { was: unknown; now: unknown }
      return { kept: { was: lists(was), history: startAccess(lists(now)) }, saved: true }
    } catch {
      return { saved: false }
    }
  },
  (ctx, kept: Kept) => {
    let saved = true
    try {
      const { was, history } = kept
      if (!accessChanges(was, history.now).length) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ was, now: history.now }))
    } catch {
      saved = false
    }
    ctx.setSelf({ kept, saved })
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:access-changes'))

export type AccessEditing = {
  file: AccessRules
  hash: string
  rules: AccessRules
  history: AccessHistory
  kept: boolean
  /** The project's files are newer than the changes. These were changed in both. */
  both?: AccessChange[]
}
export type AccessAct =
  | 'undo'
  | 'redo'
  /** Ends a run of typing, so the next is a step of its own. */
  | 'settle'
  /** Goes on from the newer project files. */
  | 'accept'
  | { edit: (rules: AccessRules) => AccessRules; field?: string }

/** Door times, blocked areas, lifts out of service and hallway links with this browser's changes. */
export const accessAtom = Atom.writable(
  (get): AsyncResult.AsyncResult<AccessEditing, Error> => {
    const saved = get(savedAccessAtom)
    const { kept, saved: keeps } = get(keptAccessAtom)
    return AsyncResult.map(get(readAccessAtom), (read) => {
      const { hash, rules: file } = saved ?? read
      const desk = { file, hash, kept: keeps }
      if (!kept) return { ...desk, rules: file, history: startAccess(file) }
      if (formatAccess(kept.was) === formatAccess(file))
        return { ...desk, rules: kept.history.now, history: kept.history }
      const { rules, both } = ontoAccess(kept.was, kept.history.now, file)
      return { ...desk, rules, both, history: startAccess(rules) }
    })
  },
  (ctx, act: AccessAct) => {
    const result = ctx.get(accessAtom)
    if (!AsyncResult.isSuccess(result)) return
    const { history, file: was, both } = result.value
    const keep = (next: AccessHistory) => ctx.set(keptAccessAtom, { was, history: next })
    if (act === 'undo') keep(undoAccess(history))
    else if (act === 'redo') keep(redoAccess(history))
    else if (act === 'accept') keep(history)
    else if (act === 'settle') {
      if (history.field && !both) keep({ ...history, field: undefined })
    } else {
      const next = act.edit(history.now)
      if (next !== history.now) keep(changeAccess(history, next, act.field))
    }
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:access'))

export type AccessPreview = {
  changes: AccessChange[]
  problems: AccessProblem[]
  /** What the map shows and a trial walk goes by: everything that is right so far. */
  rules: AccessRules
}
export const accessPreviewAtom = Atom.make(
  (get): AsyncResult.AsyncResult<AccessPreview, Error> =>
    AsyncResult.map(get(accessAtom), ({ file, rules }) => {
      const problems = accessProblems(rules)
      return { changes: accessChanges(file, rules), problems, rules: goodAccess(rules, problems) }
    }),
).pipe(Atom.withLabel('indoor-maps:access-preview'))
export const accessPreviewIdle = notAsked<AccessPreview, Error>('indoor-maps:access-preview-idle')

/** Where every door, lift and stairs is, by the walking network. `points` are its places on each main floor. */
export type AccessPlaces = {
  spots: ReadonlyMap<string, DoorSpot>
  climbs: ReturnType<typeof campusClimbs>
  points: ReadonlyMap<CampusFloor, XZ[]>
}
export const accessPlacesAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const [{ graph }, { network }] = yield* Effect.all([get.result(routeWorkerAtom), get.result(campusAtom)])
      const entrances = entranceCandidates(network)
      const spots = [...entranceSpots(entrances), ...networkSpots(graph, entrances)]
      const points = new Map<CampusFloor, XZ[]>()
      graph.v.forEach(([x, y], i) => {
        const floor = floorOf(graph, i)
        points.set(floor, [...(points.get(floor) ?? []), planOf([x, -y])])
      })
      return {
        spots: new Map(spots.map((spot) => [doorKey(spot.place), spot])),
        climbs: campusClimbs(graph),
        points,
      } as AccessPlaces
    }),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:access-places'))
/** For the page: only something shut that the network has to place needs it. */
export const accessPlacesIdle = notAsked<AccessPlaces, Error>('indoor-maps:access-places-idle')

/** The walls, doorways and rooms to draw against on a floor. */
export const floorShapesAtom = Atom.family((storey: Storey) =>
  toolRuntime
    .atom((get) =>
      Effect.gen(function* () {
        if (venueOf(storey) === 'main') return mainShapes(yield* get.result(floorAtom(storey as Floor)))
        const { buildings } = yield* get.result(interiorAtom)
        const floor = buildings.flatMap((b) => b.floors).find((f) => f.id === storey)
        return floor ? facilityShapes(floor) : ({ walls: [], openings: [], rooms: [] } as FloorShapes)
      }),
    )
    .pipe(Atom.withLabel('indoor-maps:shapes-' + storey)),
)
export const floorShapesIdle = notAsked<FloorShapes, unknown>('indoor-maps:shapes-idle')

/** Compare the project and unsaved access files using one clock, the same network and public instructions. */
export const checkWalksAtom = toolRuntime
  .fn(
    (
      {
        view,
        saved,
        draft,
        leaving,
      }: {
        view: Pick<Visitor, 'directions'>
        saved: AccessRules
        draft: AccessRules
        leaving?: string
      },
      get,
    ) =>
      Effect.gen(function* () {
        const [campus, worker, stepMap] = yield* Effect.all([
          get.result(campusAtom),
          get.result(routeWorkerAtom),
          get.result(stepMapAtom),
        ])
        const now = yield* Clock.currentTimeMillis
        const at = (leaving && readCampusTime(leaving)) || new Date(now)
        const rows = yield* Effect.tryPromise({
          try: (signal) => journeyChecks({ campus, worker, stepMap, view, at }, saved, draft, signal),
          catch: failed,
        })
        return { rows, time: writeCampusTime(at).replace('T', ' '), saved, draft, leaving }
      }),
  )
  .pipe(Atom.withLabel('indoor-maps:check-walks'))

/** The rooms that the draft would cut off, a moment after the last change. */
export const cutOffAtom = toolRuntime
  .atom((get) =>
    Effect.gen(function* () {
      const { rules } = yield* get.result(accessPreviewAtom)
      const [{ graph }, { network }] = yield* Effect.all([get.result(routeWorkerAtom), get.result(campusAtom)])
      yield* Effect.sleep(400)
      return yield* Effect.tryPromise({
        try: (signal): Promise<CutOff[]> => cutOffRooms(graph, entranceCandidates(network), rules, new Date(), signal),
        catch: failed,
      })
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:cut-off-rooms'))
export const cutOffIdle = notAsked<CutOff[], unknown>('indoor-maps:cut-off-idle')

export type AccessPart = 'doors' | 'areas' | 'outages' | 'links'
export type AccessDraw =
  /** The corners so far, of a fence if it says so, on the floor or the ground that the first one was put on. */
  | { how: 'corners' | 'rectangle'; surface?: Surface; corners: XZ[]; fence?: true }
  /** The next tap is on a room, or on a hallway to take `length` metres of. */
  | { how: 'room'; length: number }
  | { how: 'link'; from?: { floor: CampusFloor; at: XZ } }
/** What is chosen on the map or in the panel, and what is being drawn. */
export type AccessTool = {
  part: AccessPart
  /** A door by its key, a lift or stairs by its key, or an area or link by its id. */
  chosen?: string
  /** Several doors to give the same times, while they are being chosen. */
  picks?: readonly string[]
  draw?: AccessDraw
  /** Corners go to walls and to corners of rooms. */
  snap: boolean
  /** Why the last tap did nothing. */
  said?: string
  /** Asks the map to show what is chosen. Each request is a new number. */
  show?: number
  /** A button of the panel that stands in for a tap at the middle of the map, or for Enter. A new object each time. */
  press?: { what: 'middle' | 'finish' }
}
export const accessToolAtom = Atom.make<AccessTool>({ part: 'doors', snap: true }).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:access-tool'),
)

/** Writes the project's own files. Only the local dev server can. */
export const saveAccessAtom = toolRuntime
  .fn(({ hash, rules }: SavedAccess, get) =>
    Effect.gen(function* () {
      const { fetch } = yield* Fetch
      const files = yield* DataFiles
      const saved = yield* Effect.tryPromise({
        try: async (signal): Promise<SavedAccess | undefined> => {
          if (!import.meta.env.DEV) throw Error('Only the local dev server can save to the project.')
          const reply = await fetch(files.url('/__dev_indoor_access'), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hash, rules: { version: 1, ...rules } }),
            signal,
          })
          if (reply.status === 409) return undefined
          const answer = (await reply.json().catch(() => ({}))) as Partial<SavedAccess> & { error?: string }
          if (!reply.ok || !answer.hash || !answer.rules) throw Error(answer.error || 'The project was not saved.')
          return { hash: answer.hash, rules: answer.rules }
        },
        catch: failed,
      })
      get.set(savedAccessAtom, saved)
      if (!saved) {
        get.refresh(readAccessAtom)
        return 'stale' as const
      }
      // Steps back stay possible, and so do changes made while it was being saved.
      const { kept } = get(keptAccessAtom)
      if (kept) get.set(keptAccessAtom, { was: saved.rules, history: kept.history })
      return 'saved' as const
    }),
  )
  .pipe(Atom.withLabel('indoor-maps:save-access'))
