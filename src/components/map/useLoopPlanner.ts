import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { MiniAppManifest } from '@/lib/mapApps/miniApp'
import { isLoopLayer, loopMetres } from '@/lib/mapApps/trailLoop'
import type { LoopSearch, LoopSection, Point, TrailLoop } from '@/lib/mapApps/trailLoopGraph'
import {
  loopLimits,
  noConnectedLoop,
  noMatchingLoop,
  noTrailHere,
  pickLoopSection,
  type LoopRequest,
  type LoopStart,
  type LoopTarget,
  type Suggestions,
} from '@/lib/mapApps/loopSuggestion'

export type LoopPlanner = ReturnType<typeof useLoopPlanner>
type Edit = { included: LoopSection[]; excluded: LoopSection[]; previousIndex?: number }
type Plan = Suggestions & { metres?: number }
const empty: Edit = { included: [], excluded: [] }
const settleMs = 220

export function useLoopPlanner(
  manifest: MiniAppManifest,
  hidden: string[],
  tiles: LoopRequest['tiles'],
  locate: (start: LoopStart) => Promise<Point>,
  show: (loop: TrailLoop) => void | 'close',
) {
  const [open, setOpen] = useState(false)
  const [start, chooseStart] = useState<LoopStart>('here')
  const [target, chooseTarget] = useState<LoopTarget>('distance')
  const [values, setValues] = useState({ distance: 3, time: 45 })
  const [plan, setPlan] = useState<Plan>()
  const [selection, select] = useState<{ section: LoopSection; search: LoopSearch }>()
  const [history, setHistory] = useState<Edit[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  const [request, setRequest] = useState<LoopRequest>()
  const eligible = useMemo(() => manifest.layers.filter(isLoopLayer).map((layer) => layer.id), [manifest])
  const layers = eligible.filter((id) => !hidden.includes(id))
  const scope = JSON.stringify(layers)
  const value = values[target]
  const goal = target === 'time' ? { minutes: value } : { metres: value * 1000 }
  const metres = loopMetres(goal)
  const loop = plan?.options[index]
  // A map picker has a fixed start and graph but hasn't run a search yet.
  const picking = !!plan && plan.metres == null
  const updating = plan?.metres != null && plan.metres !== metres
  const selected = selection?.section
  const { included, excluded } = history.at(-1) ?? empty
  const marked = selected && (included.includes(selected) || excluded.includes(selected))
  const canExclude =
    !!selected && !marked && !!loop?.sections.some((s) => s.edges.some((id) => selected.edges.includes(id)))
  const choices = useMemo(
    () => plan?.options.map((_, i) => ({ value: String(i), label: 'Loop ' + (i + 1) })) ?? [],
    [plan],
  )
  function clear() {
    setRequest(undefined)
    setPlan(undefined)
    select(undefined)
    setHistory([])
    setIndex(0)
    setError('')
  }
  // The viewer is keyed by archive. Clear a suggestion as soon as the set
  // of walkable layers changes, but keep it when toggling parking or labels.
  const [previousScope, rememberScope] = useState(scope)
  if (previousScope !== scope) {
    rememberScope(scope)
    clear()
  }
  function reveal(next: Suggestions, i: number, automatic = false) {
    setError('')
    select(undefined)
    setPlan({ ...next, metres })
    setIndex(i)
    if (!next.options[i] || (automatic && !open)) return
    const display = show(next.options[i])
    if (!automatic && display === 'close') setOpen(false)
  }
  function reroute(search: LoopSearch, edits: Edit[], restoreIndex: number) {
    const next = edits.at(-1) ?? empty
    const options = search(next.excluded, next.included, metres)
    setHistory(edits)
    reveal({ search, options }, options[restoreIndex] ? restoreIndex : 0)
  }
  // A target change is not an edit to the trail list. Keep the previous
  // preview mounted while the thumb moves and only fit the settled route.
  const recalculate = useEffectEvent(() => {
    if (!plan || !updating) return
    const options = plan.search(excluded, included, metres)
    reveal({ search: plan.search, options }, 0, true)
  })
  useEffect(() => {
    if (!updating) return
    const timer = setTimeout(() => recalculate(), settleMs)
    return () => clearTimeout(timer)
  }, [updating, metres])
  function edit(action: 'include' | 'exclude' | 'remove') {
    if (!selection || !selected || (action === 'exclude' && !canExclude)) return
    const next: Edit = {
      previousIndex: plan && !picking ? index : undefined,
      included: action === 'include' ? [...included, selected] : included.filter((part) => part !== selected),
      excluded: action === 'exclude' ? [...excluded, selected] : excluded.filter((part) => part !== selected),
    }
    reroute(selection.search, [...history, next], 0)
  }
  function pick(search: LoopSearch, point: Point, zoom: number) {
    const section = pickLoopSection({ sections: search.sections() }, point, zoom)
    select(section ? { section, search } : undefined)
    setError(section || (!open && !picking) ? '' : noTrailHere)
    return !!section
  }
  function find(tap?: 'map' | { point: Point; zoom: number }) {
    if (request) return
    setError('')
    select(undefined)
    setRequest({
      manifest,
      layers,
      tiles,
      locate: () => locate(start),
      goal,
      pickOnly: !!tap,
      finish(next) {
        setRequest(undefined)
        if ('error' in next) return setError(next.error)
        if (tap === 'map') {
          setPlan(next)
          setOpen(false)
        } else if (tap) pick(next.search, tap.point, tap.zoom)
        else reveal(next, 0)
      },
    })
  }
  return {
    available: !!eligible.length,
    open,
    request,
    updating,
    error,
    loop,
    choices,
    selected,
    canExclude,
    marked,
    included,
    excluded,
    canUndo: !!history.length,
    editSummary: [included.length && included.length + ' included', excluded.length && excluded.length + ' excluded']
      .filter(Boolean)
      .join(' · '),
    picking,
    pickOnMap: () => find('map'),
    noMatch: !!plan && !loop && !picking,
    noMatchMessage: included.length || excluded.length ? noMatchingLoop : noConnectedLoop,
    choose(value: string) {
      const i = Number(value)
      if (!updating && plan?.options[i] && i !== index) reveal(plan, i)
    },
    cancelSelection: () => select(undefined),
    tap(point: Point, zoom: number) {
      if (updating) return true
      if (plan) return pick(plan.search, point, zoom)
      if (!open) return false
      find({ point, zoom })
      return true
    },
    include: () => edit('include'),
    exclude: () => edit('exclude'),
    remove: () => edit('remove'),
    undo() {
      const last = history.at(-1)
      if (!last || !plan) return
      if (last.previousIndex == null) clear()
      else reroute(plan.search, history.slice(0, -1), last.previousIndex)
    },
    index,
    start,
    target,
    value,
    valueLabel: value.toFixed(target === 'distance' ? 1 : 0) + ' ' + loopLimits[target].unit,
    limits: loopLimits[target],
    setOpen(next: boolean) {
      if (next && picking) clear()
      if (!next) {
        setRequest(undefined)
        select(undefined)
        setError('')
        if (picking) clear()
      }
      setOpen(next)
    },
    chooseStart(next: LoopStart) {
      if (next !== start) {
        clear()
        chooseStart(next)
      }
    },
    chooseTarget(next: LoopTarget) {
      if (next !== target) {
        setError('')
        chooseTarget(next)
      }
    },
    change(next: number) {
      setError('')
      setValues((current) => (next === current[target] ? current : { ...current, [target]: next }))
    },
    clear,
    plan: () => find(),
  }
}
