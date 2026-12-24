/**
 * Check results worked out from what was read for a block (`facts.ts`), in the same form as a saved
 * check. Made as a page opens and never stored, so they follow the plan, the road and its width. A
 * check the reviewer saved from a tool always stands in place of the one worked out here.
 *
 * DOM- and network-free.
 */
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import { buildUnits, ha, newBlock, unitsSummary } from '../../dev-cutblock/model'
import { projected } from '../../dev-cutblock/projection'
import type { Plan } from '../../block-planning/plan'
import { shapeSignature } from '../../block-planning/records'
import { joined } from '../wording'
import { currentNotes, roadFor, routeRevisionFor, selection, type Check, type Note } from '../selection'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import type { Assumptions } from '@/lib/forestry/myDefaults/defaults'
import { basinLimit, ecaPercent, factsFor, sameBasin, type BasinCut, type BasinFacts, type BlockFacts } from './facts'

export interface NetArea {
  accessHa: number
  grossHa: number
  netHa: number
  width: number
  /** The width is the reviewer's usual one, because the road has none. */
  usual?: boolean
  summary: string
}
type Boundary = GeoJSON.Polygon | GeoJSON.MultiPolygon
const splits = new WeakMap<Boundary, Map<string, NetArea | null>>()
/**
 * The block with the ground under its road taken out, or null without a width or a road that meets
 * it. `usualWidth` stands in for a road with no width of its own.
 */
export function netArea(geometry: Boundary, road?: PlanRoad, usualWidth?: number): NetArea | null {
  if (road && !road.width && usualWidth) {
    const net = netArea(geometry, { ...road, width: usualWidth })
    return net && { ...net, usual: true, summary: net.summary + ` · at your usual road width, ${usualWidth} m` }
  }
  if (!road?.width) return null
  const key = JSON.stringify([road.name, road.width, road.geometry.coordinates])
  const known = splits.get(geometry) ?? new Map<string, NetArea | null>()
  splits.set(geometry, known)
  if (!known.has(key)) known.set(key, split(geometry, road, road.width))
  return known.get(key)!
}
function split(geometry: Boundary, road: PlanRoad, width: number): NetArea | null {
  try {
    const block = buildUnits(
      newBlock('Block', projected(geometry)),
      [{ id: road.name, geometry: projected(road.geometry), temporary: false }],
      width / 2,
    )
    const of = (code: string) => block.units.reduce((n, u) => n + (u.code === code ? ha(u.geometry) : 0), 0)
    return {
      accessHa: of('NPPERMACC'),
      netHa: of('PROD'),
      grossHa: ha(block.geometry),
      width,
      summary: unitsSummary(block),
    }
  } catch {
    // The road misses the block, or an outline needs repair. Net area says which when it is opened.
    return null
  }
}

/** The cuts a schedule makes in a basin, from every block that was measured in it. */
export function basinCuts(
  plan: Plan,
  scheduleId: string,
  facts: readonly BlockFacts[],
  basin: BasinFacts,
): (BasinCut & { blockId: string })[] {
  return plan.blocks.flatMap((b) => {
    const chosen = selection(plan, b.id, scheduleId)!
    if (chosen.year === null) return []
    const own = factsFor(facts, b.id, shapeSignature(chosen.shape.geometry))
    const same = own?.basins?.find((o) => sameBasin(o, basin))
    return same ? [{ blockId: b.id, year: chosen.year, basin: same }] : []
  })
}

/** Ground set aside from harvest by a mapped order. Uncoded and conditional orders are not counted. */
export const CLOSED = {
  ogma: 'old growth area',
  'uwr-no-harvest': 'no-harvest winter range',
  'wha-no-harvest': 'no-harvest wildlife habitat',
  park: 'park',
  'ecological-reserve': 'ecological reserve',
  'private-land': 'private land',
  'federal-land': 'federal land',
}
function likelyHarvestable(facts: BlockFacts, ground: GroundRead) {
  const rows = Object.keys(CLOSED).map((id) => ground.instruments.find((i) => i.instrument === id))
  if (!facts.land || rows.some((r) => r?.status !== 'read')) return null
  // Orders can overlap each other, so the hectares taken out are at most their sum.
  const reserve = facts.water?.reserveHa ?? 0
  const closed = rows.reduce((sum, r) => sum + r!.coveredHa, reserve)
  const kinds = Object.values(CLOSED)
    .map((what, i) => ({ what, ha: rows[i]!.coveredHa }))
    .concat({ what: 'likely stream and wetland reserve', ha: reserve })
    .filter((k) => k.ha > 0.05)
    .sort((a, b) => b.ha - a.ha)
  return { ha: Math.max(0, facts.land.forestHa - closed), forest: facts.land.forestHa, kinds }
}

export function automaticNotes(
  plan: Plan,
  rows: Note[],
  facts: readonly BlockFacts[],
  { recovery, roadWidth }: Assumptions,
): Note[] {
  return plan.blocks.flatMap((block) =>
    plan.schedules.flatMap((schedule): Note[] => {
      const { active, pick, year, hectares } = selection(plan, block.id, schedule.id)!
      if (!active || year === null) return []
      const saved = currentNotes(rows, plan, pick)
      const made: Note[] = []
      const own = factsFor(facts, block.id, shapeSignature(active.geometry))
      const road = roadFor(saved, pick)
      const add = (tool: Check, summary?: string | null, date = own?.readOn ?? '') => {
        if (!summary || saved.some((n) => n.tool === tool)) return
        const routeRevision = routeRevisionFor(tool, road)
        const usesIt = tool === 'visual-quality' || tool === 'standards-unit-builder'
        made.push({ tool, pick, summary, date, auto: true, ...(usesIt && routeRevision ? { routeRevision } : {}) })
      }
      add(
        'standards-unit-builder',
        netArea(active.geometry, road, roadWidth)?.summary,
        rows.find((n) => n.road === road)?.date ?? '',
      )
      if (!own) return made
      add('timber-volume', own.volumeText)
      const land = own.ground && likelyHarvestable(own, own.ground)
      add(
        'thlb-impact',
        land &&
          `About ${land.ha.toFixed(1)} of ${hectares.toFixed(1)} ha likely harvestable · ${land.forest.toFixed(1)} ha of managed forest in the inventory, ${land.kinds.length ? `less ${joined(land.kinds.map((k) => `${k.ha.toFixed(1)} ha ${k.what}`))}` : 'with nothing mapped as closed to harvest'} · an estimate, not the land base of a timber supply review`,
      )
      add(
        'eca',
        own.basins
          ?.map((basin) => {
            const cuts = basinCuts(plan, schedule.id, facts, basin)
            const without = cuts.filter((c) => c.blockId !== block.id)
            const order = basinLimit(basin)
            const limit = order?.comparable ? ` (limit ${order.limit}%)` : ''
            return `${basin.name}: ${ecaPercent(basin, year, cuts, recovery).toFixed(1)}% ECA in ${year}${limit}, ${ecaPercent(basin, year, without, recovery).toFixed(1)}% without this block`
          })
          .concat(own.basins.length ? `${recovery}-year straight-line recovery, whole basin` : [])
          .join(' · '),
      )
      add('fuel-types', own.fuelText)
      const tested = own.viewpoints?.filter((v) => v.seen !== undefined) ?? []
      const seen = tested.filter((v) => v.seen! > 0)
      const views = own.ground?.instruments.filter((i) =>
        ['visual-quality-objective', 'scenic-area'].includes(i.instrument),
      )
      add(
        'visual-quality',
        views?.length === 2 && views.every((v) => v.status === 'read' && !v.features.length)
          ? 'No visual quality objective or scenic area is mapped here'
          : tested.length
            ? `Seen from ${seen.length} of ${tested.length} provincial viewpoints within 10 km` +
              seen
                .slice(0, 3)
                .map((v) => ` · ${v.name} sees ${Math.round(v.seen!)}% of it from ${(v.metres / 1000).toFixed(1)} km`)
                .join('') +
              (seen.length > 3 ? ` · and ${seen.length - 3} more` : '') +
              ' · line of sight over bare ground, no trees'
            : null,
      )
      return made
    }),
  )
}
export const withAutomatic = (plan: Plan, rows: Note[], facts: readonly BlockFacts[], assume: Assumptions) => [
  ...rows,
  ...automaticNotes(plan, rows, facts, assume),
]
