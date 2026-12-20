/**
 * Every change a planner makes to a plan, as a function from plan to plan. The page and every
 * interface (guided, ribbon, workbench, dashboard) call these and nothing else writes a plan, so
 * one edit behaves the same wherever it is started.
 *
 * DOM- and network-free.
 */
import { historyCurrent, type HistoryEntry } from './review/history'
import { withDocumentTitle } from '@/lib/documentTitle'
import {
  requestedEntry,
  nextId,
  type Area,
  type Block,
  type BlockShape,
  type Disturbance,
  type Plan,
  type RangeReview,
  type ReviewCase,
  type Schedule,
  type ScheduleEntry,
  type Shape,
} from './plan'
import type { OldForestChoices, PlanChecks } from './records'
import type { MackenzieOldForestChoices } from './oldForest/mackenzieRecord'
import { rangeReviewCurrent } from './review/rangeReview'
import { blankCrossing, crossingFootprint, type CrossingRecord } from './crossings/record'
import {
  crossingReadCurrent,
  placeCandidate,
  type CrossingRead,
  type CrossingReadSource,
  type FactOffer,
  type Placed,
} from './crossings/candidates'
import { mergeSightings, type CrossingSighting } from './crossings/dating'
import { packOf, sameStream } from './crossings/sameStream'
import { setFact } from '@/lib/legal/review/caseEdits'
import { setLinkedFact } from '@/lib/legal/review/linkedFacts'
import { accepts, releaseKey, type Pack } from '../../../packages/legal-rules/src/contract'
import {
  dayOf,
  fspCardKey,
  fspIdToken,
  identifierToken,
  nextReceivedId,
  RECORD_ID_FIELDS,
  recordIdsOf,
  type Acquisition,
  type BlockRecordIds,
  type FspCardRecord,
  type FspStatement,
  type ReceivedRecord,
  type RequestEvent,
} from './acquire/record'
import {
  applyValueAsClaimEvidence,
  applyValueAsCrossingEvidence,
  applyValueAsFact,
  type UseResult,
} from './acquire/received'

/** Keeps one grazing review per block and schedule if the evidence still describes its footprint. */
export function saveRangeReview(plan: Plan, record: RangeReview): Plan {
  if (!rangeReviewCurrent(plan, record)) return plan
  return {
    ...plan,
    rangeReviews: [
      ...(plan.rangeReviews ?? []).filter((r) => r.block !== record.block || r.schedule !== record.schedule),
      record,
    ],
  }
}

/** Changes the A/B choices; a plan without them gets the defaults for the given district and unit first. */
export function setOldForest(plan: Plan, change: Partial<OldForestChoices>): Plan {
  const base: OldForestChoices = plan.oldForest ?? {
    district: change.district ?? plan.area.district,
    unit: change.unit ?? '',
    countNonLegalOgmas: true,
    countParks: false,
    interiorMethod: '2005',
    retentionAreas: [],
  }
  const next: OldForestChoices = { ...base, ...change }
  if (next.cflbEnteredHa === undefined) delete next.cflbEnteredHa
  if (!next.cflbSource) delete next.cflbSource
  if (next.younger === undefined) delete next.younger
  // D.2: the chosen unit is never pooled with itself, and an empty pool is no pool.
  if (next.pooledWith)
    next.pooledWith = next.pooledWith.filter((u) => u.district !== next.district || u.unit !== next.unit)
  if (!next.pooledWith?.length) delete next.pooledWith
  return { ...plan, oldForest: next }
}

/** Changes the Mackenzie calculation's choices; a plan without them starts at the given unit with the park off. */
export function setMackenzieOldForest(plan: Plan, change: Partial<MackenzieOldForestChoices>): Plan {
  const next: MackenzieOldForestChoices = {
    ...(plan.mackenzieOldForest ?? { unit: change.unit ?? '', countPark: false }),
    ...change,
  }
  if (next.affectedPercent === undefined) delete next.affectedPercent
  if (!next.affectedSource) delete next.affectedSource
  if (next.younger === undefined) delete next.younger
  return { ...plan, mackenzieOldForest: next }
}

/** Keeps a calculation with the plan (`records.ts`). */
export function setCheck<K extends keyof PlanChecks>(plan: Plan, kind: K, record: PlanChecks[K]): Plan {
  return { ...plan, checks: { ...plan.checks, [kind]: record } }
}

/** The summary's title as typed; blank removes it, so the summary follows its default heading again. */
export function setTitle(plan: Plan, title: string | undefined): Plan {
  const next: Plan = { ...plan }
  delete next.title
  return { ...next, ...withDocumentTitle('title', title) }
}

export function setArea(plan: Plan, change: Partial<Area>): Plan {
  return { ...plan, area: { ...plan.area, ...change } }
}

/** A new block is cut at the first projection year in the schedule under review. */
export function addBlock(plan: Plan, name: string, geometry: Shape): { plan: Plan; id: string } {
  const id = nextId(
    'block',
    plan.blocks.map((b) => b.id),
  )
  const block = {
    id,
    name: name.trim() || `Block ${plan.blocks.length + 1}`,
    shapes: [{ id: 'shape-1', name: 'As proposed', geometry }],
  }
  const schedules = plan.schedules.map((s) =>
    s.id === plan.reviewSchedule ? { ...s, entries: { ...s.entries, [id]: { year: plan.area.startYear } } } : s,
  )
  return { plan: { ...plan, blocks: [...plan.blocks, block], schedules }, id }
}

export function setStand(plan: Plan, id: string, stand: Block['stand']): Plan {
  return { ...plan, blocks: plan.blocks.map((b) => (b.id === id ? { ...b, stand } : b)) }
}

export function renameBlock(plan: Plan, id: string, name: string): Plan {
  if (!name.trim()) return plan
  return { ...plan, blocks: plan.blocks.map((b) => (b.id === id ? { ...b, name: name.trim() } : b)) }
}

function editShape(plan: Plan, blockId: string, shapeId: string, update: (s: BlockShape) => BlockShape): Plan {
  return {
    ...plan,
    blocks: plan.blocks.map((b) =>
      b.id === blockId ? { ...b, shapes: b.shapes.map((s) => (s.id === shapeId ? update(s) : s)) } : b,
    ),
  }
}

export function setCanopyNote(plan: Plan, blockId: string, shapeId: string, note: string): Plan {
  return editShape(plan, blockId, shapeId, (s) => ({ ...s, canopyNote: note.trim() || undefined }))
}

export function setShapeGeometry(plan: Plan, blockId: string, shapeId: string, geometry: Shape): Plan {
  return editShape(plan, blockId, shapeId, (s) => ({
    ...s,
    geometry,
    canopyNote:
      s.canopyNote && !s.canopyNote.startsWith('Earlier geometry · ')
        ? 'Earlier geometry · ' + s.canopyNote
        : s.canopyNote,
  }))
}

/** Adds a reconfigured version of a block. Schedules keep the shape they had until told otherwise. */
export function addShape(plan: Plan, blockId: string, name: string, geometry: Shape): { plan: Plan; id: string } {
  const block = plan.blocks.find((b) => b.id === blockId)
  if (!block) return { plan, id: '' }
  const id = nextId(
    'shape',
    block.shapes.map((s) => s.id),
  )
  const shape = { id, name: name.trim() || `Version ${block.shapes.length + 1}`, geometry }
  return {
    plan: { ...plan, blocks: plan.blocks.map((b) => (b.id === blockId ? { ...b, shapes: [...b.shapes, shape] } : b)) },
    id,
  }
}

/** The first shape cannot be removed; entries that used a removed shape go back to the first. */
export function removeShape(plan: Plan, blockId: string, shapeId: string): Plan {
  const block = plan.blocks.find((b) => b.id === blockId)
  if (!block || block.shapes[0].id === shapeId) return plan
  return {
    ...plan,
    blocks: plan.blocks.map((b) => (b.id === blockId ? { ...b, shapes: b.shapes.filter((s) => s.id !== shapeId) } : b)),
    schedules: plan.schedules.map((s) => {
      const entry = s.entries[blockId]
      if (entry?.shape !== shapeId) return s
      const fallback = { ...entry }
      delete fallback.shape
      return { ...s, entries: { ...s.entries, [blockId]: fallback } }
    }),
  }
}

export function removeBlock(plan: Plan, id: string): Plan {
  const reviews = { ...plan.reviews }
  delete reviews[id]
  return {
    ...plan,
    blocks: plan.blocks.filter((b) => b.id !== id),
    schedules: plan.schedules.map((s) => {
      if (!(id in s.entries)) return s
      const entries = { ...s.entries }
      delete entries[id]
      return { ...s, entries }
    }),
    reviews,
    history: plan.history?.filter((r) => r.block !== id),
    rangeReviews: plan.rangeReviews?.filter((review) => review.block !== id),
    groundReads: plan.groundReads?.filter((read) => read.block !== id),
    ...withCrossings(plan, (c) => c.block !== id),
    ...withCrossingReads(plan, (r) => r.block !== id),
    ...withAcquisition(
      plan,
      (block) => block !== id,
      () => true,
    ),
  }
}

export function addDisturbance(plan: Plan, disturbance: Omit<Disturbance, 'id'>): { plan: Plan; id: string } {
  const id = nextId(
    'disturbance',
    plan.baseline.map((d) => d.id),
  )
  return { plan: { ...plan, baseline: [...plan.baseline, { ...disturbance, id }] }, id }
}

export function updateDisturbance(plan: Plan, id: string, change: Partial<Omit<Disturbance, 'id'>>): Plan {
  return { ...plan, baseline: plan.baseline.map((d) => (d.id === id ? { ...d, ...change } : d)) }
}

/**
 * Puts a fresh read of some sources in place of what those sources wrote before, so reading again
 * replaces rather than duplicates. Disturbances the planner drew or imported are kept.
 */
export function replaceBaseline(
  plan: Plan,
  isReplaced: (d: Disturbance) => boolean,
  fresh: Omit<Disturbance, 'id'>[],
): Plan {
  let next: Plan = { ...plan, baseline: plan.baseline.filter((d) => !isReplaced(d)) }
  for (const d of fresh) next = addDisturbance(next, d).plan
  return next
}

export function removeDisturbance(plan: Plan, id: string): Plan {
  return { ...plan, baseline: plan.baseline.filter((d) => d.id !== id) }
}

/**
 * Sets a block's own entry in a schedule. `undefined` clears it, so a schedule that follows
 * another reads the block through it again.
 */
export function setEntry(plan: Plan, scheduleId: string, blockId: string, entry: ScheduleEntry | undefined): Plan {
  return {
    ...plan,
    schedules: plan.schedules.map((s) => {
      if (s.id !== scheduleId) return s
      const entries = { ...s.entries }
      if (entry) entries[blockId] = entry.shape || entry.treatments ? entry : { year: entry.year }
      else delete entries[blockId]
      return { ...s, entries }
    }),
  }
}

export type NewSchedule =
  | { kind: 'empty'; name: string }
  | { kind: 'copy'; name: string; from: string }
  | { kind: 'follow'; name: string; from: string; years: number }

export function addSchedule(plan: Plan, spec: NewSchedule): { plan: Plan; id: string } {
  const id = nextId(
    'schedule',
    plan.schedules.map((s) => s.id),
  )
  const name = spec.name.trim() || `Schedule ${plan.schedules.length + 1}`
  let schedule: Schedule
  if (spec.kind === 'follow') schedule = { id, name, follows: { schedule: spec.from, years: spec.years }, entries: {} }
  else if (spec.kind === 'copy')
    schedule = {
      id,
      name,
      entries: Object.fromEntries(
        plan.blocks
          .map((b) => [b.id, requestedEntry(plan, spec.from, b.id)] as const)
          .filter(([, e]) => e.year !== null),
      ),
    }
  else schedule = { id, name, entries: {} }
  return { plan: { ...plan, schedules: [...plan.schedules, schedule] }, id }
}

export function updateSchedule(
  plan: Plan,
  id: string,
  change: Partial<Pick<Schedule, 'name' | 'note' | 'follows'>>,
): Plan {
  return {
    ...plan,
    schedules: plan.schedules.map((s) => {
      if (s.id !== id) return s
      const next = { ...s, ...change }
      if (change.name !== undefined && !change.name.trim()) next.name = s.name
      if ('follows' in change && !change.follows) delete next.follows
      return next
    }),
  }
}

/**
 * Removes a schedule. Schedules that followed it keep what they read through it, written as their
 * own entries, so removing one never changes another's figures. The last schedule stays.
 */
export function removeSchedule(plan: Plan, id: string): Plan {
  if (plan.schedules.length <= 1 || !plan.schedules.some((s) => s.id === id)) return plan
  const schedules = plan.schedules
    .filter((s) => s.id !== id)
    .map((s) => {
      if (s.follows?.schedule !== id) return s
      const entries: Schedule['entries'] = {}
      for (const block of plan.blocks) {
        const entry = requestedEntry(plan, s.id, block.id)
        if (entry.year !== null || s.entries[block.id]) entries[block.id] = entry
      }
      const kept = { ...s, entries }
      delete kept.follows
      return kept
    })
  return {
    ...plan,
    schedules,
    reviewSchedule: plan.reviewSchedule === id ? schedules[0].id : plan.reviewSchedule,
    history: plan.history?.filter((r) => r.schedule !== id),
    rangeReviews: plan.rangeReviews?.filter((review) => review.schedule !== id),
    groundReads: plan.groundReads?.filter((read) => read.schedule !== id),
    ...withCrossings(plan, (c) => c.schedule !== id),
    ...withCrossingReads(plan, (r) => r.schedule !== id),
    ...withAcquisition(
      plan,
      () => true,
      (schedule) => schedule !== id,
    ),
  }
}

export function setReviewSchedule(plan: Plan, id: string): Plan {
  return plan.schedules.some((s) => s.id === id) ? { ...plan, reviewSchedule: id } : plan
}

/** Would following `from` make `id` follow itself? */
export function followWouldLoop(plan: Plan, id: string, from: string) {
  let next: string | undefined = from
  const seen = new Set<string>()
  while (next && !seen.has(next)) {
    if (next === id) return true
    seen.add(next)
    next = plan.schedules.find((s) => s.id === next)?.follows?.schedule
  }
  return false
}

// ---------------------------------------------------------------------------------------------
// Stream crossings (`crossings/`)

/** The plan's crossings that `keep` keeps; a plan that had none stays without the key. */
function withCrossings(plan: Plan, keep: (c: CrossingRecord) => boolean): Pick<Plan, 'crossings'> {
  return plan.crossings ? { crossings: plan.crossings.filter(keep) } : {}
}

/** Lists a crossing the reviewer entered for a block under a schedule, with nothing answered. */
export function addCrossing(plan: Plan, blockId: string, schedule: string, label: string): { plan: Plan; key: string } {
  const block = plan.blocks.find((b) => b.id === blockId)
  if (!block || !plan.schedules.some((s) => s.id === schedule)) return { plan, key: '' }
  const record = blankCrossing(plan, block, schedule, label)
  return { plan: { ...plan, crossings: [...(plan.crossings ?? []), record] }, key: record.key }
}

export type CrossingChange = Partial<Pick<CrossingRecord, 'label' | 'role' | 'structure' | 'at' | 'note'>>

/**
 * Renames a crossing or changes what is recorded about it. A blank label keeps the old one; a
 * structure, place or note set to `undefined` (or a blank note) is removed, not stored empty.
 */
export function updateCrossing(plan: Plan, key: string, change: CrossingChange): Plan {
  if (!plan.crossings?.some((c) => c.key === key)) return plan
  return {
    ...plan,
    crossings: plan.crossings.map((c) => {
      if (c.key !== key) return c
      const next: CrossingRecord = { ...c, ...change }
      if (change.label !== undefined) next.label = change.label.trim() || c.label
      for (const field of ['structure', 'at', 'note'] as const)
        if (field in change && (next[field] === undefined || (field === 'note' && !next.note?.trim())))
          delete next[field]
      if (next.note) next.note = next.note.trim()
      return next
    }),
  }
}

/** Keeps a crossing's own answers, exceptions claimed and releases chosen. */
export function setCrossingReview(plan: Plan, key: string, review: ReviewCase): Plan {
  if (!plan.crossings?.some((c) => c.key === key)) return plan
  return { ...plan, crossings: plan.crossings.map((c) => (c.key === key ? { ...c, review } : c)) }
}

/**
 * Keys a crossing to its block's footprint as it stands now: the reviewer's word that the crossing
 * is still made after the block's shape or schedule changed. Its answers are kept.
 */
export function confirmCrossing(plan: Plan, key: string): Plan {
  const record = plan.crossings?.find((c) => c.key === key)
  const block = record && plan.blocks.find((b) => b.id === record.block)
  if (!record || !block || !plan.schedules.some((s) => s.id === record.schedule)) return plan
  const { shape, signature } = crossingFootprint(plan, block, record.schedule)
  return {
    ...plan,
    crossings: plan.crossings!.map((c) => (c.key === key ? { ...c, shape: shape.id, footprint: signature } : c)),
  }
}

export function removeCrossing(plan: Plan, key: string): Plan {
  return plan.crossings ? { ...plan, crossings: plan.crossings.filter((c) => c.key !== key) } : plan
}

/** The plan's crossing reads that `keep` keeps; a plan that had none stays without the key. */
function withCrossingReads(plan: Plan, keep: (r: CrossingRead) => boolean): Pick<Plan, 'crossingReads'> {
  return plan.crossingReads ? { crossingReads: plan.crossingReads.filter(keep) } : {}
}

/**
 * Keeps a read of crossings round a block, replacing the block, schedule and source's earlier one.
 * A read for other ground (the block was redrawn while it ran) is refused.
 */
export function saveCrossingRead(plan: Plan, read: CrossingRead): Plan {
  if (!crossingReadCurrent(plan, read)) return plan
  const others = (plan.crossingReads ?? []).filter(
    (r) => r.block !== read.block || r.schedule !== read.schedule || r.source !== read.source,
  )
  return { ...plan, crossingReads: [...others, read] }
}

export function removeCrossingRead(plan: Plan, block: string, schedule: string, source: CrossingReadSource): Plan {
  if (!plan.crossingReads) return plan
  return {
    ...plan,
    crossingReads: plan.crossingReads.filter(
      (r) => r.block !== block || r.schedule !== schedule || r.source !== source,
    ),
  }
}

/**
 * Adds a read candidate as a crossing, on the reviewer's click: onto the record that holds it
 * already (by alias, else by place under the PSCIS site rule), else as a new record of its origin
 * (`placeCandidate`). `site` adds one site of a folded PSCIS candidate; `apart` makes a new record
 * even where one matches by place.
 */
export function addCrossingCandidate(
  plan: Plan,
  block: string,
  schedule: string,
  source: CrossingReadSource,
  candidate: string,
  options: { site?: number; apart?: boolean } = {},
): Placed | { plan: Plan; key: ''; merged: false } {
  const b = plan.blocks.find((x) => x.id === block)
  const read = plan.crossingReads?.find((r) => r.block === block && r.schedule === schedule && r.source === source)
  const found = read?.candidates.find((c) => c.id === candidate)
  if (!b || !read || !found || !crossingReadCurrent(plan, read)) return { plan, key: '', merged: false }
  return placeCandidate(plan, b, schedule, found, options)
}

/**
 * Uses what a crossing's evidence offers for one fact (`factOffers`) as the crossing's answer, with
 * the offer's basis as its evidence. Refused when the crossing's releases do not ask the fact or the
 * value does not fit it.
 */
export function applyCrossingOffer(plan: Plan, library: Pack[], key: string, offer: FactOffer): UseResult {
  const record = plan.crossings?.find((c) => c.key === key)
  if (!record) return { error: 'The crossing is no longer in the plan.' }
  const packs = library.filter((p) => record.review.selected.includes(releaseKey(p)))
  const pack = packs.find((p) => p.id === offer.pack)
  if (!pack) return { error: `${record.label} does not use ${offer.pack}.` }
  const fact = pack.facts.find((f) => f.id === offer.fact)
  if (!fact || !accepts(fact, offer.value)) return { error: `${pack.title} ${pack.version} does not take this value.` }
  let review = setLinkedFact(record.review, packs, pack, fact.id, offer.value)
  review = setFact(
    review,
    pack,
    fact.id,
    offer.value,
    `Offered by the crossing’s evidence and used by the reviewer: ${offer.basis}`,
  )
  return { plan: setCrossingReview(plan, key, review) }
}

/** Adds a dated sighting the reviewer made (an air photo, a scene, a field visit) to a crossing. */
export function addCrossingSighting(plan: Plan, key: string, sighting: CrossingSighting): Plan {
  const record = plan.crossings?.find((c) => c.key === key)
  if (!record || !dayOf(sighting.date)) return plan
  const clean: CrossingSighting = { source: sighting.source, date: sighting.date, state: sighting.state }
  if (sighting.reference?.trim()) clean.reference = sighting.reference.trim()
  if (sighting.resolutionM !== undefined && Number.isFinite(sighting.resolutionM) && sighting.resolutionM > 0)
    clean.resolutionM = sighting.resolutionM
  if (sighting.note?.trim()) clean.note = sighting.note.trim()
  return {
    ...plan,
    crossings: plan.crossings!.map((c) =>
      c.key === key ? { ...c, sightings: mergeSightings(c.sightings ?? [], [clean]) } : c,
    ),
  }
}

/** Removes one sighting, by its place in the crossing's dated list. */
export function removeCrossingSighting(plan: Plan, key: string, index: number): Plan {
  const record = plan.crossings?.find((c) => c.key === key)
  if (!record?.sightings?.[index]) return plan
  const sightings = record.sightings.filter((_, i) => i !== index)
  return {
    ...plan,
    crossings: plan.crossings!.map((c) => {
      if (c.key !== key) return c
      const next: CrossingRecord = { ...c, sightings }
      if (!sightings.length) delete next.sightings
      return next
    }),
  }
}

// ---------------------------------------------------------------------------------------------
// Getting the records a review lacks (`acquire/`)

/** The acquisition kept for the blocks and schedules `keep` keeps; a plan that had none stays without the key. */
function withAcquisition(
  plan: Plan,
  keepBlock: (block: string) => boolean,
  keepSchedule: (schedule: string) => boolean,
): Pick<Plan, 'acquisition'> {
  const a = plan.acquisition
  if (!a) return {}
  const next: Acquisition = {}
  if (a.ids) next.ids = a.ids.filter((i) => keepBlock(i.block))
  if (a.requests) next.requests = a.requests.filter((r) => keepBlock(r.block) && keepSchedule(r.schedule))
  if (a.received) next.received = a.received.filter((r) => keepBlock(r.block))
  if (a.cards) next.cards = a.cards.filter((r) => keepBlock(r.block))
  return { acquisition: next }
}

export type RecordIdsChange = Partial<Omit<BlockRecordIds, 'block' | 'fsp'>> & { fsp?: FspStatement | null }

/**
 * Sets a block's identifiers as the reviewer entered them. An identifier without a number (a name)
 * is not kept; a blank field, or a plan statement set to null, is removed rather than stored empty.
 */
export function setRecordIds(plan: Plan, blockId: string, change: RecordIdsChange): Plan {
  if (!plan.blocks.some((b) => b.id === blockId)) return plan
  const next: BlockRecordIds = { ...recordIdsOf(plan, blockId) }
  for (const field of RECORD_ID_FIELDS)
    if (field in change) {
      const token = identifierToken(change[field])
      if (token) next[field] = token
      else delete next[field]
    }
  for (const field of ['permitIssued', 'recordsFrom', 'recordsTo'] as const)
    if (field in change) {
      const date = dayOf(change[field])
      if (date) next[field] = date
      else delete next[field]
    }
  if ('fsp' in change) {
    const f = change.fsp
    const id = f ? fspIdToken(f.id) : undefined
    if (f && id && dayOf(f.statedOn)) {
      const statement: FspStatement = { id, basis: f.basis, statedOn: f.statedOn }
      const amendment = f.amendment?.trim()
      if (amendment && /^\d{1,4}$/.test(amendment)) statement.amendment = amendment
      if (f.note?.trim()) statement.note = f.note.trim()
      next.fsp = statement
    } else delete next.fsp
  }
  const others = (plan.acquisition?.ids ?? []).filter((i) => i.block !== blockId)
  const ids = Object.keys(next).length > 1 ? [...others, next] : others
  return { ...plan, acquisition: { ...plan.acquisition, ids } }
}

/**
 * Records an event (requested, extended, received, partly received, refused, not held, withdrawn)
 * on the request for each gap through a channel: a letter covers several gaps, and one click
 * records the event on each. A request is kept for its gap even once the gap is answered.
 */
export function recordRequestEvent(
  plan: Plan,
  channel: string,
  gaps: readonly { id: string; block: string; schedule: string }[],
  event: RequestEvent,
): Plan {
  if (!dayOf(event.date) || !gaps.length) return plan
  const clean: RequestEvent = { status: event.status, date: event.date }
  if (event.reference?.trim()) clean.reference = event.reference.trim()
  if (event.note?.trim()) clean.note = event.note.trim()
  let requests = [...(plan.acquisition?.requests ?? [])]
  for (const gap of gaps) {
    const at = requests.findIndex((r) => r.gap === gap.id && r.channel === channel)
    if (at >= 0) requests[at] = { ...requests[at], events: [...requests[at].events, clean] }
    else requests = [...requests, { gap: gap.id, channel, block: gap.block, schedule: gap.schedule, events: [clean] }]
  }
  return { ...plan, acquisition: { ...plan.acquisition, requests } }
}

/**
 * Records the reviewer's state of one step of a plan's measure on a block, replacing the last; the
 * state "not yet checked" with no note removes the record. It is the reviewer's record: nothing reads
 * it but the panel and the exports.
 */
export function setFspCardRecord(plan: Plan, record: Omit<FspCardRecord, 'on'> & { on: string }): Plan {
  if (!plan.blocks.some((b) => b.id === record.block) || !dayOf(record.on)) return plan
  const key = fspCardKey(record)
  const others = (plan.acquisition?.cards ?? []).filter((r) => fspCardKey(r) !== key)
  const note = record.note?.trim()
  const received =
    record.received && plan.acquisition?.received?.some((r) => r.id === record.received && r.block === record.block)
      ? record.received
      : undefined
  const keep = record.state !== 'open' || note || received
  const kept: FspCardRecord = {
    block: record.block,
    fspId: record.fspId,
    amendment: record.amendment,
    provision: record.provision,
    card: record.card,
    state: record.state,
    on: record.on,
    ...(note ? { note } : {}),
    ...(received ? { received } : {}),
  }
  return { ...plan, acquisition: { ...plan.acquisition, cards: keep ? [...others, kept] : others } }
}

/** Keeps a record that came back, as the reviewer's transcription; its values feed nothing until used. */
export function addReceivedRecord(plan: Plan, record: Omit<ReceivedRecord, 'id'>): { plan: Plan; id: string } {
  if (!plan.blocks.some((b) => b.id === record.block) || !record.title.trim() || !dayOf(record.receivedOn))
    return { plan, id: '' }
  const id = nextReceivedId(plan)
  const kept: ReceivedRecord = {
    ...record,
    id,
    title: record.title.trim(),
    values: record.values
      .filter((v) => v.label.trim() && v.value.trim())
      .map((v, i) => ({ ...v, id: v.id || `value-${i + 1}`, label: v.label.trim(), value: v.value.trim() })),
  }
  for (const key of ['documentDate', 'reference', 'severedNote', 'gaps'] as const)
    if (kept[key] === undefined || kept[key] === '' || (Array.isArray(kept[key]) && !kept[key]!.length))
      delete kept[key]
  return {
    plan: { ...plan, acquisition: { ...plan.acquisition, received: [...(plan.acquisition?.received ?? []), kept] } },
    id,
  }
}

/** Removes a received record. What its values already answered stays answered, with its evidence. */
export function removeReceivedRecord(plan: Plan, id: string): Plan {
  if (!plan.acquisition?.received?.some((r) => r.id === id)) return plan
  return {
    ...plan,
    acquisition: { ...plan.acquisition, received: plan.acquisition.received.filter((r) => r.id !== id) },
  }
}

/** Uses a received value as the answer to its fact (`acquire/received.ts`). */
export const applyReceivedAsFact = (
  plan: Plan,
  library: Pack[],
  record: string,
  value: string,
  today: string,
): UseResult => applyValueAsFact(plan, library, record, value, today)

/** Adds a received value to the evidence of an exception claimed on a rule. */
export const applyReceivedAsClaimEvidence = (
  plan: Plan,
  record: string,
  value: string,
  target: { crossing?: string; release: string; rule: string },
  today: string,
): UseResult => applyValueAsClaimEvidence(plan, record, value, target, today)

/** Adds a received value to its crossing's evidence, kind `received`. */
export const applyReceivedAsCrossingEvidence = (plan: Plan, record: string, value: string, today: string): UseResult =>
  applyValueAsCrossingEvidence(plan, record, value, today)

/**
 * Copies `record`'s stream answers into the crossings on the same stream that have none, each under
 * its own release with a note naming the crossing it came from. Never overwrites an answer.
 */
export function copyStreamAnswers(plan: Plan, key: string, library: Pack[]): Plan {
  const record = plan.crossings?.find((c) => c.key === key)
  const stream = record && sameStream(plan, record, library)
  if (!record || !stream) return plan
  const reviews = new Map<string, ReviewCase>()
  for (const answer of stream.answers)
    for (const other of answer.to) {
      const review = reviews.get(other.key) ?? other.review
      const theirs = packOf(review, library, answer.pack.id)!
      reviews.set(
        other.key,
        setFact(
          review,
          theirs,
          answer.fact,
          answer.value,
          `Copied from crossing ${record.label}, on the same mapped stream (blue line key ${stream.blueLineKey})`,
        ),
      )
    }
  if (!reviews.size) return plan
  return {
    ...plan,
    crossings: plan.crossings!.map((c) => (reviews.has(c.key) ? { ...c, review: reviews.get(c.key)! } : c)),
  }
}

/** Preserve the review against the exact shape, harvest year and landscape studied. */
export function saveHistory(plan: Plan, entry: HistoryEntry, remove = false): Plan {
  if (!historyCurrent(plan, entry)) return plan
  const other = (plan.history ?? []).filter(
    (r) =>
      r.block !== entry.block ||
      r.schedule !== entry.schedule ||
      r.phase !== entry.phase ||
      r.context !== entry.context,
  )
  return { ...plan, history: remove ? other : [...other, entry] }
}
