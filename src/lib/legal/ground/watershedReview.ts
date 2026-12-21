import catalogue from '../../../../packages/legal-rules/catalogue/sources.json'
import { fswRegister, orders, sourceOf, watershedChecks } from '@/lib/legal/watershedOrders'
import {
  horseflyMatch,
  horseflySource,
  horseflyNote,
  horseflyProvision,
  horseflyNotice,
  horseflyOrder,
} from '../horsefly'
import { bivouacGazette, bivouacPlan } from '../watershedOrders'
import { planReadings, type PermitContext, type PlanGate } from './watershedPlans'
import { SLIVER_HA, groundReadServes, type GroundFeature, type GroundRead } from './groundRecord'

export interface WatershedReview {
  title: string
  limits: string[]
  reminders: string[]
  url: string
  gate?: PlanGate
  documentedEca?: { scope: string; maximum: number }
  links?: { label: string; url: string }[]
  citation?: { sourceId: string; sourceTitle: string; sourceUrl: string; provision: string }
}

const field = (f: GroundFeature, label: string) => f.identifiers.find((i) => i.label === label)?.value.trim()
const reading = (title: string, url: string, ...reminders: string[]): WatershedReview => ({
  title,
  url,
  limits: [],
  reminders,
})

/** Use only positive polygon overlaps from a complete instrument read on the reviewed ground.
 * These are pointers to records to check. They never supply a case answer or a numeric measurement. */
export function watershedRows(read: GroundRead, date: string, context?: PermitContext): WatershedReview[] {
  if (!groundReadServes(read, date)) return []
  const hits = (id: string) =>
    read.instruments
      .find((r) => r.instrument === id && r.status === 'read')
      ?.features.filter((f) => f.overlapHa >= SLIVER_HA && (!f.effective || f.effective <= date)) ?? []
  const notes: WatershedReview[] = []
  for (const feature of hits('fisheries-sensitive-watershed')) {
    const tag = field(feature, 'FSW')?.toUpperCase()
    const raw = field(feature, 'Unit')
    const unit = raw ? Number(raw) : undefined
    const o = orders.find((o) => tag === 'F-7-' + o.id)
    const title = [tag, o?.name || feature.name, raw ? 'Unit ' + raw : '', feature.overlapHa.toFixed(2) + ' ha overlap']
      .filter(Boolean)
      .join(' · ')
    const forestry = feature.details.some((d) => /^Legislation:\s*FRPA$/i.test(d.trim()))
    if (tag === 'F-5-001' && forestry) {
      const source = horseflySource
      if (!source.effectiveOn || date < source.effectiveOn) continue
      const local = feature.details.find((d) => d.startsWith('Local name: '))?.slice(12)
      const basin = horseflyMatch(raw, local)
      const row = reading(
        title,
        source.url,
        'Check terrain and sediment, road stability and crossings, fish passage, active fluvial units, livestock barriers and snow-sensitive runoff timing (objectives 1–7 and 9).',
      )
      row.citation = {
        sourceId: source.id,
        sourceTitle: source.title,
        sourceUrl: source.url,
        provision: horseflyProvision,
      }
      row.links = [{ label: 'Table 2.0', url: horseflyOrder }]
      if (basin) {
        row.title = 'F-5-001 · ' + basin.name + ' · Unit ' + raw + ' · ' + feature.overlapHa.toFixed(2) + ' ha overlap'
        if (basin.limit === null)
          row.reminders.push('No whole-watershed maximum. Check each overlapping basin and sub-basin.')
        else {
          row.documentedEca = { scope: 'Unit ' + raw + ' · forest land across all holders', maximum: basin.limit }
          row.limits.push('Unit ' + raw + ' ≤ ' + basin.limit + '%')
          row.reminders.push(horseflyNotice)
          const note = horseflyNote(basin.ref)
          if (note) row.reminders.push(note)
        }
      } else row.reminders.push('Check both unit ID and local name against the map before comparing.')
      notes.push(row)
      continue
    }
    if (!o || !forestry) {
      notes.push(
        reading(
          title,
          fswRegister,
          'Confirm the forestry designation and obtain the signed order, unit map and applicable plan. No verified comparison for this record.',
        ),
      )
      continue
    }
    const source = sourceOf(o)
    if (!source.effectiveOn || date < source.effectiveOn) continue
    if (o.count ? unit === undefined || !/^([1-9]\d*)$/.test(raw!) || unit > o.count : unit !== undefined) {
      notes.push(
        reading(
          title,
          source.url,
          'Resolve the missing or unexpected unit against the legal map before using the schedule.',
        ),
      )
      continue
    }
    const checks = watershedChecks(o, unit)
    if (!checks.limits.length && !o.conflict)
      checks.reminders.unshift('No separate ECA figure listed for this unit. Verify all affected areas and plan terms.')
    notes.push({
      title,
      ...checks,
      ...(o.conflict
        ? {
            documentedEca: o.group
              ? { scope: 'Units ' + o.group[0].join(', ') + ' combined', maximum: o.group[1] }
              : undefined,
            links: [
              { label: 'Gazette', url: bivouacGazette },
              { label: 'BCTS review copy', url: bivouacPlan },
            ],
          }
        : {}),
      url: source.url,
      citation: { sourceId: o.sourceId, sourceTitle: source.title, sourceUrl: source.url, provision: o.provision },
    })
  }
  // This provincial objective uses Map 4. Federal critical habitat is a different layer.
  for (const f of hits('legal-objective')) {
    if (field(f, 'Plan') !== 'Cariboo Chilcotin Land Use Plan' || f.name !== 'Critical Habitat for Fish') continue
    const source = catalogue.sources.find((s) => s.id === 'bc.cclup.fish.2010')!
    notes.push({
      title: 'Critical habitat for fish · ' + f.id + ' · ' + f.overlapHa.toFixed(2) + ' ha overlap',
      limits: [],
      url: source.url,
      citation: {
        sourceId: source.id,
        sourceTitle: source.title,
        sourceUrl: source.url,
        provision: 'Objectives 12 and 13',
      },
      reminders: [
        'Check Map 4 and exclude mapped habitat from harvest. Verify the current order and plan before fixing the boundary.',
        'Objective 13 covers essential insect control to avert severe landscape damage in a unit classified for suppression of that pest, or road and fence construction with no practicable alternative location. Document the basis for any exception.',
      ],
    })
  }
  const community = hits('community-watershed')
  if (community.length)
    notes.push(
      reading(
        'Community water supply · ' + community.map((f) => f.name).join(', '),
        'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004',
        'Review intakes, source protection, roads and drainage under FPPR ss. 59–63 and 84. Verify the current watershed assessment and plan separately.',
      ),
    )
  return [...notes, ...planReadings(read, date, hits, context)]
}
