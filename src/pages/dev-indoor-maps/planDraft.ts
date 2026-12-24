/**
 * Changes to campus-plan.json before they are saved: the steps for Undo, what differs from the file, and what looks
 * wrong. No DOM.
 */
import {
  planKinds,
  type BuildingBook,
  type BuildingFacts,
  type CampusPlan,
  type PlanFeature,
  type PlanKind,
  type PlanShape,
  type PlanStatus,
} from './planLayers'
import { planMaps, type PlanMap } from './planMaps'
import { featuresOn } from './planPage'
import { roundShape, shapeProblem, type Shape } from './planOutline'

const fieldNames = {
  kind: 'kind',
  status: 'status',
  maps: 'maps',
  name: 'name',
  ref: 'number',
  sort: 'sort',
  text: 'text',
  radius: 'size',
  bearing: 'direction',
  arrows: 'arrows',
  shape: 'position',
} as const
type Field = keyof typeof fieldNames
const fields = Object.keys(fieldNames) as Field[]

/** As the file has it: its fields in order, its points rounded, and nothing that is empty. */
export function tidyFeature(feature: PlanFeature): PlanFeature {
  const { id, kind, status, maps, name, ref, sort, text, radius, bearing, arrows, shape } = feature
  const said = (value?: string) => (value?.trim() ? value : undefined)
  const all = {
    id,
    kind,
    status,
    maps,
    name: said(name),
    ref: said(ref),
    sort: said(sort),
    text: said(text),
    radius: radius || undefined,
    bearing,
    arrows,
    shape: roundShape(shape),
  }
  return JSON.parse(JSON.stringify(all)) as PlanFeature
}
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const differs = (a: PlanFeature, b: PlanFeature): Field[] =>
  a === b ? [] : fields.filter((field) => !same(a[field], b[field]))

export interface PlanChange {
  id: string
  /** The project's own, unless it was added. */
  was?: PlanFeature
  /** Unless it was removed. */
  now?: PlanFeature
  did: 'added' | 'moved' | 'edited' | 'removed'
  /** Such as "name and position". */
  parts: string
}
export interface BuildingChange {
  id: string
  was: BuildingFacts
  now: BuildingFacts
  parts: string
}
export interface PlanChanges {
  features: PlanChange[]
  buildings: BuildingChange[]
}
export const countOf = ({ features, buildings }: PlanChanges) => features.length + buildings.length
const listed = (parts: readonly string[]) =>
  parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : (parts[0] ?? '')

const factsDiffer = (a: BuildingFacts, b: BuildingFacts) => [
  ...(a.use === b.use ? [] : ['use']),
  ...(a.heat === b.heat ? [] : ['heating']),
]
function buildingChanges(file: BuildingBook, now: BuildingBook): BuildingChange[] {
  if (file === now) return []
  return [...new Set([...Object.keys(file), ...Object.keys(now)])].sort().flatMap((id) => {
    const [was, is] = [file[id] ?? {}, now[id] ?? {}]
    const parts = factsDiffer(was, is)
    return parts.length ? [{ id, was, now: is, parts: listed(parts) }] : []
  })
}
/** What differs from the project's file, in the file's order and then the new ones. */
export function planChanges(file: CampusPlan, now: CampusPlan): PlanChanges {
  if (file === now) return { features: [], buildings: [] }
  const before = new Set(file.features.map(({ id }) => id))
  const after = new Map(now.features.map((feature) => [feature.id, feature]))
  const features = file.features.flatMap((was): PlanChange[] => {
    const feature = after.get(was.id)
    if (!feature) return [{ id: was.id, was, did: 'removed', parts: '' }]
    const parts = differs(was, feature)
    if (!parts.length) return []
    const did = parts.every((part) => part === 'shape') ? 'moved' : 'edited'
    return [{ id: was.id, was, now: feature, did, parts: listed(parts.map((part) => fieldNames[part])) }]
  })
  for (const feature of now.features)
    if (!before.has(feature.id)) features.push({ id: feature.id, now: feature, did: 'added', parts: '' })
  return { features, buildings: buildingChanges(file.buildings, now.buildings) }
}
export const samePlan = (a: CampusPlan, b: CampusPlan) => !countOf(planChanges(a, b))

/** What it is called: its own name, or its kind's with its number. */
export const planTitle = ({ name, kind, ref }: Pick<PlanFeature, 'name' | 'kind' | 'ref'>) =>
  name?.trim() || planKinds[kind].label + (ref ? ' ' + ref : '')

/** Every version the draft has had, so that a step can be taken back and done again. */
export interface PlanHistory {
  past: readonly CampusPlan[]
  now: CampusPlan
  future: readonly CampusPlan[]
  /** What is being typed or nudged. The next change to it belongs to the same step. */
  field?: string
}
const STEPS = 200
export const startPlan = (now: CampusPlan): PlanHistory => ({ past: [], now, future: [] })
export function changePlan(history: PlanHistory, next: CampusPlan, field?: string): PlanHistory {
  if (samePlan(history.now, next)) return history
  if (field && field === history.field && history.past.length) return { ...history, now: next, future: [] }
  return { past: [...history.past, history.now].slice(-STEPS), now: next, future: [], field }
}
export function undoPlan({ past, now, future }: PlanHistory): PlanHistory {
  const last = past.at(-1)
  return last ? { past: past.slice(0, -1), now: last, future: [now, ...future] } : { past, now, future }
}
export function redoPlan({ past, now, future }: PlanHistory): PlanHistory {
  const [next, ...rest] = future
  return next ? { past: [...past, now], now: next, future: rest } : { past, now, future }
}
/** The step between two versions in words, such as "move Lawn". */
export function planStep(before: CampusPlan | undefined, after: CampusPlan | undefined): string | undefined {
  if (!before || !after) return undefined
  const { features, buildings } = planChanges(before, after)
  const count = features.length + buildings.length
  if (count > 1) return `change ${count} things`
  if (buildings.length) return `change ${buildings[0].parts} of building ${buildings[0].id}`
  const [first] = features
  if (!first) return undefined
  const name = planTitle((first.now ?? first.was)!)
  if (first.did === 'added') return 'add ' + name
  if (first.did === 'removed') return 'remove ' + name
  return first.did === 'moved' ? 'move ' + name : 'change ' + first.parts
}
export const undoesPlan = ({ past, now }: PlanHistory) => planStep(past.at(-1), now)
export const redoesPlan = ({ now, future }: PlanHistory) => planStep(now, future[0])

/** What a new one starts as. */
export interface PlanSeed {
  kind: PlanKind
  status: PlanStatus
  sort?: string
}
function freshId(plan: CampusPlan, kind: PlanKind) {
  const taken = new Set(plan.features.map(({ id }) => id))
  for (let n = 1; ; n++) if (!taken.has(kind + '-' + n)) return kind + '-' + n
}
/** Metres from the middle to the edge, for the kinds the maps draw as circles. */
const usualRadius: Partial<Record<PlanKind, number>> = {
  tree: 4,
  'amenity-area': 58,
  gateway: 47,
  'crossing-area': 15,
}
/** Adds one. `map` is the map that is open, for the maps that only show what names them. */
export function addFeature(plan: CampusPlan, seed: PlanSeed, shape: Shape, map?: PlanMap) {
  const id = freshId(plan, seed.kind)
  const feature = tidyFeature({
    id,
    ...seed,
    maps: map?.alone ? [map.id] : undefined,
    radius: 'point' in shape ? usualRadius[seed.kind] : undefined,
    shape,
  })
  return { id, plan: { ...plan, features: [...plan.features, feature] } }
}

export type FeaturePatch = Partial<Omit<PlanFeature, 'id'>>
/** Changes one. An empty field is left out of the file. */
export function editFeature(plan: CampusPlan, id: string, patch: FeaturePatch): CampusPlan {
  return {
    ...plan,
    features: plan.features.map((feature) => {
      if (feature.id !== id) return feature
      const next = tidyFeature({ ...feature, ...patch })
      // Another kind has sorts of its own.
      if (next.kind !== feature.kind && !('sort' in patch) && !sortsOf(next.kind).includes(next.sort ?? ''))
        delete next.sort
      return next
    }),
  }
}
export const reshape = (plan: CampusPlan, id: string, change: (shape: Shape) => Shape): CampusPlan => {
  const feature = plan.features.find((f) => f.id === id)
  return feature ? editFeature(plan, id, { shape: change(feature.shape) }) : plan
}
export const removeFeature = (plan: CampusPlan, id: string): CampusPlan => ({
  ...plan,
  features: plan.features.filter((feature) => feature.id !== id),
})
/** What a building is for and how it is heated. `undefined` in the patch clears it. */
export function editBuilding(plan: CampusPlan, id: string, patch: BuildingFacts): CampusPlan {
  const { use, heat } = { ...plan.buildings[id], ...patch }
  const buildings = { ...plan.buildings, [id]: { ...(use && { use }), ...(heat && { heat }) } }
  if (!use && !heat) delete buildings[id]
  return { ...plan, buildings }
}
export const revertBuilding = (plan: CampusPlan, file: CampusPlan, id: string) =>
  editBuilding(plan, id, { use: undefined, heat: undefined, ...file.buildings[id] })

const withAt = <T>(all: readonly T[], at: number, one: T): T[] => [...all.slice(0, at), one, ...all.slice(at)]
/** One as the project's file has it, in its place there. One that was added goes. */
export function revertFeature(plan: CampusPlan, file: CampusPlan, id: string): CampusPlan {
  const at = file.features.findIndex((feature) => feature.id === id)
  if (at < 0) return removeFeature(plan, id)
  const { features } = plan
  if (features.some((feature) => feature.id === id))
    return { ...plan, features: features.map((feature) => (feature.id === id ? file.features[at] : feature)) }
  const before = new Set(file.features.slice(0, at).map((feature) => feature.id))
  const last = features.reduce((found, feature, i) => (before.has(feature.id) ? i : found), -1)
  return { ...plan, features: withAt(features, last + 1, file.features[at]) }
}

/** What a browser keeps of the draft: only what was changed, as the file is large. */
export type KeptChanges = {
  features: Pick<PlanChange, 'id' | 'was' | 'now'>[]
  buildings: Pick<BuildingChange, 'id' | 'was' | 'now'>[]
}
/** Changes on the project's file as it is now. `both` were changed there as well, and keep the change made here. */
export function ontoPlan(file: CampusPlan, changes: KeptChanges): { plan: CampusPlan; both: string[] } {
  const own = new Map(changes.features.map((change) => [change.id, change]))
  const both: string[] = []
  const here = new Set<string>()
  const features = file.features.flatMap((feature) => {
    here.add(feature.id)
    const change = own.get(feature.id)
    if (!change) return [feature]
    if (change.now && !differs(feature, change.now).length) return [feature]
    if (!change.was || differs(change.was, feature).length) both.push(feature.id)
    return change.now ? [change.now] : []
  })
  for (const { id, was, now } of changes.features) {
    if (here.has(id) || !now) continue
    // Someone took it out of the file.
    if (was) both.push(id)
    features.push(now)
  }
  let plan: CampusPlan = { ...file, features }
  for (const { id, was, now } of changes.buildings) {
    const theirs = file.buildings[id] ?? {}
    if (factsDiffer(theirs, now).length && factsDiffer(theirs, was).length) both.push(id)
    plan = editBuilding(plan, id, { use: now.use, heat: now.heat })
  }
  return { plan, both }
}

const fromMaps = planMaps.flatMap(({ layers }) => layers)
/** The sorts the maps tell apart, with what a legend calls each. */
export const sortNames = Object.fromEntries(
  fromMaps.flatMap(({ kinds, sort, label }) => (sort ? kinds.map((kind) => [kind + '/' + sort, label]) : [])),
) as Record<string, string>
const sortsOf = (kind: PlanKind) =>
  Object.keys(sortNames).flatMap((key) => (key.startsWith(kind + '/') ? [key.slice(kind.length + 1)] : []))
const spoken = (sort: string) => sort.charAt(0).toUpperCase() + sort.slice(1).replace(/-/g, ' ')
/** The sorts of a kind to choose from: those the maps know and those already in use. */
export function sortOptions(plan: CampusPlan, kind: PlanKind) {
  const used = plan.features.flatMap((feature) => (feature.kind === kind && feature.sort ? [feature.sort] : []))
  return [...new Set([...sortsOf(kind), ...used])].map((id) => ({
    id,
    label: sortNames[kind + '/' + id] ?? spoken(id),
  }))
}
/** The kinds that can be drawn as a shape. */
export const kindsDrawnAs = (shape: PlanShape) =>
  (Object.keys(planKinds) as PlanKind[]).filter((kind) => planKinds[kind].shapes.includes(shape))

/** A map of the future campus also shows the proposed buildings, without a row for them. */
export const futureBuildings = { label: 'Proposed building', kinds: ['building', 'building-expansion'] } as const
const showsBuildings = (map: PlanMap) =>
  map.base === 'future' && !map.layers.some(({ kinds }) => kinds.includes('building'))
/** The maps that would show one if its `maps` allowed it. */
export const mapsForKind = (feature: PlanFeature) =>
  planMaps.filter((map) => {
    const free = [{ ...feature, maps: [map.id] }]
    return (
      map.layers.some((layer) => featuresOn(map, layer, free).length > 0) ||
      (showsBuildings(map) && (futureBuildings.kinds as readonly string[]).includes(feature.kind))
    )
  })
/** The maps that show it. */
export const mapsShowing = (feature: PlanFeature) =>
  mapsForKind(feature).filter((map) => (feature.maps ? feature.maps.includes(map.id) : !map.alone))

export interface PlanProblem {
  id: string
  message: string
}
/** What is worth a look among the changes. Any of it can be saved. */
export const planProblems = ({ features }: PlanChanges): PlanProblem[] =>
  features.flatMap(({ id, now }) => {
    if (!now) return []
    const outline = shapeProblem(now.shape)
    return [
      ...(outline ? [{ id, message: outline }] : []),
      ...(mapsShowing(now).length ? [] : [{ id, message: 'No map shows it.' }]),
    ]
  })
