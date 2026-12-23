import { useEffect, useMemo, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { Atom, AsyncResult } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { studyWindow } from './window'
import { baselineFootprintId, blockFootprintId, entryOf, shapeOf } from '../plan'
import { scheduleProject } from '../planAnalysis'
import { calculationInputAtom } from '../state/analysis'
import { evolutionRunAtom, evolutionSourceAtom, methodRunAtom } from '../state/patchMethods'
import { planAtom } from '../state/plan'
import type { Habitat } from './habitat'
import { bandsFor, presets, readPresets, TEST_PRESET, problem, type Rules, type Preset } from './methods'
import type { CanopyResult } from './canopy'
import type { MethodFeature } from './compare'

const storage = 'pgmaps-block-planning-patch-methods-v1'
function load() {
  try {
    return readPresets(JSON.parse(localStorage.getItem(storage) ?? '[]'))
  } catch {
    return []
  }
}

type View = 'reference' | 'trial' | 'changes'
export type CompareMode = 'schedules' | 'methods' | 'impact'
export type Illustration = 'final' | 'buffers' | 'ground' | 'openings'

/** One calculation and selection shared by Compare, the map and the results pane.
 * Leave the draft in the workspace when editing a block. Stop the comparison worker
 * outside Compare and never let an old result describe a new schedule or new rules. */
export function usePatchMethods(mode: CompareMode, selectedBlock: string | null) {
  const {
    input: { plan, shown },
  } = useAtomValue(calculationInputAtom)
  const active = mode !== 'schedules'
  const impact = mode === 'impact'
  const block = impact ? (plan.blocks.find((b) => b.id === selectedBlock) ?? plan.blocks[0]) : undefined
  const entry = block ? entryOf(plan, shown.schedule, block.id) : undefined
  const shape = block && entry ? shapeOf(block, entry) : undefined
  const [impactBase, setImpactBase] = useState(0)
  const [impactView, setImpactView] = useState<View>('trial')
  const [swipe, setSwipe] = useState(false)
  const [illustration, setIllustration] = useState<Illustration>('final')
  const [join, setJoin] = useState(0)
  const [edge, setEdge] = useState(60)
  const [canopy, setCanopy] = useState<CanopyResult>()
  const [focus, setFocus] = useState(0)
  const [saved, setSaved] = useState(load)
  const [methodBase, setMethodBase] = useState(0)
  const [choice, setChoice] = useState(TEST_PRESET)
  const [draft, setDraft] = useState<Rules | null>(null)
  const [through, setThrough] = useState<number | null>(null)
  const [methodView, setMethodView] = useState<View>('trial')
  const [picked, pick] = useState<MethodFeature>()
  const options = [...presets, ...saved]
  const base = impact ? impactBase : methodBase
  const setBase = impact ? setImpactBase : setMethodBase
  const view = impact ? impactView : methodView
  const setView = impact ? setImpactView : setMethodView
  const reference = options[base].rules
  const trial = impact ? reference : (draft ?? options[choice].rules)
  const stage =
    !impact && trial.method === 'staged' && through !== null && through < trial.stages.length ? through : null
  const preview = useMemo(
    () => (stage === null ? trial : { ...trial, stages: trial.stages.slice(0, stage) }),
    [trial, stage],
  )
  const error = impact && !block ? 'Add a block in step 2 to measure its impact.' : problem(trial)
  const groundEdge = impact && illustration === 'ground' ? edge : null
  const retention = useAtomValue(planAtom).oldForest?.retentionAreas
  const [source, setSource] = useState<{ owner: typeof plan.area; habitat: Habitat | 'plan'; protect: boolean }>()
  const habitat = useMemo<Habitat | undefined>(() => {
    if (!source || source.owner !== plan.area) return
    const { habitat, protect } = source
    if (habitat === 'plan')
      return retention?.length
        ? { name: 'Plan retention and recruitment areas', areas: retention.map((r) => r.geometry), protect }
        : undefined
    return { ...habitat, protect }
  }, [plan.area, source, retention])
  const mask = groundEdge === null ? undefined : habitat
  const timeline = useAtomValue(evolutionSourceAtom)
  const annualInput = useMemo(
    () =>
      block
        ? {
            id: blockFootprintId(block.id),
            reference,
            project: scheduleProject(timeline.plan, timeline.shown.schedule),
            kinds: Object.fromEntries(timeline.plan.baseline.map((d) => [baselineFootprintId(d.id), d.kind])),
          }
        : null,
    [block, timeline, reference],
  )
  const [annualRun, calculateAnnual] = useOwnedRun(evolutionRunAtom)
  useEffect(() => {
    calculateAnnual(Atom.Reset)
  }, [annualInput, calculateAnnual])
  const completed = settledSuccess(annualRun)
  const annual = completed?.input === annualInput ? completed?.result : undefined
  const annualRunning = !!annualInput && AsyncResult.isWaiting(annualRun)
  const [run, calculate] = useOwnedRun(methodRunAtom)
  const input = useMemo(
    () =>
      active && !error
        ? {
            project: annualInput?.project ?? scheduleProject(plan, shown.schedule),
            kinds:
              annualInput?.kinds ?? Object.fromEntries(plan.baseline.map((d) => [baselineFootprintId(d.id), d.kind])),
            year: shown.year,
            reference,
            trial: preview,
            impact: block
              ? {
                  id: blockFootprintId(block.id),
                  edge: groundEdge ?? 0,
                  habitat: mask,
                  window: groundEdge !== null ? studyWindow(block.shapes, 500) : undefined,
                }
              : undefined,
          }
        : null,
    [active, error, plan, shown, reference, preview, block, groundEdge, annualInput, mask],
  )
  const finished = settledSuccess(run)
  const running = !!input && AsyncResult.isWaiting(run)
  // The atom may still hold the previous answer on the render before the effect starts.
  const answer = finished?.trial === input ? finished.result : undefined
  const failed = input ? failureText(run, 'The trial failed.') : null

  useEffect(() => {
    const auto = input && input.project.features.length <= 50 && JSON.stringify(input.project).length <= 150000
    calculate(auto ? input : Atom.Reset)
  }, [calculate, input])

  function runNow() {
    if (running) calculate(Atom.Reset)
    else if (input) calculate(input)
  }
  function choose(i: number, rules: Rules | null = null) {
    setChoice(i)
    setThrough(null)
    setDraft(rules)
    setView('trial')
  }
  function change(part: Partial<Rules>) {
    if (part.method || (part.stages && part.stages.length !== trial.stages.length)) setThrough(null)
    setDraft({ ...trial, ...part })
    setView('trial')
  }
  function store(next: Preset[]) {
    localStorage.setItem(storage, JSON.stringify(next))
    setSaved(next)
  }
  function save(p: Preset) {
    store([...saved, p])
    choose(options.length)
  }
  function remove() {
    if (choice < presets.length) return
    store(saved.filter((_, i) => i + presets.length !== choice))
    const shift = (i: number) => (i === choice ? 0 : i > choice ? i - 1 : i)
    setMethodBase(shift)
    setImpactBase(shift)
    choose(TEST_PRESET)
  }

  const canShowChanges = answer?.changed != null
  const split = impact && swipe
  const side = split ? 'trial' : view === 'changes' && !canShowChanges ? 'trial' : view
  const features =
    side === 'changes' ? answer?.changes : side === 'reference' ? answer?.before.features : answer?.after.features
  const labels = bandsFor(side === 'reference' ? reference : trial)
  const selected = picked && features?.includes(picked) ? picked : undefined
  const title = impact
    ? split
      ? 'Block impact'
      : side === 'reference'
        ? 'Without block'
        : side === 'changes'
          ? 'Changed class'
          : 'With block'
    : side === 'reference'
      ? 'Reference'
      : side === 'changes'
        ? 'Changed class'
        : stage
          ? `Test · stage ${stage}`
          : 'Test'
  const detail = answer?.detail
  const link = detail?.links[join] ?? detail?.links[0]
  const graphic = impact
    ? {
        canopy,
        illustration,
        link,
        detail,
        ground: answer?.ground,
        blockId: block?.id,
        shape,
        focus,
        side,
        split,
        before: answer?.before.features,
      }
    : undefined
  const map = {
    graphic,
    changedOnly: side === 'changes',
    features,
    labels,
    title,
    selected,
    select(id: number) {
      pick(features?.find((f) => f.properties.id === id))
    },
  }
  return {
    plan,
    canopy,
    setCanopy,
    impact,
    block,
    entry,
    shape,
    split,
    setSwipe,
    illustration,
    setIllustration,
    link,
    join,
    setJoin,
    edge,
    setEdge,
    retention,
    habitat,
    usePlanHabitat: !!habitat && source?.habitat === 'plan',
    setHabitat: (value: Habitat | 'plan' | undefined) =>
      setSource(value ? { owner: plan.area, habitat: value, protect: false } : undefined),
    setProtect: (protect: boolean) => setSource((prev) => (prev ? { ...prev, protect } : undefined)),
    annual,
    annualRunning,
    annualError: failureText(annualRun, 'The annual calculation failed.'),
    runAnnual: () => calculateAnnual(annualRunning || !annualInput ? Atom.Reset : annualInput),
    focusBlock: () => setFocus((n) => n + 1),
    shown,
    options,
    base,
    setBase,
    choice,
    choose,
    draft,
    change,
    save,
    remove,
    trial,
    reference,
    stage,
    setThrough,
    error,
    failed,
    running,
    runNow,
    answer,
    side,
    canShowChanges,
    setView,
    map,
  }
}

export type PatchMethods = ReturnType<typeof usePatchMethods>
export type MethodMap = PatchMethods['map']
