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
import { pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { likelihoodAt, type Twin } from './sites'
import type { Intervention, InterventionKind, Point, Role, TwinAsset, TwinCondition, TwinSite } from './model'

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
}

/** How fast a mission's clock runs here: minutes of it a second. */
const MISSION_PACE = 0.5
/** Seconds between a request's steps, once it is sent. */
const STEP_SECONDS = 5

export function baseFor(point: Point): Point {
  return pointOnBearing(point, 205, 2600)
}
export function dronePhases(point: Point): MissionPhase[] {
  return flightPhases(baseFor(point), surveyBox(point, { along: 1400, across: 900, spacing: 110, bearing: 25 }), 14, 20)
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
      phases: dronePhases(item.point),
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
export const crewPhases = (point: Point, onSite = 90): MissionPhase[] => [
  {
    id: 'drive',
    label: 'Drive out',
    minutes: 35,
    path: [pointOnBearing(point, 205, 4200), pointOnBearing(point, 190, 1800), point],
  },
  { id: 'work', label: 'On site', minutes: onSite },
  {
    id: 'back',
    label: 'Drive back',
    minutes: 35,
    path: [point, pointOnBearing(point, 190, 1800), pointOnBearing(point, 205, 4200)],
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

/** How a tower is looked at. */
export interface TowerView {
  side: boolean
  flight: 'spans' | 'orbit' | null
  gaps: boolean
  trees: boolean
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
  const [towerView, setTowerView] = useState<TowerView>({ side: false, flight: null, gaps: true, trees: true })

  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [effects, setEffects] = useState(true)
  const [role, setRole] = useState<Role>('Operations')
  const [decisions, setDecisions] = useState<Record<string, Decision>>({})
  const [missions, setMissions] = useState<Mission[]>(() => seedMissions(twin))
  const [branch, setBranch] = useState<Branch>('A')
  const [branches, setBranches] = useState<Record<string, Record<Branch, Intervention[]>>>({})
  const [saved, setSaved] = useState<{ name: string; site: TwinSite['id']; items: Intervention[] }[]>([])
  const [runs, setRuns] = useState<Record<string, ActionRun[]>>({})
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [groundTab, setGroundTab] = useState<GroundTab>('stability')
  const nextId = useRef(2420)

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
    setMissions((old) => [...old, { ...mission, id, elapsed: null }])
    setDecisions((old) => ({ ...old, [mission.condition]: 'acknowledged' }))
    return id
  }, [])
  const changeMission = useCallback((id: string, change: Partial<Mission>) => {
    setMissions((old) => old.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [])
  const ask = useCallback(
    (key: string, action: string) =>
      setRuns((old) =>
        old[key]?.some((run) => run.id === action)
          ? old
          : { ...old, [key]: [...(old[key] ?? []), { id: action, age: 0, step: -1, log: [] }] },
      ),
    [],
  )
  const send = useCallback((key: string, action: string) => {
    setRuns((old) => ({
      ...old,
      [key]: old[key].map((run) => (run.id === action && run.step < 0 ? { ...run, step: 0, log: [run.age] } : run)),
    }))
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
  const decisionOf = useCallback((id: string): Decision => decisions[id] ?? 'open', [decisions])

  return {
    twin,
    site,
    asset,
    tower,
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
