import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  crossingTime,
  riskLevel,
  valueAt,
  type RiskLevel,
  type WatchSample,
} from '@pgmaps/geo-toolkit/calculations/watch'
import {
  flightPhases,
  missionMinutes,
  surveyBox,
  type MissionPhase,
} from '@pgmaps/geo-toolkit/calculations/mission-plan'
import {
  lineLength,
  nearestOnLine,
  pointOnBearing,
  stationAlong,
} from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { likelihoodAt, type Twin } from './sites'
import {
  lineOf,
  type Intervention,
  type InterventionKind,
  type Point,
  type Role,
  type TwinAsset,
  type TwinCondition,
  type TwinSite,
} from './model'

export const pages = ['control', 'risk', 'missions', 'weather', 'ask', 'ground', 'vegetation', 'session'] as const
export type PageId = (typeof pages)[number]
export type Decision = 'open' | 'acknowledged' | 'acted' | 'cleared' | 'dismissed'

export type GroundTab = 'stability' | 'water' | 'slope'
export type MissionKind = 'drone' | 'crew' | 'satellite'
export interface Mission {
  id: string
  kind: MissionKind
  title: string
  objective: string
  condition: string
  asset: string
  site: TwinSite['id']
  lead: string
  crew: string
  notes: string
  /** Hours from the replay's now. */
  start: number
  phases: MissionPhase[]
  /** Minutes run so far; null before it starts. */
  elapsed: number | null
  stopped?: boolean
}
export const missionOver = (mission: Mission) =>
  !!mission.stopped || (mission.elapsed !== null && mission.elapsed >= missionMinutes(mission.phases))
export const missionRunning = (mission: Mission) => mission.elapsed !== null && !missionOver(mission)

export type Branch = 'A' | 'B'
export interface ActionRun {
  id: string
  /** Seconds since it was asked for. */
  age: number
  /** Index into the action's steps; -1 while only drafted. */
  step: number
  /** Seconds at which each step was reached. */
  log: number[]
}
export interface Dialog {
  kind: 'mission' | 'sources' | 'notice' | 'save'
  condition?: string
  action?: string
  mission?: MissionKind
  /** Hours from now, minutes on site and crew of an approved plan. */
  plan?: { start: number; onSite: number; crew: string }
}

/** How fast a mission's clock runs here: minutes of it a second. */
const MISSION_PACE = 0.5
/** Seconds between a request's steps, once it is sent. */
const STEP_SECONDS = 5

export function baseFor(point: Point): Point {
  return pointOnBearing(point, 205, 2600)
}
/** A survey flown along the line, `bearing` being the line's own there. */
export function dronePhases(point: Point, bearing: number, spacing = 110): MissionPhase[] {
  return flightPhases(baseFor(point), surveyBox(point, { along: 1400, across: 900, spacing, bearing }), 14, 20)
}
/** Which way a condition's line runs where the condition is. */
export function lineBearing(site: TwinSite, condition: TwinCondition): number {
  const line = lineOf(site, condition.asset)
  return line ? stationAlong(line.path, nearestOnLine(condition.point, line.path).along).bearing : 25
}

function seedMissions(twin: Twin): Mission[] {
  const condition = (id: string) => twin.sites.flatMap((site) => site.conditions).find((item) => item.id === id)!
  const make = (id: string, target: string, title: string, rest: Partial<Mission>): Mission => {
    const item = condition(target)
    return {
      id,
      kind: 'drone',
      title,
      objective: 'Photograph the ground and measure what has changed.',
      condition: target,
      asset: item.asset,
      site: item.site,
      lead: 'Duty lead',
      crew: 'Mapping drone, 2 people',
      notes: '',
      start: 0,
      phases: dronePhases(item.point, lineBearing(twin.sites.find((site) => site.id === item.site)!, item)),
      elapsed: null,
      ...rest,
    }
  }
  return [
    make('M-2411', 'erosion-26', 'Bank survey, km 26', { elapsed: 9 }),
    make('M-2412', 'slope', 'Slope walk, km 21', {
      kind: 'crew',
      crew: 'Ground crew, 3 people',
      start: 3,
      objective: 'Look for cracks and seeps above the pipe.',
      phases: crewPhases(condition('slope').point),
    }),
    make('M-2408', 'clearance', 'Clearance photos, span 3', { start: -20, elapsed: 9999 }),
  ]
}
/** Straight legs towards the place: the real roads are not in this replay. */
export const crewPhases = (point: Point, onSite = 90, from = 205): MissionPhase[] => [
  {
    id: 'drive',
    label: 'Drive out',
    minutes: 35,
    path: [pointOnBearing(point, from, 4200), pointOnBearing(point, from - 15, 1800), point],
  },
  { id: 'work', label: 'On site', minutes: onSite },
  {
    id: 'back',
    label: 'Drive back',
    minutes: 35,
    path: [point, pointOnBearing(point, from - 15, 1800), pointOnBearing(point, from, 4200)],
  },
]

export interface Live {
  condition: TwinCondition
  series: WatchSample[]
  value: number
  level: RiskLevel
  likelihood: number
  /** Hours from now at which it next reaches high, or null. */
  crossing: number | null
}

/** What a fire's outlook shows on the map: its edge by the hour, or the ground by the share of runs that reach it. */
export type FireView = 'hours' | 'chance' | 'off'
/** How a tower is looked at. */
export interface TowerView {
  side: boolean
  flight: 'spans' | 'orbit' | null
  gaps: boolean
  trees: boolean
}

const KEPT = 'corridor-twin:'
/** What an earlier load of this tab left, unless `valid` refuses it as an older version's. */
function kept<T>(name: string, initial: () => T, valid: (value: T) => boolean): T {
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEPT + name) ?? 'null') as T | null
    return stored && valid(stored) ? stored : initial()
  } catch {
    return initial()
  }
}
const keep = (name: string, value: unknown) => {
  try {
    sessionStorage.setItem(KEPT + name, JSON.stringify(value))
  } catch {
    // Storage is full or refused: the page still works, it just forgets.
  }
}

function useTwinState(twin: Twin) {
  const [params, setParams] = useSearchParams()
  const assetParam = twin.assets.find((item) => item.id === params.get('asset'))
  const conditions = useMemo(() => twin.sites.flatMap((site) => site.conditions), [twin])
  const condition = conditions.find((item) => item.id === params.get('condition')) ?? null
  const siteId = condition?.site ?? assetParam?.site ?? params.get('site')
  const site = twin.sites.find((item) => item.id === siteId) ?? twin.sites[1]
  const asset: TwinAsset | null = assetParam ?? null
  const pageParam = params.get('page') as PageId
  const page: PageId = pages.includes(pageParam) && (pageParam !== 'session' || condition) ? pageParam : 'control'
  const simulating = params.get('mode') === 'simulate' && page === 'control'

  const [towerLine, towerIndex] = (page === 'control' && !simulating && params.get('tower')?.split(':')) || []
  const tower = useMemo(() => {
    const line = site.lines.find((item) => item.id === towerLine)
    return line?.supports?.route[Number(towerIndex)]
      ? { line, supports: line.supports, index: Number(towerIndex) }
      : null
  }, [site, towerLine, towerIndex])
  // A place on a pipeline, as `line:km`.
  const pipeParam = (page === 'control' && !simulating && !tower && params.get('pipe')) || ''
  const pipe = useMemo(() => {
    const [id, km] = pipeParam.split(':')
    const line = site.lines.find((item) => item.id === id && item.kind === 'pipe')
    const along = Number(km) * 1000
    return line && Number.isFinite(along) ? { line, along: Math.min(lineLength(line.path), Math.max(0, along)) } : null
  }, [site, pipeParam])
  const [towerView, setTowerView] = useState<TowerView>({ side: false, flight: null, gaps: true, trees: true })

  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [effects, setEffects] = useState(true)
  const [fireView, setFireView] = useState<FireView>('hours')
  const [role, setRole] = useState<Role>('Operations')
  const [decisions, setDecisions] = useState<Record<string, Decision>>(() =>
    kept<Record<string, Decision>>(
      'decisions',
      () => ({}),
      (value) => Object.keys(value).every((id) => conditions.some((item) => item.id === id)),
    ),
  )
  const [missions, setMissions] = useState<Mission[]>(() =>
    kept<Mission[]>(
      'missions',
      () => seedMissions(twin),
      (value) =>
        value.every((item) => conditions.some(({ id }) => id === item.condition) && Array.isArray(item.phases)),
    ),
  )
  const [branch, setBranch] = useState<Branch>('A')
  const [branches, setBranches] = useState<Record<string, Record<Branch, Intervention[]>>>({})
  const [saved, setSaved] = useState<{ name: string; site: TwinSite['id']; items: Intervention[] }[]>([])
  const [runs, setRuns] = useState<Record<string, ActionRun[]>>(() =>
    kept<Record<string, ActionRun[]>>(
      'runs',
      () => ({}),
      (value) =>
        Object.entries(value).every(([id, list]) => {
          const actions = conditions.find((item) => item.id === id)?.actions
          return list.every((run) => actions?.some((action) => action.id === run.id))
        }),
    ),
  )
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [groundTab, setGroundTab] = useState<GroundTab>('stability')
  const nextId = useRef(Math.max(2419, ...missions.map(({ id }) => Number(id.slice(2)) || 0)) + 1)

  // The URL holds where you are; what you decide lasts for the visit.
  const go = useCallback(
    (to: {
      page?: PageId
      site?: TwinSite['id'] | null
      asset?: string | null
      condition?: string | null
      mode?: 'simulate' | null
      /** One support of a power line, as `line:index`. */
      tower?: string | null
      /** A place on a pipeline, as `line:km`. */
      pipe?: string | null
      /** The mission open on the missions page. */
      mission?: string | null
      /** Move without a new entry in the browser's history. */
      quiet?: boolean
    }) => {
      const { quiet, ...params } = to
      setParams(
        (old) => {
          const next = new URLSearchParams(old)
          for (const [key, value] of Object.entries(params)) {
            if (value) next.set(key, value)
            else next.delete(key)
          }
          // A tower is looked at within one place; going anywhere else leaves it.
          if (!to.tower) next.delete('tower')
          if (!to.pipe) next.delete('pipe')
          if (!to.mission) next.delete('mission')
          if (to.page === 'control') next.delete('page')
          if (to.page && to.mode === undefined) next.delete('mode')
          return next
        },
        { replace: quiet },
      )
    },
    [setParams],
  )
  // Another place has another clock: its now, not the hour the last one was left at.
  const [clockOf, setClockOf] = useState(site.id)
  if (clockOf !== site.id) {
    setClockOf(site.id)
    setTime(0)
    setPlaying(false)
  }

  const items = useMemo(
    () => (simulating ? (branches[site.id]?.[branch] ?? []) : []),
    [simulating, branches, site.id, branch],
  )
  const setItems = useCallback(
    (change: (old: Intervention[]) => Intervention[]) =>
      setBranches((old) => {
        const both = old[site.id] ?? { A: [], B: [] }
        return { ...old, [site.id]: { ...both, [branch]: change(both[branch]) } }
      }),
    [site.id, branch],
  )
  const intervene = useCallback(
    (kind: InterventionKind) => {
      nextId.current += 1
      const id = `i${nextId.current}`
      const now = time <= 0.05
      setItems((old) => [...old, { id, kind, at: now ? 1 : Math.round(time * 2) / 2 }])
      // Added at now, nothing has changed yet: run the clock so the answer shows.
      if (now) setPlaying(true)
    },
    [setItems, time],
  )
  const simulated = useMemo(
    () => new Map(items.length ? site.conditions.map((item) => [item.id, item.simulate(items)]) : []),
    [items, site],
  )

  // Requests move on by themselves once they are sent.
  const busy = Object.values(runs).some((list) => list.some((run) => run.step >= 0 && run.step < 99))
  const flying = missions.some(missionRunning)
  useEffect(() => {
    if (!busy && !flying) return
    const tick = window.setInterval(() => {
      if (document.hidden) return
      setMissions((old) =>
        old.some(missionRunning)
          ? old.map((item) => (missionRunning(item) ? { ...item, elapsed: item.elapsed! + MISSION_PACE } : item))
          : old,
      )
      setRuns((old) =>
        Object.fromEntries(
          Object.entries(old).map(([key, list]) => {
            const total = conditions.find((item) => item.id === key)?.actions ?? []
            return [
              key,
              list.map((run) => {
                const last = (total.find((item) => item.id === run.id)?.steps.length ?? 1) - 1
                if (run.step < 0 || run.step >= last)
                  return run.step >= last && run.step !== 99 ? { ...run, step: 99 } : run
                const age = run.age + 1
                return age - run.log[run.log.length - 1] >= STEP_SECONDS
                  ? { ...run, age, step: run.step + 1, log: [...run.log, age] }
                  : { ...run, age }
              }),
            ]
          }),
        ),
      )
    }, 1000)
    return () => window.clearInterval(tick)
  }, [busy, flying, conditions])

  const decide = useCallback(
    (id: string, decision: Decision) => setDecisions((old) => ({ ...old, [id]: decision })),
    [],
  )
  const schedule = useCallback((mission: Omit<Mission, 'id' | 'elapsed'>) => {
    const id = `M-${nextId.current}`
    nextId.current += 1
    // One planned for now sets off at once. A satellite's pass comes when it comes.
    const off = mission.kind !== 'satellite' && mission.start <= 0
    setMissions((old) => [...old, { ...mission, id, elapsed: off ? 0 : null }])
    setDecisions((old) => ({ ...old, [mission.condition]: 'acknowledged' }))
    return id
  }, [])
  useEffect(() => keep('decisions', decisions), [decisions])
  useEffect(() => keep('missions', missions), [missions])
  useEffect(() => keep('runs', runs), [runs])
  /** Back to the page as it first opens: no decisions, no requests, the three missions it comes with. */
  const startOver = useCallback(() => {
    setDecisions({})
    setRuns({})
    setMissions(seedMissions(twin))
  }, [twin])
  const changeMission = useCallback((id: string, change: Partial<Mission>) => {
    setMissions((old) => old.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [])
  /** Stops a mission. What it was sent to answer is open again, unless another mission still answers it. */
  const stopMission = useCallback(
    (mission: Mission) => {
      changeMission(mission.id, { stopped: true })
      if (missions.some((item) => item !== mission && item.condition === mission.condition && !item.stopped)) return
      setDecisions((old) => (old[mission.condition] === 'acknowledged' ? { ...old, [mission.condition]: 'open' } : old))
    },
    [missions, changeMission],
  )
  const ask = useCallback(
    (key: string, action: string) =>
      setRuns((old) =>
        old[key]?.some((run) => run.id === action)
          ? old
          : { ...old, [key]: [...(old[key] ?? []), { id: action, age: 0, step: -1, log: [] }] },
      ),
    [],
  )
  /** Sends a draft, writing it first where nobody has asked for it yet. */
  const send = useCallback((key: string, action: string) => {
    setRuns((old) => {
      const list = old[key] ?? []
      const drafted = list.some((run) => run.id === action)
      return {
        ...old,
        [key]: (drafted ? list : [...list, { id: action, age: 0, step: -1, log: [] }]).map((run) =>
          run.id === action && run.step < 0 ? { ...run, step: 0, log: [run.age] } : run,
        ),
      }
    })
    setDecisions((old) => ({ ...old, [key]: 'acted' }))
  }, [])

  const live = useCallback(
    (item: TwinCondition, at = time): Live => {
      const run = item.site === site.id ? simulated.get(item.id) : undefined
      const series = run?.series ?? item.series
      const value = valueAt(series, at)
      return {
        condition: item,
        series,
        value,
        level: riskLevel(value, item.rule),
        likelihood: likelihoodAt({ ...item, series, members: run?.members ?? item.members }, at),
        crossing: crossingTime(series, item.rule.high, item.rule.direction, at),
      }
    },
    [simulated, site.id, time],
  )
  const decisionOf = useCallback(
    (id: string): Decision => {
      const own = decisions[id] ?? 'open'
      if (own !== 'open' && own !== 'acknowledged') return own
      // A crew that has been there has acted on it. A survey has only looked.
      const done = missions.filter((item) => item.condition === id && missionOver(item) && !item.stopped)
      return done.some((item) => item.kind === 'crew') ? 'acted' : done.length ? 'acknowledged' : own
    },
    [decisions, missions],
  )

  return {
    twin,
    site,
    asset,
    tower,
    pipe,
    fireView,
    setFireView,
    towerView,
    setTowerView,
    condition,
    conditions,
    page,
    simulating,
    go,
    time,
    setTime,
    playing,
    setPlaying,
    effects,
    setEffects,
    role,
    setRole,
    decisionOf,
    decide,
    missions,
    schedule,
    changeMission,
    stopMission,
    startOver,
    mission: params.get('mission'),
    branch,
    setBranch,
    items,
    setItems,
    intervene,
    saved,
    setSaved,
    runs,
    ask,
    send,
    dialog,
    setDialog,
    groundTab,
    setGroundTab,
    live,
  }
}
export type TwinState = ReturnType<typeof useTwinState>
const TwinContext = createContext<TwinState | null>(null)

export function TwinProvider({ twin, children }: { twin: Twin; children: ReactNode }) {
  return <TwinContext.Provider value={useTwinState(twin)}>{children}</TwinContext.Provider>
}
export function useTwin(): TwinState {
  const state = useContext(TwinContext)
  if (!state) throw new Error('useTwin must be used within TwinProvider')
  return state
}
