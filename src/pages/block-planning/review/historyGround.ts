/** Dated map evidence has its own lifetime. It never answers a legal question or replaces the ordinary block read. */
import { GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import { groundReadCurrent, groundReadServes, type GroundRead } from '../ground/record'
import type { Plan } from '../plan'
import { historyCurrent, type HistoryEntry } from './history'

export const evidenceLayers = [
  'private',
  'treaty-lands',
  'indian-reserves',
  'national-parks',
  'managed-licences',
  'tfl',
  'mineral-tenure',
]
export const historyCatalogue = {
  ...GROUND_CATALOGUE,
  layers: GROUND_CATALOGUE.layers.filter((layer) => evidenceLayers.includes(layer.id)),
  instruments: GROUND_CATALOGUE.instruments.filter((item) => evidenceLayers.includes(item.layer)),
}

export const matchesEvent = (event: HistoryEntry, read: GroundRead) =>
  read.block === event.block && read.schedule === event.schedule && groundReadServes(read, event.review.date)

/** Re-find the current event on completion. Keep any edits made during the request. */
export function saveHistoryGround(plan: Plan, event: HistoryEntry, read: GroundRead): Plan {
  if (!matchesEvent(event, read) || !historyCurrent(plan, event) || !groundReadCurrent(plan, read)) return plan
  const current = plan.history?.find(
    (e) =>
      e.block === event.block &&
      e.schedule === event.schedule &&
      e.context === event.context &&
      e.phase === event.phase &&
      e.review.date === event.review.date,
  )
  if (!current) return plan
  return { ...plan, history: plan.history?.map((e) => (e === current ? { ...e, ground: read } : e)) }
}
