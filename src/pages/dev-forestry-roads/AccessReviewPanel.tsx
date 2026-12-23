import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Crosshair, MapPin, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import { RoadSelect } from './Controls'
import { RoadSection } from './SidebarParts'
import type { SidebarProps } from './DesignSidebarBody'
import {
  ACCESS_START_COLORS,
  accessEndPoint,
  accessStarts,
  compareAccessRoutes,
  MAX_ACCESS_STARTS,
  isActiveRoad,
  pickActiveRoad,
  type AccessEnd,
  type AccessReview,
  type AccessReviewInput,
  type AccessRow,
  type AccessStart,
  type AccessStartMode,
  accessConnector,
  type AccessOrigin,
} from './accessReview'
import { nearestFsrConnections } from './fsrNetwork'
import { distance } from './engine'
import { costParts, DEFAULT_CROSS_DRAIN_COST, ROUTE_GOALS, type RouteGoal } from './routeComparison'
import { crossDrainAllowanceNote } from './foundRoadSearch'
import { projectCurrency } from './costPlaces/projectLocation'
import { resolvedGroundWindow } from './groundTrend'
import { DEFAULT_ROUTE_OPTIONS } from './routing'
import { DEFAULT_DRAINAGE_SETTINGS } from './drainageRun'
import { loadRegionalTerrain, localMetricGrid } from './terrain'
import { parseProject } from './project'
import { DEFAULT_SKID_RULE } from './skidReach'
import { touchesBc } from './demSources'
import { blockInterior, interiorAlternatives } from './blockAccess'
import { isPlanRoad } from './planBlockSite'
import { existingRoadQueryBounds, loadBcExistingRoads } from './existingRoads'
import { awaitingFirstRoad, withAddedAlignments } from './investigationWorkspace'
import { departureBearingAt } from './haulDestination'
import { projectHaulField } from './haulReview'
import { HarvestFields } from './HarvestFields'
import { HarvestResults } from './HarvestResults'
import { compareHarvest, type HarvestReview } from './harvestComparison'
import { DEFAULT_VEHICLE_CHECK } from './sweptPath'
import { screenCoverLines } from './cableLayout/cableLayoutClient'
import { DEFAULT_JUNCTION_RULE, type JunctionOrientation } from './junctionOrientation'
import type { Coordinate, RoadProject, TerrainSource } from './types'
import { insetBox } from '@/components/ui/inset-box'

const MAX_ROADS = 20
const CORRIDOR_HALF_WIDTH_M = 180
const money = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : `$${Math.round(n).toLocaleString('en-CA')}`
const length = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`)
const grade = (p: number | null) => (p === null ? '—' : `${p.toFixed(1)}%`)
const GOAL_LABEL = Object.fromEntries(ROUTE_GOALS.map((goal) => [goal.id, goal.label])) as Record<RouteGoal, string>

/** A point the plan shows for the review: the end, or where a road would join an existing one. */
export interface AccessMark {
  coordinate: Coordinate
  label: string
  color: string
}

/** How far to look for a mapped road to start from: the next distance only when the last found none. */
const ROAD_SEARCH_KM = [1, 4, 8]

/**
 * Pick where a new road has to reach, and compare roads to it from the roads it could leave: the
 * nearest active FSRs, or a road picked on the plan. Each start is compared by the route goals; the
 * plan shows every variant, and one can be added as a road.
 */
export function AccessReviewPanel({ full, ...p }: SidebarProps & { full: boolean }) {
  const w = p.workspace
  const { project, source } = w
  const currency = projectCurrency(project.costLocation)
  const crossDrainCost = currency === 'CAD' ? DEFAULT_CROSS_DRAIN_COST : 0
  const blocks = useMemo(
    () =>
      project.context
        .filter((feature) => feature.kind === 'harvest' && feature.geometry.type === 'Polygon')
        // Planned blocks are what access is for; a harvested block is still offered for a re-entry.
        .sort(
          (a, b) => Number(b.harvestEvidence?.status === 'proposed') - Number(a.harvestEvidence?.status === 'proposed'),
        ),
    [project.context],
  )
  const firstRoad = awaitingFirstRoad(project)
  const [endKind, setEndKind] = useState<'point' | 'block' | 'road'>(firstRoad || blocks.length ? 'block' : 'point')
  const [reach, setReach] = useState<'inside' | 'edge'>(firstRoad ? 'inside' : 'edge')
  // "This road": the active road's start or end, for a connector that extends it to an FSR.
  const [roadEnd, setRoadEnd] = useState<'start' | 'end'>('end')
  const [regional, setRegional] = useState(false)
  const [scope, setScope] = useState('')
  const [endPoint, setEndPoint] = useState<Coordinate | null>(null)
  const [chosenBlock, setChosenBlock] = useState('')
  const block = blocks.find((candidate) => candidate.id === chosenBlock) ?? blocks[0]
  const [startKind, setStartKind] = useState<AccessStartMode['kind']>(firstRoad ? 'mapped' : 'nearest')
  const hasRoads = project.context.some((feature) => feature.kind === 'existing-road' && !isPlanRoad(feature))
  const [ended, setEnded] = useState(false)
  const hasEnded = project.context.some((feature) => feature.roadEvidence?.lifecycleStatus === 'RETIRED')
  const loadAroundBlock =
    (!hasRoads || (ended && !hasEnded)) &&
    project.terrain.kind !== 'demo' &&
    !project.terrain.localPlane &&
    block?.geometry.type === 'Polygon' &&
    touchesBc(block.geometry.coordinates[0] as Coordinate[])
  // Switch to the block just drawn, even if a different block was selected before drawing.
  const drawingAfter = useRef<Set<string> | null>(null)
  useEffect(() => {
    const previous = drawingAfter.current
    if (!previous) return
    const drawn = blocks.find((item) => !previous.has(item.id))
    if (drawn) {
      setSite('')
      setChosenBlock(drawn.id)
      setEndKind('block')
    }
    if (!p.drawing) drawingAfter.current = null
  }, [blocks, p.drawing])
  const [count, setCount] = useState(3)
  const [roadId, setRoadId] = useState<string | null>(null)
  const pickedRoad = project.context.find((feature) => feature.id === roadId)
  const [goals, setGoals] = useState<RouteGoal[]>(['cost', 'shortest', 'gentle', 'drainage'])
  const [picking, setPicking] = useState<'end' | 'road' | null>(null)
  // Places each junction along its host so loaded trucks turn out toward the haul destination.
  const destination = project.haulDestination?.destination ?? null
  const [orientChoice, setOrient] = useState(true)
  const orient = orientChoice && !!destination
  const [serviceMode, setServiceMode] = useState(false)
  const [editing, setEditing] = useState(false)
  const harvestMode = serviceMode && endKind === 'block' && reach === 'inside' && !!block
  const plan = project.harvestPlanning?.blockId === block?.id ? project.harvestPlanning : undefined
  const dirty = editing || !plan || !project.totalCostPlanning
  const [run, setRun] = useState<{
    harvest?: HarvestReview
    review: AccessReview
    context: RoadProject['context']
    key: string
    source: typeof source
    scope: string
    origin: AccessOrigin | null
    picked: boolean
    /** Set when the run searched regional terrain; adding a road then opens it as its own project. */
    regional: { source: TerrainSource; metadata: RoadProject['terrain'] } | null
  } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  // Memoised: the start preview and the plan marks follow these, and a new object every render
  // would send new marks to the page every render.
  const active = w.alignment
  const origin = useMemo(
    (): AccessOrigin | null =>
      endKind === 'road'
        ? {
            alignmentId: active.id,
            alignmentName: active.name,
            endpoint: roadEnd,
            coordinate: (roadEnd === 'start' ? active.points[0] : active.points.at(-1)!).coordinate,
          }
        : null,
    [endKind, roadEnd, active],
  )
  const [open, setOpen] = useState(() => firstRoad && block?.harvestEvidence?.sourceId === 'plan-block')
  const [site, setSite] = useState('')
  const middle = useMemo(() => {
    if (endKind !== 'block' || !block || reach !== 'inside') return null
    try {
      return blockInterior(block)
    } catch (cause) {
      return cause instanceof Error ? cause.message : 'Check the block outline or pick an end on the plan.'
    }
  }, [block, reach, endKind])
  const sites = useMemo(() => {
    if (!open || !block || !middle || typeof middle === 'string') return []
    return interiorAlternatives(block, middle, source, project.terrain.resolutionM, localMetricGrid(middle))
  }, [open, block, middle, source, project.terrain.resolutionM])
  const alternate = sites.find((option) => option.coordinate.join(',') === site)
  const interior = alternate?.coordinate ?? middle
  const end = useMemo((): AccessEnd | null => {
    if (origin) return { kind: 'point', coordinate: origin.coordinate }
    if (endKind === 'point') return endPoint ? { kind: 'point', coordinate: endPoint } : null
    if (interior) return typeof interior === 'string' ? null : { kind: 'point', coordinate: interior }
    return block ? { kind: 'block', block } : null
  }, [origin, endKind, endPoint, block, interior])
  const endName = origin
    ? `${origin.alignmentName} ${origin.endpoint}`
    : endKind === 'block' && block
      ? block.name
      : 'Picked end'
  // The FSRs a road could be picked from, nearest first, when starting from a road you choose.
  const nearby = useMemo(
    () => (end ? nearestFsrConnections(accessEndPoint(end), project.context, 10) : []),
    [end, project.context],
  )
  const mode = useMemo(
    (): AccessStartMode | null =>
      startKind === 'road'
        ? roadId
          ? { kind: 'road', roadId }
          : null
        : startKind === 'mapped' && endKind === 'block'
          ? { kind: 'mapped', count, ...(ended ? { ended } : {}) }
          : { kind: 'nearest', count },
    [startKind, count, roadId, endKind, ended],
  )
  // A road chosen and then closed or retired stays chosen and blocks the run, rather than the
  // review quietly starting from another road.
  const pickedUnavailable = startKind === 'road' && !!roadId && (!pickedRoad || !isActiveRoad(pickedRoad))
  // Invalidate when the search inputs, terrain or the project’s context layers change.
  const key = JSON.stringify([
    endKind,
    endKind === 'block' && [block?.id, reach],
    end?.kind === 'point' ? end.coordinate : end?.block.geometry,
    mode,
    goals,
    regional,
    project.settings,
    project.routeSearch,
    project.standards,
    project.sharedCrossingCosts,
    project.drainage?.settings,
    active.template,
    origin,
    endName,
    currency,
    orient,
    project.haulDestination,
    harvestMode,
    harvestMode && [plan, project.totalCostPlanning, active.vehicleCheck, dirty],
  ])
  const stale = !!run && (run.key !== key || run.source !== source || run.context !== project.context)
  const review = run && !stale && !run.harvest ? run.review : null
  const harvest = run && !stale ? run.harvest : undefined
  const current = harvest?.options.find((o) => o.id === selected) ?? harvest?.options[0]

  // Where roads would start, shown before anything is run: the snapped junctions on the plan.
  const previewStarts = useMemo((): AccessStart[] => {
    if (!open || !end || !mode) return []
    try {
      return accessStarts(end, project.context, mode)
    } catch {
      return []
    }
  }, [open, end, mode, project.context])
  const { onPreviewAccessMarks, onPreviewRoutes, onPickOnPlan } = p
  // The plan shows the review only while its section is open: a block is the default end, so an
  // unopened panel would otherwise put start chips on every scenario's plan and legend.
  const marks = useMemo((): AccessMark[] | null => {
    if (!open) return null
    if (harvest)
      return current
        ? [
            { coordinate: current.junction, label: 'Junction', color: '#2563eb' },
            ...current.decks.map((d) => ({ coordinate: d.centre, label: 'Deck', color: '#d97706' })),
          ]
        : null
    const starts = review ? review.attempts.map((attempt) => attempt.start) : previewStarts
    const all = [
      ...(end?.kind === 'point' ? [{ coordinate: end.coordinate, label: 'End', color: '#0f172a' }] : []),
      ...starts.map((start, i) => ({
        coordinate: start.target.coordinate,
        label: `Start ${i + 1} · ${start.target.name}`,
        color: ACCESS_START_COLORS[i % ACCESS_START_COLORS.length],
      })),
    ]
    return all.length ? all : null
  }, [open, review, previewStarts, end, harvest, current])
  useEffect(() => onPreviewAccessMarks?.(marks), [marks, onPreviewAccessMarks])
  useEffect(() => () => onPreviewAccessMarks?.(null), [onPreviewAccessMarks])
  const lines = useMemo(
    () =>
      open && current
        ? [
            ...current.roads.map((r) => ({
              id: r.id + ':' + r.alignment!.id,
              label: r.label,
              color: '#2563eb',
              coordinates: r.coordinates,
              selected: true,
            })),
            ...current.decks.map((d, i) => ({
              id: 'deck-' + i,
              label: 'Deck',
              color: '#d97706',
              coordinates: d.footprint,
              selected: true,
            })),
            ...[current.exit.empty, current.exit.loaded].flatMap((path, i) =>
              path && path.coordinates.length > 1
                ? [
                    {
                      id: 'exit-' + i,
                      label: i ? 'Loaded haul' : 'Return haul',
                      color: i ? '#0f766e' : '#7c3aed',
                      coordinates: path.coordinates,
                      selected: true,
                    },
                  ]
                : [],
            ),
          ]
        : open && review
          ? review.rows.map((row) => ({
              id: `access-${row.id}`,
              label: `${row.startIndex + 1}. ${row.label}`,
              color: ACCESS_START_COLORS[row.startIndex % ACCESS_START_COLORS.length],
              selected: row.id === selected,
              coordinates: row.coordinates,
            }))
          : null,
    [open, review, selected, current],
  )
  const previewCoverage = p.onPreviewSkidReach
  useEffect(() => {
    if (!open || !current || !previewCoverage) return
    previewCoverage(current.unserved)
    return () => previewCoverage(null)
  }, [open, current, previewCoverage])
  useEffect(() => onPreviewRoutes?.(lines), [lines, onPreviewRoutes])
  useEffect(() => () => onPreviewRoutes?.(null), [onPreviewRoutes])
  useEffect(() => () => onPickOnPlan?.(null), [onPickOnPlan])

  const pick = (what: 'end' | 'road') => {
    if (!onPickOnPlan) return
    if (picking === what) {
      setPicking(null)
      onPickOnPlan(null)
      return
    }
    setPicking(what)
    onPickOnPlan(
      what === 'end' ? 'Click the plan where the road has to reach.' : 'Click the road it should start from.',
      (at) => {
        setPicking(null)
        if (what === 'end') setEndPoint(at)
        else {
          const road = pickActiveRoad(at, w.project.context)
          if (road) choose(road.id)
          else w.setError('No active road within 250 m of that point. Load roads, or click closer to one.')
        }
      },
    )
  }

  /** Picks the road to start from and highlights it on the plan. */
  const choose = (id: string) => {
    setRoadId(id)
    const road = w.project.context.find((feature) => feature.id === id)
    if (road) p.onReviewRoad?.(road, true)
  }
  const findNearby = async () => {
    if (!end || !p.onLoadFsrsNear || abort.current || w.busy) return
    const controller = new AbortController()
    abort.current = controller
    w.setBusy('Finding nearby FSRs…')
    try {
      const loaded = await p.onLoadFsrsNear(accessEndPoint(end), controller.signal)
      if (loaded && !controller.signal.aborted) {
        setScope(loaded.scope)
        w.setNotice(
          `${nearestFsrConnections(accessEndPoint(end), loaded.context, 10).length} nearby FSR choices. ${loaded.scope}`,
        )
      }
    } catch (cause) {
      if (!controller.signal.aborted) w.setError(cause instanceof Error ? cause.message : 'Could not load nearby FSRs.')
    } finally {
      abort.current = null
      w.setBusy('')
    }
  }

  const compare = async () => {
    // While a road is being pegged the plan shows that line, but "This road" is still the saved one.
    if (!end || !mode || abort.current || w.busy || p.drawing) return
    const controller = new AbortController()
    abort.current = controller
    setRun(null)
    w.setError('')
    w.setBusy('Finding roads to start from…')
    w.setBusyCancel({ label: 'Cancel access review', title: 'Reviewing access', onCancel: () => controller.abort() })
    try {
      // Nearest starts need the FSR network loaded around the end; a picked road is already here.
      let context = project.context
      let networkScope = scope || 'The loaded project road network was searched.'
      if (mode.kind === 'nearest' && p.onLoadFsrsNear) {
        const loaded = await p.onLoadFsrsNear(accessEndPoint(end), controller.signal)
        if (controller.signal.aborted) return
        if (loaded) {
          context = loaded.context
          networkScope = loaded.scope
        }
      }
      if (mode.kind === 'mapped') {
        networkScope = 'Compared nearby roads in the project, including permit roads.'
        if (loadAroundBlock && block?.geometry.type === 'Polygon') {
          w.setBusy('Looking for mapped BC roads around the block…')
          // A block well back from the network has no road within 1 km, so look further before giving up.
          for (const km of ROAD_SEARCH_KM) {
            const bounds = existingRoadQueryBounds(block.geometry.coordinates[0] as Coordinate[], km)
            const roads = await loadBcExistingRoads(bounds, controller.signal, {
              activeOnly: true,
              ended,
            })
            if (controller.signal.aborted) return
            if (!roads.length) continue
            const held = new Set(project.context.map((f) => f.id))
            const found = parseProject({
              ...project,
              context: [...project.context, ...roads.filter((r) => !held.has(r.id))],
            }).context
            if (!accessStarts(end, found, mode).length) continue
            context = found
            w.commit({ ...project, context }, true, 'Load roads around the block')
            networkScope = `Compared ${ended ? 'active and ended' : 'active'} BC road records within the block’s ${km} km search envelope.`
            break
          }
        }
      }
      const starts = accessStarts(end, context, mode)
      if (!starts.length && mode.kind === 'mapped')
        throw Error(
          loadAroundBlock
            ? `No ${ended ? '' : 'active '}road is on record within ${ROAD_SEARCH_KM.at(-1)} km of the block. ${ended ? 'Load' : 'Include roads whose permit has ended, load'} roads in Terrain, import a road, or draw one.`
            : 'No eligible mapped road here. Load roads in Terrain, import a road, or search for nearby FSRs.',
        )

      const route = project.routeSearch ?? DEFAULT_ROUTE_OPTIONS
      // Regional terrain spans the end and every start, so routes can leave the loaded terrain.
      let terrain = source
      let terrainMetadata = project.terrain
      // Roads found further out start beyond the ground loaded round the block.
      const ground = project.terrain.kind === 'regional' ? project.terrain.bounds : undefined
      const wideGround =
        regional ||
        (!!ground &&
          starts.some(
            ({ target: { coordinate: at } }) =>
              at[0] < ground[0] || at[1] < ground[1] || at[0] > ground[2] || at[1] > ground[3],
          ))
      if (wideGround && starts.length) {
        const points = [accessEndPoint(end), ...starts.flatMap((start) => [start.target.coordinate, start.landing])]
        const margin = Math.max(1000, route.searchMarginM ?? 0, ...starts.map((s) => s.target.distanceM * 0.4))
        const dLat = margin / 111195
        const dLon = dLat / Math.cos((points[0][1] * Math.PI) / 180)
        w.setBusy('Loading regional terrain across the access…')
        const loaded = await loadRegionalTerrain(
          [
            Math.min(...points.map((q) => q[0])) - dLon,
            Math.min(...points.map((q) => q[1])) - dLat,
            Math.max(...points.map((q) => q[0])) + dLon,
            Math.max(...points.map((q) => q[1])) + dLat,
          ],
          controller.signal,
        )
        if (controller.signal.aborted) return
        terrain = loaded.source
        terrainMetadata = loaded.metadata
      }
      let orientation: JunctionOrientation | undefined
      if (orient && project.haulDestination) {
        const field = projectHaulField({ context, alignments: project.alignments }, project.haulDestination)
        if (field)
          orientation = { departureAt: (at) => departureBearingAt(field, at), rule: project.haulDestination.junction }
      }
      const input: AccessReviewInput = {
        starts,
        harvestBlock: interior && block?.geometry.type === 'Polygon' ? block.geometry : undefined,
        orientation,
        endName,
        template: w.alignment.template,
        terrain,
        resolutionM: terrainMetadata.resolutionM,
        settings: project.settings,
        context,
        routeOptions: route,
        gridAt: localMetricGrid,
        analysisOptions: {
          referenceSurfaces: w.referenceSurfaces,
          verticalReference: terrainMetadata.verticalReference,
          sharedCrossingCosts: project.sharedCrossingCosts,
          gradeStandards: project.standards,
        },
        options: {
          goals,
          corridorHalfWidthM: CORRIDOR_HALF_WIDTH_M,
          groundWindowM: resolvedGroundWindow(route, terrainMetadata.resolutionM),
          crossingCost: route.crossingCost,
          crossDrainCost,
          currency,
          drainage: project.drainage?.settings ?? DEFAULT_DRAINAGE_SETTINGS,
        },
      }
      const control: Parameters<typeof compareAccessRoutes>[1] = {
        signal: controller.signal,
        onStep: ({ message, step, total }) => {
          w.setBusy(message)
          w.setBusyProgress({ step, total })
        },
      }
      if (harvestMode && input.harvestBlock && plan && project.totalCostPlanning) {
        const harvest = await compareHarvest(
          {
            search: { ...input, harvestBlock: input.harvestBlock },
            plan,
            network: project.totalCostPlanning,
            rule: project.haulDestination?.junction ?? DEFAULT_JUNCTION_RULE,
            vehicle: active.vehicleCheck ?? DEFAULT_VEHICLE_CHECK,
            alternatives: [...(Array.isArray(middle) ? [middle] : []), ...sites.map((s) => s.coordinate)],
            signal: controller.signal,
            screen: (batches, onProgress, signal) => screenCoverLines(batches, { signal, onProgress }),
          },
          control,
        )
        controller.signal.throwIfAborted()
        setRun({
          harvest,
          review: { rows: [], attempts: [] },
          context,
          key,
          source,
          scope: networkScope,
          origin: null,
          picked: mode.kind === 'road',
          regional: wideGround ? { source: terrain, metadata: terrainMetadata } : null,
        })
        setSelected(harvest.options[0]?.id ?? null)
        w.setNotice('Review the access options and outstanding site decisions. No roads were changed.')
        return
      }
      const result = await compareAccessRoutes(input, control)
      setRun({
        review: result,
        context,
        key,
        source,
        scope: networkScope,
        origin,
        picked: mode.kind === 'road',
        regional: wideGround ? { source: terrain, metadata: terrainMetadata } : null,
      })
      const lead =
        result.rows.find((row) => row.overallBest.includes(goals[0])) ??
        result.rows.find((row) => row.overallBest.length) ??
        result.rows[0]
      setSelected(lead?.id ?? null)
      if (!result.rows.length)
        throw Error(
          result.attempts.length > 1
            ? `None of the ${result.attempts.length} ways to ${endName} fits the limits. Each one in the list says why.`
            : `No road to ${endName} fits the limits. ${result.attempts[0]?.error ?? ''}`.trim(),
        )
      w.setNotice(
        `${result.rows.length} road${result.rows.length === 1 ? '' : 's'} from ${starts.length} start${starts.length === 1 ? '' : 's'}. Click one to see it on the plan. ${networkScope}`.trim(),
      )
    } catch (cause) {
      if (controller.signal.aborted) w.setNotice('Access review cancelled. No road was changed.')
      else w.setError(cause instanceof Error ? cause.message : 'Could not review access.')
    } finally {
      abort.current = null
      w.setBusy('')
    }
  }

  const add = async (row: AccessRow, spurs: AccessRow[] = []) => {
    if (!row.alignment || !run || stale) return
    if (project.alignments.length + spurs.length - Number(firstRoad) >= MAX_ROADS) {
      w.setError(`A project holds at most ${MAX_ROADS} roads. Delete one first.`)
      return
    }
    if (project.alignments.some((road) => road.id === row.alignment!.id)) {
      p.onSelectRoad?.(row.alignment.id)
      return
    }
    try {
      // From a road's end, the road extends it: it runs from that end to the junction and keeps a
      // connection record. Otherwise it runs from the junction to the end.
      const road = run.origin
        ? accessConnector(row, run.origin, run.scope, run.picked ? 'chosen' : 'nearest')
        : row.alignment
      const next = parseProject(
        withAddedAlignments(
          {
            ...project,
            ...(run.regional
              ? {
                  name: `${project.name} · regional access`.slice(0, 200),
                  terrain: run.regional.metadata,
                  scenario: undefined,
                }
              : {}),
          },
          [road, ...spurs.map((s) => s.alignment!)],
        ),
      )
      p.onReviewRoad?.(null)
      if (run.regional) {
        // Regional terrain is a separate reconnaissance project; the original stays saved as it was.
        await w.flush()
        p.onRegionalProject?.()
        w.startProject(next, run.regional.source)
      } else w.commit(next)
      setRun(null)
      w.setStation(0)
      w.setNotice(
        `Added the road ${run.origin ? 'connecting to' : 'from'} ${row.start.target.name}.${run.regional ? ' Opened a separate regional reconnaissance project; your original terrain project remains saved.' : ''} Check its junction, profile and curves, and run the final checks before relying on it.`,
      )
    } catch (cause) {
      w.setError(cause instanceof Error ? cause.message : 'Could not add the road.')
    }
  }

  // The active road's connection record, when it was made as an FSR connector.
  const record = active.fsrConnection
  const junctionEdited =
    record &&
    (distance(active.points[0].coordinate, record.originCoordinate) > 0.1 ||
      distance(active.points.at(-1)!.coordinate, record.targetCoordinate) > 0.1)

  const rows = review?.rows ?? []
  const mostReach = rows
    .filter((row) => row.skidReach && !row.blockers.length && row.totalCost !== null)
    .sort((a, b) => b.skidReach!.coveredShare - a.skidReach!.coveredShare || a.totalCost! - b.totalCost!)[0]
  const selectedRow = rows.find((row) => row.id === selected) ?? null
  // Arrow keys move through the variants, as a list of options does.
  const step = (event: KeyboardEvent, by: number) => {
    if (!rows.length) return
    event.preventDefault()
    const index = Math.max(
      0,
      rows.findIndex((row) => row.id === selected),
    )
    const next = rows[(index + by + rows.length) % rows.length]
    setSelected(next.id)
    document.querySelector<HTMLElement>(`[data-access-row="${CSS.escape(next.id)}"]`)?.focus()
  }

  return (
    <RoadSection
      title={firstRoad ? 'Plan block access' : 'Access from FSR'}
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next && picking) {
          setPicking(null)
          onPickOnPlan?.(null)
        }
      }}
      // Always a summary, so the section stays one collapsible section before and after a run.
      summary={
        review
          ? `${rows.length} road${rows.length === 1 ? '' : 's'}`
          : end
            ? endName
            : endKind === 'block'
              ? 'Draw a block'
              : 'No end yet'
      }
      data-testid="road-access-review"
      help={
        <>
          A new road has to leave an existing one, so pick where it has to reach and compare roads back to the roads it
          could start from. Each start is compared by the route goals; ★ marks the overall leader of a goal across every
          start.
          <br />
          Loaded trucks travel back toward the junction. <em>Loaded ↑</em> is the steepest climb against a load,{' '}
          <em>Empty ↑</em> the steepest climb on the way in. Grades are sampled ground; junctions, access rights and
          road condition need review.
          <br />
          <b>Build</b> is the estimate the road opens with. <b>Drainage</b> is a planning allowance for streams and low
          points modelled from the terrain, not mapped or surveyed streams. Fewest drainage issues counts the same
          modelled ones.
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="space-y-1.5">
          <p className="text-3xs font-semibold uppercase tracking-wide text-muted-foreground">End</p>
          <SegmentedControl
            size="sm"
            label="Access end"
            value={endKind}
            onChange={(kind) => {
              setEndKind(kind)
              if (kind !== 'block' && startKind === 'mapped') setStartKind('nearest')
            }}
            options={[
              { value: 'block', label: 'Planned block' },
              { value: 'point', label: 'Point on plan' },
              ...(!firstRoad ? [{ value: 'road' as const, label: 'This road' }] : []),
            ]}
          />
          {endKind === 'road' ? (
            // Extends the active road: the new road leaves an FSR and meets this road's start or end.
            <div className="flex items-center gap-2">
              <div className="w-28 shrink-0">
                <RoadSelect
                  ariaLabel="Connect from"
                  value={roadEnd}
                  onValueChange={(value) => setRoadEnd(value as 'start' | 'end')}
                  options={[
                    { value: 'end', label: 'Road end' },
                    { value: 'start', label: 'Road start' },
                  ]}
                />
              </div>
              <span className="min-w-0 truncate text-muted-foreground" title={active.name}>
                of {active.name}
              </span>
            </div>
          ) : endKind === 'block' ? (
            <>
              <div className="flex items-center gap-1">
                {block ? (
                  <div className="min-w-0 flex-1">
                    <RoadSelect
                      ariaLabel="Harvest block"
                      className="h-7"
                      value={block?.id ?? ''}
                      onValueChange={(value) => {
                        setChosenBlock(value)
                        setSite('')
                      }}
                      options={blocks.map((candidate) => {
                        const e = candidate.harvestEvidence
                        const year = e?.endYear ?? e?.startYear ?? e?.midYear
                        return {
                          value: candidate.id,
                          label:
                            e?.status === 'proposed'
                              ? candidate.name
                              : `${candidate.name} · harvested${year === undefined ? '' : ` ${year}`}`,
                        }
                      })}
                    />
                  </div>
                ) : (
                  <span>Draw a block or import a harvest polygon.</span>
                )}
                {p.onDrawBlock && (
                  <Button
                    size="xs"
                    variant="outline"
                    className="shrink-0"
                    disabled={full}
                    onClick={() => {
                      drawingAfter.current = new Set(blocks.map((item) => item.id))
                      p.onDrawBlock?.()
                    }}
                  >
                    Draw block
                  </Button>
                )}
              </div>
              {block && (
                <SegmentedControl
                  size="sm"
                  label="Road end in block"
                  value={reach}
                  onChange={setReach}
                  options={[
                    { value: 'inside', label: 'Inside block' },
                    { value: 'edge', label: 'Nearest edge' },
                  ]}
                />
              )}
              {typeof interior === 'string' ? (
                <InlineAlert tone="warning">{interior}</InlineAlert>
              ) : (
                interior && (
                  <>
                    {sites.length > 0 && (
                      <RoadSelect
                        ariaLabel="Interior destination"
                        className="h-7"
                        value={alternate ? site : 'middle'}
                        onValueChange={setSite}
                        options={[
                          { value: 'middle', label: 'Mid-block point' },
                          ...sites.map((s, i) => ({
                            value: s.coordinate.join(','),
                            label: `Site ${i + 1} · ${s.slopePercent.toFixed(1)}% ground slope`,
                          })),
                        ]}
                      />
                    )}
                    <p className="text-2xs text-muted-foreground">
                      All starts share one end. {sites.length > 0 ? 'Try another site if the route fails. ' : ''}Check
                      landing space and extraction reach.
                      {sites.length > 0 && (
                        <InfoTip label="About interior sites">
                          These are the lowest ground slopes sampled inside this block on the current terrain. The slope
                          at a point cannot establish landing suitability or the road grade. Moving the end changes
                          which roads are closest.
                        </InfoTip>
                      )}
                    </p>
                  </>
                )
              )}
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                size="xs"
                variant={picking === 'end' ? 'default' : 'outline'}
                className="gap-1"
                disabled={full || !onPickOnPlan}
                aria-pressed={picking === 'end'}
                onClick={() => pick('end')}
              >
                <MapPin className="size-3.5" />
                {picking === 'end' ? 'Click the plan…' : endPoint ? 'Move end' : 'Pick end on plan'}
              </Button>
              <span className="min-w-0 truncate text-muted-foreground">
                {endPoint ? `${endPoint[1].toFixed(5)}, ${endPoint[0].toFixed(5)}` : 'No end yet'}
              </span>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <p className="text-3xs font-semibold uppercase tracking-wide text-muted-foreground">Start from</p>
          <SegmentedControl
            size="sm"
            label="Access start"
            value={startKind}
            onChange={setStartKind}
            options={[
              ...(endKind === 'block' ? [{ value: 'mapped' as const, label: 'Mapped roads' }] : []),
              { value: 'nearest', label: 'Nearest FSRs' },
              { value: 'road', label: 'A road I pick' },
            ]}
          />
          {startKind !== 'road' ? (
            <>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Try the</span>
                <div className="w-16">
                  <RoadSelect
                    ariaLabel={startKind === 'mapped' ? 'Mapped roads to try' : 'FSRs to try'}
                    value={String(count)}
                    onValueChange={(value) => setCount(Number(value))}
                    options={Array.from({ length: MAX_ACCESS_STARTS }, (_, i) => ({
                      value: String(i + 1),
                      label: String(i + 1),
                    }))}
                  />
                </div>
                <span className="text-muted-foreground">
                  {startKind === 'mapped' ? 'nearest mapped roads' : 'nearest active FSRs'}
                </span>
              </div>
              {startKind === 'mapped' && endKind === 'block' && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={ended} onChange={(event) => setEnded(event.target.checked)} />
                  Include roads whose permit has ended
                  <InfoTip label="About roads whose permit has ended">
                    An old road may still be there, or be grown over, blocked or pulled out. Check it on the ground, and
                    who may use it, before planning on it.
                  </InfoTip>
                </label>
              )}
              {startKind === 'mapped' && (
                <p className="text-2xs text-muted-foreground">
                  {loadAroundBlock
                    ? 'Compare will load BC roads within 1 km of the block, and further out when there are none.'
                    : 'Uses roads in this project, including permit roads.'}{' '}
                  Verify condition and access rights.
                  {p.onShowExistingRoads && (
                    <Button size="xs" variant="link" onClick={p.onShowExistingRoads}>
                      Review existing roads
                    </Button>
                  )}
                </p>
              )}
            </>
          ) : (
            // Choose from the nearby FSRs, or click any active road on the plan.
            <div className="space-y-1.5">
              <div className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <RoadSelect
                    ariaLabel="FSR to connect to"
                    value={roadId ?? ''}
                    placeholder={nearby.length ? 'Choose a nearby FSR' : 'No FSR loaded nearby'}
                    onValueChange={choose}
                    options={[
                      ...nearby.map((target, i) => ({
                        value: target.featureId,
                        label: `${i + 1}. ${target.name} · ${length(target.distanceM)} away`,
                      })),
                      // A road picked on the plan need not be one of the nearest FSRs.
                      ...(pickedRoad && !nearby.some((target) => target.featureId === pickedRoad.id)
                        ? [{ value: pickedRoad.id, label: pickedRoad.name }]
                        : []),
                    ]}
                  />
                </div>
                <Button
                  size="icon-field"
                  variant={picking === 'road' ? 'default' : 'outline'}
                  disabled={full || !onPickOnPlan}
                  aria-pressed={picking === 'road'}
                  aria-label="Pick road on plan"
                  title={picking === 'road' ? 'Click a road on the plan…' : 'Pick the road on the plan'}
                  onClick={() => pick('road')}
                >
                  <Crosshair className="size-4" />
                </Button>
              </div>
              {pickedUnavailable && (
                <InlineAlert tone="warning">
                  The selected FSR is unavailable. Refresh the choices or choose another section.
                </InlineAlert>
              )}
              {p.onLoadFsrsNear && (
                <div className="flex items-center gap-2">
                  <Button size="xs" variant="ghost" disabled={!end || full} onClick={() => void findNearby()}>
                    Find nearby FSRs
                  </Button>
                  {scope && <span className="min-w-0 flex-1 text-2xs text-muted-foreground">{scope}</span>}
                </div>
              )}
            </div>
          )}
          {previewStarts.some((s) => s.target.distanceM < 2) && (
            <InlineAlert tone="warning">
              A mapped road already meets this end. Inspect it before adding new access.
            </InlineAlert>
          )}
          {previewStarts.length > 0 && !review && (
            <p className="text-2xs text-muted-foreground">
              Joins {previewStarts.map((s) => `${s.target.name} (${length(s.target.distanceM)})`).join(', ')}
            </p>
          )}
        </div>

        {endKind === 'block' && reach === 'inside' && block && (
          <>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={harvestMode}
                onChange={(e) => {
                  setServiceMode(e.target.checked)
                  setEditing(false)
                }}
              />
              Check harvest access
            </label>
            {harvestMode ? (
              <HarvestFields
                key={JSON.stringify([block.id, plan, project.totalCostPlanning])}
                p={p}
                blockId={block.id}
                dirty={dirty}
                onDirty={setEditing}
              />
            ) : (
              <p className="text-2xs text-muted-foreground">
                Route goals compare individual lines. Check harvest access to test an existing road, trace a haul exit
                and rank plans by service and cost.
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap gap-1" role="group" aria-label="Access goals">
          {ROUTE_GOALS.map((goal) => (
            <Button
              key={goal.id}
              size="xs"
              variant={goals.includes(goal.id) ? 'default' : 'outline'}
              aria-pressed={goals.includes(goal.id)}
              title={goal.help}
              onClick={() =>
                setGoals((now) => (now.includes(goal.id) ? now.filter((g) => g !== goal.id) : [...now, goal.id]))
              }
            >
              {goal.label}
            </Button>
          ))}
        </div>
        {!harvestMode && (
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={orient}
              disabled={!destination}
              onChange={(event) => setOrient(event.target.checked)}
              data-testid="road-access-orient"
            />
            {destination
              ? `Orient junctions toward ${destination.name}`
              : 'Orient junctions (choose a haul destination)'}
            <InfoTip label="About orienting junctions">
              Moves each junction along its road, within the window set under Review → Haul, and holds the new
              road&apos;s arrival so a loaded truck turns out toward the destination through at most the project&apos;s
              largest turn. Where no such junction can be reached, the nearest point is used and its turn is shown. The
              route goals after the first search keep the junction but not its heading.
            </InfoTip>
          </label>
        )}
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={regional} onChange={(event) => setRegional(event.target.checked)} />
          Search on regional terrain (screening)
          <InfoTip label="About regional terrain">
            Loads the regional DEM across the end and every start, so a route can leave the loaded terrain. It is
            coarse: adding a road from this run opens a separate reconnaissance project and leaves this one as it was.
          </InfoTip>
        </label>
        {project.standards?.loadedDirection === 'start-to-end' && project.standards.adverseGradePercent !== null && (
          <InlineAlert tone="warning">
            Loaded trucks return to the junction here. The job’s adverse limit is set in the opposite direction and will
            not constrain this terrain search. Check Design standards before comparing.
          </InlineAlert>
        )}
        {currency !== 'CAD' ? (
          <InlineAlert tone="warning">
            Cross-drains are unpriced in {currency}; access totals exclude them. Use Find the best route to compare a
            road with an entered cross-drain allowance. The CAD source is not converted.
          </InlineAlert>
        ) : (
          <p className="text-2xs text-muted-foreground">
            Cross-drains use a provisional CAD allowance.
            <InfoTip label="Cross-drain planning allowance">
              {crossDrainAllowanceNote(crossDrainCost, currency)}
            </InfoTip>
          </p>
        )}
        <Button
          size="xs"
          className="w-full"
          disabled={
            !end ||
            !mode ||
            !goals.length ||
            (harvestMode && dirty) ||
            full ||
            pickedUnavailable ||
            !!p.drawing ||
            !!w.busy
          }
          title={p.drawing ? 'Finish the road being drawn on the plan first' : undefined}
          onClick={() => void compare()}
          data-testid="road-access-compare"
        >
          {harvestMode ? 'Compare harvest plans' : 'Compare access routes'}
        </Button>
        {harvest && (
          <HarvestResults
            review={harvest}
            project={project}
            currency={currency}
            selected={current}
            choose={setSelected}
            onDraft={(o) => void add(o.roads[0], o.roads.slice(1))}
          />
        )}
        {stale && (
          <InlineAlert tone="warning">
            The roads, terrain or comparison inputs changed.{' '}
            <button className="underline" onClick={() => void compare()}>
              Compare again
            </button>
          </InlineAlert>
        )}

        {review && (
          <div className="space-y-2" data-testid="road-access-results">
            {review.reachError && <InlineAlert tone="warning">Skid reach unavailable. {review.reachError}</InlineAlert>}
            {rows.length > 0 && !rows.some((row) => row.overallBest.length) && (
              <InlineAlert tone="warning">
                No ranked route. Inspect the flags before using a line as a draft.
              </InlineAlert>
            )}
            {rows[0]?.skidReach && (
              <div className="text-2xs text-muted-foreground">
                Skid reach shows the share of the block served by each line alone.
                <InfoTip label="About skid reach">
                  Share of the block within ground-skidding reach. The screen uses {DEFAULT_SKID_RULE.flatReachM} m on
                  level ground, falling to {DEFAULT_SKID_RULE.adverseReachM} m at{' '}
                  {DEFAULT_SKID_RULE.adverseSlopePercent}% uphill. Ground over {DEFAULT_SKID_RULE.maxGroundSlopePercent}
                  % needs another system. Skids stay inside the block and stop at mapped streams. Assign area
                  restrictions and check landings separately in Extraction reach. Reach does not change the starred
                  goals.
                </InfoTip>
              </div>
            )}
            {selectedRow?.skidReach && selectedRow.skidReach.coveredShare === 0 && (
              <InlineAlert tone="warning">
                No block cells are in skid reach of this line. Check terrain detail and try another end.
              </InlineAlert>
            )}
            {mostReach?.skidReach &&
              selectedRow?.skidReach &&
              mostReach.skidReach.coveredShare > selectedRow.skidReach.coveredShare && (
                <Button size="xs" variant="outline" onClick={() => setSelected(mostReach.id)}>
                  Show most skid reach · {Math.round(mostReach.skidReach.coveredShare * 100)}% ·{' '}
                  {money(mostReach.totalCost!)}
                </Button>
              )}
            <div role="radiogroup" aria-label="Access routes" className="space-y-2">
              {review.attempts.map((attempt, startIndex) => {
                const color = ACCESS_START_COLORS[startIndex % ACCESS_START_COLORS.length]
                const startRows = rows.filter((row) => row.startIndex === startIndex)
                return (
                  <div
                    key={startIndex}
                    className={cn(insetBox({ padding: 'none' }), 'overflow-hidden')}
                    data-access-start={startIndex}
                  >
                    <div className="flex items-center gap-1.5 bg-muted/40 px-2 py-1.5">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
                      <span className="min-w-0 flex-1 truncate font-medium" title={attempt.start.target.name}>
                        {startIndex + 1}. {attempt.start.target.name}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {length(attempt.start.target.distanceM)} away
                      </span>
                    </div>
                    {attempt.error && <p className="px-2 py-1.5 text-muted-foreground">{attempt.error}</p>}
                    {startRows.map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        role="radio"
                        aria-checked={row.id === selected}
                        tabIndex={row.id === selected || (!selected && row === rows[0]) ? 0 : -1}
                        data-access-row={row.id}
                        className={cn(
                          'block w-full border-t px-2 py-1.5 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                          row.id === selected && 'bg-accent shadow-[inset_3px_0_0_var(--access-color)]',
                        )}
                        style={{ '--access-color': color } as React.CSSProperties}
                        onClick={() => setSelected(row.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'ArrowDown' || event.key === 'ArrowRight') step(event, 1)
                          else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') step(event, -1)
                        }}
                      >
                        <span className="flex flex-wrap items-center gap-1 font-medium">
                          <span className="min-w-0 flex-1 truncate">{row.label}</span>
                          {row.overallBest.map((goal) => (
                            <span
                              key={goal}
                              className="shrink-0 rounded-sm bg-warning/15 px-1 text-3xs font-semibold text-warning-foreground"
                              title={`Leads ${GOAL_LABEL[goal].toLowerCase()} across every start`}
                            >
                              ★ {GOAL_LABEL[goal]}
                            </span>
                          ))}
                        </span>
                        <span className="mt-0.5 block tabular-nums text-muted-foreground">
                          {row.lengthM === null ? '—' : length(row.lengthM)} · max {grade(row.maxGradePercent)} · ground
                          ↑ {grade(row.loadedUphillPercent)} loaded, {grade(row.emptyUphillPercent)} empty
                        </span>
                        {row.totalCost !== null && (
                          <span className="mt-0.5 block tabular-nums">
                            <span className="font-medium">{money(row.totalCost)}</span>
                            <span className="text-muted-foreground"> · {costParts(row, money)}</span>
                          </span>
                        )}
                        {row.skidReach && (
                          <span className="mt-0.5 block tabular-nums">
                            Skid reach {Math.round(row.skidReach.coveredShare * 100)}% · steep{' '}
                            {Math.round(row.skidReach.steepShare * 100)}% · unknown{' '}
                            {Math.round(row.skidReach.unknownShare * 100)}%
                          </span>
                        )}
                        {row.junction && (
                          <span
                            className={cn(
                              'mt-0.5 block tabular-nums',
                              row.junction.turnDeg !== null &&
                                row.junction.turnDeg > (project.haulDestination?.junction.maxTurnDeg ?? 90)
                                ? 'text-warning'
                                : 'text-muted-foreground',
                            )}
                          >
                            Loaded turn{' '}
                            {row.junction.turnDeg === null ? 'unknown' : `${Math.round(row.junction.turnDeg)}°`}
                            {row.junction.oriented
                              ? row.junction.movedM > 0
                                ? ` · junction moved ${length(row.junction.movedM)}`
                                : ''
                              : ' · nearest point'}
                          </span>
                        )}
                        {row.blockers[0] && <span className="mt-0.5 block text-warning">{row.blockers[0]}</span>}
                      </button>
                    ))}
                  </div>
                )
              })}
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="xs"
                className="flex-1 gap-1"
                disabled={!selectedRow || full}
                onClick={() => selectedRow && void add(selectedRow)}
              >
                <Plus className="size-3.5" />
                Add as road
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setRun(null)}>
                Clear
              </Button>
              <InfoTip label="About adding an access road">
                The road starts at the junction on the existing road (chainage 0) and ends at the picked end. Its
                curves, profile and costs are designed like any other road; the junction and access rights still need
                review.
              </InfoTip>
            </div>
          </div>
        )}
        {record && (
          <div className={cn(insetBox(), 'space-y-1.5 text-2xs')} data-testid="road-fsr-connection-record">
            <p className="font-medium">Recorded FSR connection: {record.targetName}</p>
            <p className="text-muted-foreground">
              {length(record.straightLineDistanceM)} straight-line · {length(record.routeLengthM)} road at creation.{' '}
              {record.networkScope}
            </p>
            {junctionEdited && (
              <InlineAlert tone="warning">
                The road endpoints have changed since this connection was made. Verify the junction again.
              </InlineAlert>
            )}
            {p.onCompareCompleteCosts && (
              <Button size="xs" variant="outline" className="w-full" onClick={p.onCompareCompleteCosts}>
                Review final checks & complete costs
              </Button>
            )}
          </div>
        )}
      </div>
    </RoadSection>
  )
}
