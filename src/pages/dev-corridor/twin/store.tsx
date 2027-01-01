import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useAtom } from '@effect/atom-react'
import { useSearchParams } from 'react-router-dom'
import { useToolRegistry } from '@/lib/state/web/ToolState'
import { branchAtom, branchesAtom, resumeAtom, savedAtom } from '../state/visit'
import {
  crossingTime,
  riskLevel,
  valueAt,
  type RiskLevel,
  type WatchSample,
} from '@pgmaps/geo-toolkit/calculations/watch'
import { missionMinutes, type MissionPhase } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { lineLength, pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { LogEntry } from './shiftLog'
import type { Clearance } from './hazardGate'
import { changeWords, clearedWords, ending } from './missionForm'
import type { Paper } from './paper'
import { readStretch } from './lines'
import { likelihoodAt, type Twin } from './sites'
import type { JobId } from './windows'
import type { ApprovedPlan } from './WorkPlan'
import { draftSurvey, kits, planSurvey, splitPlan, type KitId, type SurveySummary } from './survey'
import {
  midSentence,
  clock,
  formatReading,
  type Intervention,
  type InterventionKind,
  type Point,
  type Role,
  type TwinAsset,
  type TwinCondition,
  type TwinSite,
} from './model'

export const pages = [
  'control',
  'risk',
  'missions',
  'weather',
  'ask',
  'ground',
  'vegetation',
  'log',
  'session',
] as const
export type PageId = (typeof pages)[number]
export type Decision = 'open' | 'acknowledged' | 'acted' | 'cleared' | 'dismissed'

export type GroundTab = 'stability' | 'water' | 'slope'
export type VegetationTab = 'fire' | 'green' | 'canopy'
export type MissionKind = 'drone' | 'crew' | 'satellite'
export interface Mission {
  id: string
  kind: MissionKind
  title: string
  objective: string
  /** The condition it answers. Null for a visit to a place nothing is wrong at. */
  condition: string | null
  /** What it goes to, where that is not a condition. */
  place?: { name: string; point: Point; pipe?: string }
  /** What a drone was sent to collect, and the area it flies. */
  survey?: SurveySummary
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
  /** Why it was called off before it left. It is `stopped` too, so nothing counts it as on its way. */
  cancelled?: string
  /** The limits an approved plan works to, where they are not those of the condition. */
  job?: JobId
  /** Who let it past a hazard that would have stopped it. */
  clearance?: Clearance
  /** Minutes run when it was marked complete by hand, before its time. */
  closedAt?: number
}
const decisionWords: Record<Decision, string> = {
  open: 'Reopened',
  acknowledged: 'Acknowledged',
  acted: 'Acted on',
  cleared: 'Cleared',
  dismissed: 'Dismissed',
}
export const missionOver = (mission: Mission) =>
  !!mission.stopped || (mission.elapsed !== null && mission.elapsed >= missionMinutes(mission.phases))
export const missionRunning = (mission: Mission) => mission.elapsed !== null && !missionOver(mission)

export type { Branch } from '../state/visit'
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
  kind: 'mission' | 'sources' | 'notice' | 'save' | 'digs'
  condition?: string
  action?: string
  mission?: MissionKind
  /** A place to visit instead of a condition. */
  place?: { name: string; point: Point; pipe?: string; asset: string; objective: string }
  /** The approved plan the mission is to carry out. */
  plan?: ApprovedPlan
  /** A start picked from a work window. */
  start?: number
}
/** What a crew found where two pipes cross, entered here. */
export interface CrossingCheck {
  /** The line on top. */
  top: string
  /** Metres of ground over each line, where it was measured. */
  cover: Record<string, number>
  who: string
  at: string
}

/** How fast a mission's clock runs here: minutes of it a second. */
const MISSION_PACE = 0.5
/** Seconds between a request's steps, once it is sent. */
const STEP_SECONDS = 5

function seedMissions(twin: Twin): Mission[] {
  const condition = (id: string) => twin.sites.flatMap((site) => site.conditions).find((item) => item.id === id)!
  const make = (
    id: string,
    target: string,
    title: string,
    rest: Partial<Mission>,
    kit?: KitId,
    reach?: number,
  ): Mission => {
    const item = condition(target)
    const site = twin.sites.find((entry) => entry.id === item.site)!
    const { phases, survey } = splitPlan(
      planSurvey(site, item.asset, draftSurvey(site, item.asset, item.point, kit ?? 'photos', reach)),
    )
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
      phases: phases ?? [],
      ...(kit && { survey, objective: `${kits[kit].gives}, to see: ${kits[kit].shows.toLowerCase()}.` }),
      elapsed: null,
      ...rest,
    }
  }
  return [
    make('M-2411', 'erosion-26', 'Bank survey, km 26', { elapsed: 9 }, 'photos', 1800),
    make('M-2412', 'slope', 'Slope walk, km 21', {
      kind: 'crew',
      crew: 'Ground crew, 3 people',
      start: 3,
      objective: 'Look for cracks and seeps above the pipe.',
      phases: crewPhases(condition('slope').point),
    }),
    make('M-2408', 'clearance', 'Clearance photos, span 3', { start: -20, elapsed: 9999 }, 'closeup'),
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
  // Part of a line, or all of one that is nobody's asset here, as `line:from-to` in kilometres.
  const stretchParam = (page === 'control' && !simulating && !tower && !pipe && params.get('stretch')) || ''
  const stretch = useMemo(() => readStretch(site, stretchParam), [site, stretchParam])
  // Which of an asset's lines its panel is on, where it has several.
  const lineParam = params.get('line')
  const [towerView, setTowerView] = useState<TowerView>({ side: false, flight: null, gaps: true, trees: true })

  const registry = useToolRegistry()
  const [resume] = useState(() => registry.get(resumeAtom))
  const [time, setTime] = useState(resume?.site === site.id ? resume.time : 0)
  const [playing, setPlaying] = useState(false)
  const [effects, setEffects] = useState(true)
  const [fireView, setFireView] = useState<FireView>('hours')
  /** Whether the reader asked to see what was recorded after now. */
  const [happened, setHappened] = useState(false)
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
        value.every(
          (item) =>
            (item.condition === null || conditions.some(({ id }) => id === item.condition)) &&
            Array.isArray(item.phases) &&
            (item.kind !== 'drone' || typeof item.survey?.speed === 'number'),
        ),
    ),
  )
  const [paper, setPaper] = useState<Paper>('dark')
  const [who, setWho] = useState(() =>
    kept<string>(
      'who',
      () => '',
      (value) => typeof value === 'string',
    ),
  )
  const [log, setLog] = useState<LogEntry[]>(() =>
    kept<LogEntry[]>(
      'log',
      () => [],
      (value) => value.every((entry) => twin.sites.some(({ id }) => id === entry.site)),
    ),
  )
  const [checks, setChecks] = useState<Record<string, CrossingCheck>>(() =>
    kept<Record<string, CrossingCheck>>(
      'checks',
      () => ({}),
      (value) => typeof value === 'object',
    ),
  )
  const [parcel, setParcel] = useState<number | null>(null)
  const [branch, setBranch] = useAtom(branchAtom)
  const [branches, setBranches] = useAtom(branchesAtom)
  // Both branches read side by side. The map goes on showing the chosen one.
  const [comparing, setComparing] = useState(false)
  const [saved, setSaved] = useAtom(savedAtom)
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
  const [vegetationTab, setVegetationTab] = useState<VegetationTab>('fire')
  /** The tree looked at beside a scanned span, as `site:tree`. */
  const [tallTree, setTallTree] = useState<string | null>(null)
  const nextId = useRef(Math.max(resume?.nextId ?? 2420, ...missions.map(({ id }) => (Number(id.slice(2)) || 0) + 1)))
  // Save the last committed hour only on departure. Playback and camera flights always start stopped.
  const remember = useEffectEvent(() => {
    registry.set(resumeAtom, { site: site.id, time, nextId: nextId.current })
  })
  useLayoutEffect(() => () => remember(), [])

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
      /** Part of a line, as `line:from-to` in kilometres. */
      stretch?: string | null
      /** Which line of the asset, where it has several. */
      line?: string | null
      /** The mission open on the missions page. */
      mission?: string | null
      /** The condition open on the risk page. It does not move the clock or the map to its place. */
      row?: string | null
      /** How the risk page is arranged. */
      by?: string | null
      /** Which decisions the risk page lists. */
      show?: string | null
      /** Move without a new entry in the browser's history. */
      quiet?: boolean
    }) => {
      const { quiet, ...params } = to
      // A flight belongs to the tower it is at. Left running, the next tower opened would take off by itself.
      if (!to.tower) setTowerView((old) => (old.flight ? { ...old, flight: null } : old))
      setParams(
        () => {
          // The address itself, not the last one drawn: a second press before the first is drawn would undo it.
          const next = new URLSearchParams(window.location.search)
          for (const [key, value] of Object.entries(params)) {
            if (value) next.set(key, value)
            else next.delete(key)
          }
          // A tower is looked at within one place; going anywhere else leaves it.
          if (!to.tower) next.delete('tower')
          if (!to.pipe) next.delete('pipe')
          if (!to.stretch) next.delete('stretch')
          if (!to.line) next.delete('line')
          if (!to.mission) next.delete('mission')
          if (to.page && to.page !== 'risk') for (const key of ['row', 'by', 'show']) next.delete(key)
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
    [site.id, branch, setBranches],
  )
  const intervene = useCallback(
    (kind: InterventionKind, plan?: { at: number; hours: number }) => {
      nextId.current += 1
      const id = `i${nextId.current}`
      if (plan) {
        // The same plan tried twice is still one piece of work.
        setItems((old) => [...old.filter((item) => item.kind !== kind || !item.hours), { id, kind, ...plan }])
        return
      }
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

  /** Writes a line of the shift log, in the name of whoever is on shift unless it came from someone else. */
  const note = useCallback(
    (entry: Omit<LogEntry, 'id' | 'at' | 'who'> & { who?: string }) =>
      setLog((old) => [
        ...old,
        {
          ...entry,
          id: (old[old.length - 1]?.id ?? 0) + 1,
          at: new Date().toISOString(),
          who: entry.who ?? (who.trim() || 'Duty operator'),
        },
      ]),
    [who],
  )
  /** The replay clock a line is stamped with: another place's stands at its own now. */
  const timeAt = useCallback((at: TwinSite['id']) => (at === site.id ? time : 0), [site.id, time])
  // What the clock below reads, without starting it over at every step.
  const latest = useRef({ missions, runs, note })
  useEffect(() => {
    latest.current = { missions, runs, note }
  })

  // Requests move on by themselves once they are sent.
  const busy = Object.values(runs).some((list) => list.some((run) => run.step >= 0 && run.step < 99))
  const flying = missions.some(missionRunning)
  useEffect(() => {
    if (!busy && !flying) return
    const tick = window.setInterval(() => {
      if (document.hidden) return
      const now = latest.current
      for (const item of now.missions)
        if (missionRunning(item) && item.elapsed! + MISSION_PACE >= missionMinutes(item.phases))
          now.note({
            who: `${item.crew.split(',')[0]} (simulated)`,
            site: item.site,
            time: 0,
            kind: 'mission',
            text: `${item.id} is back: ${item.title}.${item.kind === 'drone' && item.condition ? ' It has looked; nobody has acted yet.' : ''}`,
            mission: item.id,
            ...(item.condition && { condition: item.condition }),
          })
      for (const [key, list] of Object.entries(now.runs))
        for (const run of list) {
          const target = conditions.find((item) => item.id === key)
          const action = target?.actions.find((item) => item.id === run.id)
          if (!target || !action || run.step < 0 || run.step >= action.steps.length - 1) continue
          if (run.age + 1 - run.log[run.log.length - 1] < STEP_SECONDS || run.step + 1 < action.steps.length - 1)
            continue
          now.note({
            who: `${action.team} (simulated)`,
            site: target.site,
            time: 0,
            kind: 'reply',
            text: action.result,
            condition: key,
          })
        }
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
    (id: string, decision: Decision, why?: string) => {
      setDecisions((old) => ({ ...old, [id]: decision }))
      const item = conditions.find((entry) => entry.id === id)
      if (!item) return
      const at = timeAt(item.site)
      note({
        site: item.site,
        time: at,
        kind: 'decision',
        condition: id,
        text: `${decisionWords[decision]} ${item.name}, ${item.place}: ${formatReading(item, valueAt(item.series, at))} ${item.readingOf} on ${clock(twin.sites.find(({ id: place }) => place === item.site)!, at)}.${why ? ` ${why}.` : ''}`,
      })
    },
    [conditions, twin, note, timeAt],
  )
  const schedule = useCallback(
    (mission: Omit<Mission, 'id' | 'elapsed'>) => {
      const id = `M-${nextId.current}`
      nextId.current += 1
      // One planned for now sets off at once. A satellite's pass comes when it comes.
      const off = mission.kind !== 'satellite' && mission.start <= 0
      setMissions((old) => [...old, { ...mission, id, elapsed: off ? 0 : null }])
      const { condition: target } = mission
      // Sending someone to look does not take back what was already done about it.
      if (target) setDecisions((old) => (old[target] === 'acted' ? old : { ...old, [target]: 'acknowledged' }))
      const at = twin.sites.find((item) => item.id === mission.site)!
      note({
        site: mission.site,
        time: timeAt(mission.site),
        kind: 'mission',
        mission: id,
        ...(target && { condition: target }),
        text: `${off ? `Sent ${id}` : `Planned ${id} for ${clock(at, mission.start)}`}: ${mission.title}. ${mission.crew}.${clearedWords(mission.clearance)}`,
      })
      return id
    },
    [twin, note, timeAt],
  )
  useEffect(() => keep('decisions', decisions), [decisions])
  useEffect(() => keep('missions', missions), [missions])
  useEffect(() => keep('runs', runs), [runs])
  useEffect(() => keep('log', log), [log])
  useEffect(() => keep('who', who), [who])
  useEffect(() => keep('checks', checks), [checks])
  /** Back to the page as it first opens. The log stays: it is the record of what was done, this included. */
  const startOver = useCallback(() => {
    setDecisions({})
    setRuns({})
    setMissions(seedMissions(twin))
    setChecks({})
    setBranches({})
    setSaved([])
    setBranch('A')
    setComparing(false)
    note({
      site: site.id,
      time: 0,
      kind: 'note',
      text: 'Started the demonstration over: decisions, requests, missions, crossing finds and what-if branches were cleared at every place.',
    })
  }, [twin, site.id, note, setBranches, setSaved, setBranch])
  const changeMission = useCallback((id: string, change: Partial<Mission>) => {
    setMissions((old) => old.map((item) => (item.id === id ? { ...item, ...change } : item)))
  }, [])
  /** Sets a mission off now. A satellite is not moved: its clock jumps to the pass. */
  const startMission = useCallback(
    (mission: Mission, clearance = mission.clearance) => {
      changeMission(mission.id, {
        elapsed: 0,
        start: mission.kind === 'satellite' ? mission.start : 0,
        ...(clearance && { clearance }),
      })
      note({
        site: mission.site,
        time: timeAt(mission.site),
        kind: 'mission',
        mission: mission.id,
        text: `Started ${mission.id}: ${mission.title}.${clearedWords(clearance)}`,
      })
    },
    [changeMission, note, timeAt],
  )
  const finishMission = useCallback(
    (mission: Mission) => {
      changeMission(mission.id, { elapsed: missionMinutes(mission.phases), closedAt: mission.elapsed ?? 0 })
      const { condition: target } = mission
      if (target) setDecisions((old) => ({ ...old, [target]: mission.kind === 'crew' ? 'acted' : 'acknowledged' }))
      note({
        site: mission.site,
        time: timeAt(mission.site),
        kind: 'mission',
        mission: mission.id,
        text: `Marked ${mission.id} complete: ${mission.title}.`,
      })
    },
    [changeMission, note, timeAt],
  )
  /** Moves a planned mission, or gives it to others. */
  const editMission = useCallback(
    (mission: Mission, next: Mission) => {
      const at = twin.sites.find((item) => item.id === mission.site)!
      const text = changeWords(at, mission, next)
      if (!text) return
      changeMission(mission.id, next)
      note({ site: mission.site, time: timeAt(mission.site), kind: 'mission', mission: mission.id, text })
    },
    [twin, changeMission, note, timeAt],
  )
  /**
   * Stops a mission, or with a reason calls off one that has not left. What it was sent to answer is open again, unless
   * another mission still answers it.
   */
  const stopMission = useCallback(
    (mission: Mission, why?: string) => {
      const { condition: target } = mission
      const reopens =
        !!target &&
        decisions[target] === 'acknowledged' &&
        !missions.some((item) => item !== mission && item.condition === target && !item.stopped)
      changeMission(mission.id, { stopped: true, ...(why && { cancelled: why }) })
      note({
        site: mission.site,
        time: timeAt(mission.site),
        kind: 'mission',
        mission: mission.id,
        text: `${why ? 'Cancelled' : 'Stopped'} ${mission.id}: ${mission.title}.${why ? ` Reason: ${ending(why)}` : ''}${reopens ? ' What it answered is open again.' : ''}`,
      })
      if (!target || !reopens) return
      setDecisions((old) => (old[target] === 'acknowledged' ? { ...old, [target]: 'open' } : old))
    },
    [missions, decisions, changeMission, note, timeAt],
  )
  /** Keeps what a crew found at a crossing. Null takes it back. */
  const checkCrossing = useCallback(
    (at: TwinSite['id'], id: string, found: Pick<CrossingCheck, 'top' | 'cover'> | null, words: string) => {
      setChecks((old) => {
        const rest = Object.fromEntries(Object.entries(old).filter(([key]) => key !== id))
        return found
          ? { ...rest, [id]: { ...found, who: who.trim() || 'Duty operator', at: new Date().toISOString() } }
          : rest
      })
      note({ site: at, time: timeAt(at), kind: 'field', text: words })
    },
    [who, note, timeAt],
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
  const send = useCallback(
    (key: string, action: string) => {
      const target = conditions.find((item) => item.id === key)
      const asked = target?.actions.find((item) => item.id === action)
      if (target && asked)
        note({
          site: target.site,
          time: timeAt(target.site),
          kind: 'request',
          condition: key,
          text: `Sent to ${asked.team.toLowerCase()}: ${asked.title}, for ${midSentence(target.name)} at ${target.place}, which read ${formatReading(target, valueAt(target.series, timeAt(target.site)))} on ${clock(twin.sites.find(({ id }) => id === target.site)!, timeAt(target.site))}.`,
        })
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
    },
    [conditions, twin, note, timeAt],
  )

  const read = useCallback((item: TwinCondition, at: number, run?: ReturnType<TwinCondition['simulate']>): Live => {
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
  }, [])
  const live = useCallback(
    (item: TwinCondition, at = time): Live =>
      read(item, at, item.site === site.id ? simulated.get(item.id) : undefined),
    [read, simulated, site.id, time],
  )
  /** A condition as the replay has it now, whatever is being tried in What-if. */
  const outlook = useCallback((item: TwinCondition): Live => read(item, 0), [read])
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

  /** Who last decided on a condition, and when. */
  const decidedBy = useCallback(
    (id: string) =>
      [...log].reverse().find((entry) => entry.condition === id && ['decision', 'request'].includes(entry.kind)),
    [log],
  )

  return {
    twin,
    site,
    asset,
    tower,
    pipe,
    stretch,
    lineParam,
    fireView,
    setFireView,
    happened,
    setHappened,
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
    startMission,
    finishMission,
    editMission,
    stopMission,
    who,
    setWho,
    paper,
    setPaper,
    log,
    note,
    decidedBy,
    checks,
    checkCrossing,
    parcel,
    setParcel,
    startOver,
    mission: params.get('mission'),
    row: params.get('row'),
    by: params.get('by'),
    show: params.get('show'),
    branch,
    setBranch,
    branches: branches[site.id],
    comparing,
    setComparing,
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
    vegetationTab,
    setVegetationTab,
    tallTree,
    setTallTree,
    live,
    outlook,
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
