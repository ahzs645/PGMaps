import { useEffect, useMemo, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { Atom, AsyncResult } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { baselineFootprintId } from '../plan'
import { scheduleProject } from '../planAnalysis'
import { calculationInputAtom } from '../state/analysis'
import { methodRunAtom } from '../state/patchMethods'
import { bandsFor, presets, readPresets, problem, type Rules, type Preset } from './methods'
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

/** One calculation and selection shared by Compare, the map and the results pane.
 * Leave the draft in the workspace when editing a block. Stop the comparison worker
 * outside Compare and never let an old result describe a new schedule or new rules. */
export function usePatchMethods(active: boolean) {
  const {
    input: { plan, shown },
  } = useAtomValue(calculationInputAtom)
  const [saved, setSaved] = useState(load)
  const [base, setBase] = useState(0)
  const [choice, setChoice] = useState(2)
  const [draft, setDraft] = useState<Rules | null>(null)
  const [through, setThrough] = useState<number | null>(null)
  const [view, setView] = useState<View>('trial')
  const [picked, pick] = useState<MethodFeature>()
  const options = [...presets, ...saved]
  const reference = options[base].rules
  const trial = draft ?? options[choice].rules
  const stage = trial.method === 'staged' && through !== null && through < trial.stages.length ? through : null
  const preview = useMemo(
    () => (stage === null ? trial : { ...trial, stages: trial.stages.slice(0, stage) }),
    [trial, stage],
  )
  const error = problem(trial)
  const [run, calculate] = useOwnedRun(methodRunAtom)
  const input = useMemo(
    () =>
      active && !error
        ? {
            project: scheduleProject(plan, shown.schedule),
            kinds: Object.fromEntries(plan.baseline.map((d) => [baselineFootprintId(d.id), d.kind])),
            year: shown.year,
            reference,
            trial: preview,
          }
        : null,
    [active, error, plan, shown, reference, preview],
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
    setBase(base === choice ? 0 : base > choice ? base - 1 : base)
    choose(2)
  }

  const canShowChanges = answer?.changed != null
  const side = view === 'changes' && !canShowChanges ? 'trial' : view
  const features =
    side === 'changes' ? answer?.changes : side === 'reference' ? answer?.before.features : answer?.after.features
  const labels = bandsFor(side === 'reference' ? reference : trial)
  const selected = picked && features?.includes(picked) ? picked : undefined
  const title =
    side === 'reference'
      ? 'Reference'
      : side === 'changes'
        ? 'Changed class'
        : stage
          ? `Trial · stage ${stage}`
          : 'Trial'
  const map = {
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
