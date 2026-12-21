import catalogue from '../../../../packages/legal-rules/catalogue/sources.json'
import { fswRegister, orders, sourceOf, watershedChecks } from '@/lib/legal/watershedOrders'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import type { Plan } from '../plan'
import { groundReadCurrent, groundReadServes, type GroundFeature, type GroundRead } from './record'

export interface WatershedReview {
  title: string
  limits: string[]
  reminders: string[]
  url: string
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
export function watershedReview(plan: Plan, read: GroundRead): WatershedReview[] {
  const date = plan.reviews[read.block]?.date ?? profile.assessmentDate
  if (!groundReadCurrent(plan, read) || !groundReadServes(read, date)) return []
  const hits = (id: string) =>
    read.instruments
      .find((r) => r.instrument === id && r.status === 'read')
      ?.features.filter((f) => f.overlapHa > 0 && (!f.effective || f.effective <= date)) ?? []
  const notes: WatershedReview[] = []
  for (const feature of hits('fisheries-sensitive-watershed')) {
    const tag = field(feature, 'FSW')?.toUpperCase()
    const raw = field(feature, 'Unit')
    const unit = raw ? Number(raw) : undefined
    const o = orders.find((o) => tag === 'F-7-' + o.id)
    const title = [tag, o?.name || feature.name, raw ? 'Unit ' + raw : '', feature.overlapHa.toFixed(2) + ' ha overlap']
      .filter(Boolean)
      .join(' · ')
    if (!o || !feature.details.some((d) => /^Legislation:\s*FRPA$/i.test(d.trim()))) {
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
  const units = hits('fsp-forest-development-unit')
  for (const id of ['828', '24']) {
    const matches = units.filter((f) => field(f, 'FSP') === id)
    if (!matches.length) continue
    const mapped = [
      ...new Set(
        matches.map(
          (f) => 'FDU ' + (field(f, 'FDU') || 'unknown') + ', amendment ' + (field(f, 'Amendment') || 'unknown'),
        ),
      ),
    ].join(' · ')
    const heading = 'BCTS FSP ' + id + ' · ' + mapped
    const verify =
      'Mapped plan only. Confirm holder, operative amendment, dates and map before relying on this published example.'
    if (id === '828') {
      notes.push(
        reading(
          heading,
          'https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/cariboo-chilcotin/bcts_cariboo-chilcotin_fsp_828_final.pdf',
          verify,
          '§5.5 · Locate the block and roads on Appendix H. For Cariboo, Cottonwood and Horsefly key watershed reporting units outside F-5-001, ECA ≥25% triggers a qualified registered professional’s hydrological assessment before authorization or activity. Align site plans with its recommendations. This threshold triggers review and does not set a harvest cap.',
          '§5.6 · Check mapped critical fish habitat for harvest exclusions and permitted exceptions.',
          '§5.9 · For Horsefly F-5-001 verify the signed Table 2 limits, all holders’ cumulative ECA, terrain, crossings, riparian terms and exceptions.',
          ...(community.length
            ? [
                '§5.10 · If the community watershed assessment is absent or over five years old, check the requirement for a qualified professional’s assessment before ADV declaration. Confirm scope and follow recommendations.',
              ]
            : []),
        ),
      )
    } else {
      notes.push(
        reading(
          heading,
          'https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/prince-george/pg_fsp_24_amd_26_fdu2.pdf#page=49',
          verify,
          'Amendment 26 · Check annual ECA monitoring and existing riparian disturbance where specified. For Seebach FDU 2 retrieve the adopted Canfor strategy (§5.15). Reconcile comparator wording with the signed order.',
        ),
      )
    }
  }
  return notes
}
