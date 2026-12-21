/** One isolated case per event. Nothing from a later review is a fact about an earlier one. */
import type { GroundRead } from '../ground/record'
import type { FspText } from '@/lib/legal/fspText'
import { z } from 'zod'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { covers } from '@/lib/legal/review/releaseHistory'
import { newReviewCase } from '@/lib/legal/review/scopes'
import { releaseKey, type Pack } from '../../../../packages/legal-rules/src/contract'
import { bins, table } from '../../forest-patches/project'
import { distributionDistance } from '../../forest-patches/legalEvidence'
import { oldForestUnit } from '../oldForest/units'
import { entryOf, shapeOf, type Block, type Plan, type ReviewCase } from '../plan'

export const phases = ['planning', 'application', 'approval', 'start', 'end', 'reporting'] as const
export type Phase = (typeof phases)[number]
export const phaseNames: Record<Phase, string> = {
  planning: 'Planning',
  application: 'Application',
  approval: 'Approval',
  start: 'Cut start',
  end: 'Cut end',
  reporting: 'Reporting',
}
export const prompts: Record<Phase, string> = {
  planning: 'Use the dated design or prescription. A planned harvest year cannot establish this day.',
  application: 'Find the application receipt. Check the plan, map, referral and comment records required then.',
  approval:
    'Check the signed decision, permit schedule, conditions and geographic scope. A RESULTS approval is a separate event.',
  start: 'Check the site plan, field conditions, adjacent openings and rules in force when work started.',
  end: 'Verify the final footprint, retention and post-harvest condition. Review changes during harvest.',
  reporting: 'Use the submission receipt and applicable reporting rules. Keep later records out of earlier reviews.',
}

const ha = z.number().min(0).max(1e9).optional()
const source = z.string().trim().min(1).max(2000)
export const snapshotSchema = z
  .object({
    observed: z.iso.date(),
    available: z.iso.date(),
    source,
    method: source,
    unit: z.string().max(12).optional(),
    cflb: ha,
    old: ha,
    interior: ha,
    patches: z.tuple([ha, ha, ha, ha]).optional(),
  })
  .superRefine((v, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (v.available < v.observed) issue('Availability must be on or after the inventory date.')
    if ([v.cflb, v.old, v.interior].some((n) => n !== undefined) && (!v.unit || !v.cflb || v.old === undefined))
      issue('Choose an mBEC and give the land base and old forest area.')
    if (v.cflb !== undefined && v.old !== undefined && v.old > v.cflb) issue('Old forest cannot exceed the land base.')
    if (v.interior !== undefined && v.old !== undefined && v.interior > v.old)
      issue('Interior cannot exceed old forest.')
    if (v.patches && v.patches.some((n) => n === undefined)) issue('Give all four classes or leave all four blank.')
    if (v.old === undefined && !v.patches) issue('Supply old forest areas or the four young patch areas.')
  })
export type Snapshot = z.infer<typeof snapshotSchema>
export const historySchema = z.object({
  block: source,
  schedule: source,
  context: source,
  phase: z.enum(phases),
  source: source.optional(),
  note: z.string().max(20000).optional(),
  snapshot: snapshotSchema.optional(),
  footprintRecord: z.object({ available: z.iso.date(), source }).optional(),
})
export type HistoryEntry = z.infer<typeof historySchema> & { review: ReviewCase; ground?: GroundRead }

export function historyContext(plan: Plan, block: Block, schedule = plan.reviewSchedule) {
  const entry = entryOf(plan, schedule, block.id)
  return JSON.stringify([
    shapeSignature(shapeOf(block, entry).geometry),
    entry.year,
    plan.area.district,
    plan.area.ndu,
    plan.area.unit ? shapeSignature(plan.area.unit.geometry) : null,
  ])
}

export function historyCurrent(plan: Plan, record: HistoryEntry) {
  const b = plan.blocks.find((b) => b.id === record.block)
  return (
    !!b &&
    plan.schedules.some((s) => s.id === record.schedule) &&
    historyContext(plan, b, record.schedule) === record.context
  )
}

export function newEvent(plan: Plan, block: Block, phase: Phase, date: string, library: Pack[]): HistoryEntry {
  return {
    block: block.id,
    schedule: plan.reviewSchedule,
    context: historyContext(plan, block),
    phase,
    review: newReviewCase('block', z.iso.date().parse(date), library),
  }
}

export function chronology(events: HistoryEntry[]) {
  const entries = phases.map((id) => events.find((e) => e.phase === id)).filter((e): e is HistoryEntry => !!e)
  return entries.slice(1).flatMap((b, i) => {
    const a = entries[i]
    return a.review.date > b.review.date
      ? [`${phaseNames[b.phase]} precedes ${phaseNames[a.phase].toLowerCase()}. Reconcile the records.`]
      : []
  })
}

export function selectedRelease(entry: HistoryEntry, id: string, library: Pack[]) {
  return library.find(
    (p) => p.id === id && entry.review.selected.includes(releaseKey(p)) && covers(p, entry.review.date),
  )
}

/** Reconstruct the latest available observation for each objective independently. Never
 * interpolate a missing date, assume a missing area is zero or treat a projection as observed. */
export function reconstruct(events: HistoryEntry[], day: string, district: string, ndu: string) {
  const inventory = events.flatMap((e) => (e.snapshot ? [e.snapshot] : []))
  const available = inventory
    .filter((v) => v.observed <= day && v.available <= day)
    .sort((a, b) => b.observed.localeCompare(a.observed) || b.available.localeCompare(a.available))
  const excluded = inventory.length - available.length
  const old = available.find((v) => v.old !== undefined && v.cflb && v.unit)
  const unit = old?.unit ? oldForestUnit(district, old.unit) : null
  const required = unit && old?.cflb ? (old.cflb * unit.oldPercent) / 100 : null
  const target = table.targets.find((t) => t.ndu === ndu)
  const observations = available.filter((v) => v.patches)
  function patch(s?: Snapshot) {
    if (!target || !s?.patches) return null
    const areas = s.patches
    const total = areas.reduce<number>((sum, n) => sum + (n ?? 0), 0)
    if (!total || areas.some((n) => n === undefined)) return null
    const classes = bins.map((key, i) => ({ percent: (100 * areas[i]!) / total, target: target!.percent[key] }))
    return { snapshot: s, classes, total, distance: distributionDistance(classes) }
  }
  const latest = observations[0]
  const young = patch(latest)
  const before = latest
    ? patch(observations.find((s) => s.observed < latest.observed && s.method === latest.method))
    : null
  const delta = young && before ? young.distance - before.distance : null
  return {
    excluded,
    old,
    unit,
    required,
    requiredInterior: unit && required !== null ? (required * unit.interiorPercent) / 100 : null,
    young,
    before,
    delta,
  }
}

export function orderOn(day: string, library: Pack[]) {
  const landscape = newReviewCase('landscape', day, library)
  return library.find(
    (p) => p.id === 'bc.pgtsa.biodiversity' && landscape.selected.includes(releaseKey(p)) && covers(p, day),
  )
}

/** Date screen for research candidates only. Include no revision with unknown timing
 * or a recorded decision, start or registry approval after the event. */
export function datedRevisions(text: FspText, day: string) {
  return text.revisions.filter(
    (r) =>
      r.dates?.some((d) => d.kind === 'decision' || d.kind === 'start') &&
      r.dates.every((d) => z.iso.date().safeParse(d.value).success && d.value <= day),
  )
}
