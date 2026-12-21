import index828 from '../../../../packages/legal-rules/catalogue/fsp/bc.fsp.828.json'
import { bctsPlans } from '../../../../packages/legal-rules/acquire/channels.json'
import type { GroundFeature, GroundRead } from './groundRecord'
import type { WatershedReview } from './watershedReview'

export interface PermitContext {
  permitIssued?: string
  fsp?: { id: string; amendment?: string }
}
export interface PlanGate {
  plan: string
  amendment: string
  mappedUnit: string
  unit?: number
  date: string
  state: 'check-source' | 'reading'
  checks: ('key-unit' | 'community' | 'annual')[]
}
const approvedUnits =
  'https://openmaps.gov.bc.ca/geo/pub/wfs?' +
  new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: 'pub:WHSE_FOREST_TENURE.FSP_FDU_POLY_SPG',
    outputFormat: 'application/json',
    count: '400',
    CQL_FILTER: "FSP_ID IN (24,828) AND LIFE_CYCLE_STATUS_CODE='APPROVED'",
    propertyName:
      'FSP_ID,FDU_ID,FSP_AMENDMENT_NUMBER,LIFE_CYCLE_STATUS_CODE,PLAN_DECISION_DATE,AMENDMENT_APPROVAL_DATE,PLAN_START_DATE,PLAN_END_DATE',
  })
const plans = {
  '24': 'https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/prince-george/pg_fsp_24_amd26_ct_final_2024_01_24.pdf#page=30',
  '828':
    'https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/bc-timber-sales/environmental-stewardship-sustainability/forest-stewardship-plans/cariboo-chilcotin/bcts_cariboo-chilcotin_fsp_828_final.pdf',
}
const identifier = (f: GroundFeature, k: string) => f.identifiers.find((i) => i.label === k)?.value.trim()
function detail(f: GroundFeature, k: string) {
  return f.details
    .find((s) => s.startsWith(k + ': '))
    ?.slice(k.length + 2)
    .trim()
}
function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
}
function day(f: GroundFeature, k: string) {
  const value = /^(\d{4}-\d{2}-\d{2})(?:,|$)/.exec(detail(f, k) ?? '')?.[1]
  return value && validDate(value) ? value : undefined
}

// Only the mapped IDs for the checked texts. FSP 24's earlier numbering differs.
export function planUnit(id: string, amendment: string, fdu: string) {
  if (!/^[1-9]\d*$/.test(fdu)) return
  if (id === '828')
    return index828.units.find((u) => String(u.fduId) === fdu && u.amendments.some((n) => String(n) === amendment))
      ?.unit
  if (id !== '24') return
  const keys =
    amendment === '25'
      ? [22370, 22366, 22367, 22369, 22368, 22371]
      : ['26', '27'].includes(amendment)
        ? [25016, 25017, 25018, 25019, 25020, 25021]
        : []
  const index = keys.indexOf(Number(fdu))
  return index >= 0 ? index + 1 : undefined
}
type Hits = (id: string) => GroundFeature[]
export function planReadings(read: GroundRead, date: string, hits: Hits, context?: PermitContext): WatershedReview[] {
  const notes: WatershedReview[] = []
  const fsw = 'fisheries-sensitive-watershed'
  const fswHits = hits(fsw)
  const tags = fswHits
    .filter((f) => f.details.some((d) => /^Legislation:\s*FRPA$/i.test(d.trim())))
    .map((f) => identifier(f, 'FSW')?.toUpperCase())
  const permit = context?.permitIssued
  const mapped = hits('fsp-forest-development-unit')
  const complete = (id: string) => read.instruments.some((r) => r.instrument === id && r.status === 'read')
  const held = context?.fsp
  const unresolved = read.asOf?.layers.find((l) => l.layer === 'fsp-fdu')?.unmapped ?? []
  for (const f of mapped) {
    const id = identifier(f, 'FSP')
    if (id !== '828' && id !== '24') continue
    const amendment = identifier(f, 'Amendment') ?? ''
    const fdu = identifier(f, 'FDU') ?? ''
    const unit = planUnit(id, amendment, fdu)
    const gate: PlanGate = { plan: id, amendment, mappedUnit: fdu, unit, date, state: 'check-source', checks: [] }
    const title =
      'BCTS FSP ' +
      id +
      ' · amendment ' +
      (amendment || 'unknown') +
      ' · FDU ' +
      (unit ?? 'unknown') +
      ' (ID ' +
      (fdu || 'unknown') +
      ')'
    const reminders: string[] = []
    const url = bctsPlans.find((p) => String(p.fspId) === id)?.url ?? approvedUnits
    const row: WatershedReview = { title, limits: [], url, reminders, gate }
    notes.push(row)
    const start = day(f, 'Term starts'),
      end = day(f, 'Term ends'),
      approval = day(f, 'Amendment approved')
    if (detail(f, 'Status') === 'PREVIOUS' && !read.asOf) reminders.push('A previous amendment needs a dated map read.')
    if (held && (held.id !== id || held.amendment !== amendment))
      reminders.push('The recorded permit plan or amendment differs or is incomplete. Resolve it against the permit.')
    if (!unit) reminders.push('Check the FDU identifier and amendment in the provincial index.')
    if (
      !validDate(date) ||
      (permit && !validDate(permit)) ||
      !start ||
      !end ||
      !approval ||
      !['APPROVED', 'PREVIOUS'].includes(detail(f, 'Status') ?? '')
    )
      reminders.push('Missing term, approval or status evidence.')
    else if (
      date < start ||
      date > end ||
      approval > date ||
      (permit && (permit > date || permit < start || permit < approval || permit > end))
    )
      reminders.push(
        'The approval and term do not cover both dates. Check the permit-date text and any continuing obligations.',
      )
    if (
      unresolved.some((x) => x.startsWith('FSP ' + id + ':')) ||
      mapped.some((x) => identifier(x, 'FSP') === id && identifier(x, 'Amendment') !== amendment)
    )
      reminders.push('Reconcile missing or conflicting amendments before using plan terms.')
    if (id === '24' && (amendment !== '26' || date < '2025-03-14' || date >= '2025-04-28')) {
      if (amendment === '27')
        reminders.push(
          'Request the consolidated amendment 27, decision and replacement maps from BCTS Prince George. Confirm §5.1.3.4 and the adopted FDU 2 strategy. PGMaps has withheld amendment 26 wording.',
        )
      else
        reminders.push(
          'Only the historical amendment 26 watershed text was checked. Obtain the edition for the review date.',
        )
    }
    if (
      id === '828' &&
      (amendment !== '4' || date < '2025-06-01' || date > '2030-05-31' || (permit && permit < '2025-06-01'))
    )
      reminders.push(
        'Verify the edition. The amendment 4 extension letter covers 1 June 2025 through 31 May 2030. The layer starts earlier.',
      )
    if (reminders.length) {
      if (approval && end && detail(f, 'Status') === 'APPROVED') {
        reminders.unshift(
          'Provincial record · approved ' + approval + ' · term ends ' + end + '. Verify the plan text separately.',
        )
      }
      if (!read.asOf) row.links = [{ label: 'DataBC · current approved units (JSON)', url: approvedUnits }]
      continue
    }
    row.url = plans[id]
    gate.state = 'reading'
    reminders.push(
      held
        ? 'Matches the recorded plan and amendment. Verify the permit, holder and exceptions.'
        : 'Mapped candidate only. Verify the permit, holder and operative amendment.',
    )
    if (!complete(fsw))
      reminders.push('Obtain a complete fisheries-sensitive watershed read before checking spatial exclusions.')
    if (id === '24') {
      if (unit === 2 && tags.includes('F-7-001')) {
        reminders.push(
          'Seebach · retrieve the adopted FDU 2 strategy before applying its terms. Check the separate §5.15 reference against the adopted edition.',
        )
        row.links = [
          {
            label: 'FDU 2 reference',
            url: plans['24'].replace(
              'pg_fsp_24_amd26_ct_final_2024_01_24.pdf#page=30',
              'pg_fsp_24_amd_26_fdu2.pdf#page=49',
            ),
          },
        ]
      } else if (unit === 1 && tags.some((t) => /^F-7-0(05|19|2[0-3])$/.test(t ?? ''))) {
        reminders.push(
          '§5.1.3.4.2 · Check annual ECA calculations and the signed comparator. Include crossings and existing disturbance in the 10% riparian disturbance check. Obtain sediment plans and professional monitoring records for active crossings.',
        )
        gate.checks.push('annual')
      } else
        reminders.push(
          'No verified watershed strategy matched this unit and mapped tag. Review the plan maps and any adopted strategy.',
        )
      continue
    }
    const uncertain = fswHits.some(
      (x) => !identifier(x, 'FSW') || !x.details.some((d) => /^Legislation:\s*(FRPA|OGAA)$/i.test(d.trim())),
    )
    const horse = tags.includes('F-5-001')
    if (horse)
      reminders.push(
        '§5.9 · Horsefly. Check all holders’ cumulative ECA, unstable terrain, sediment, riparian terms and snow-zone assessments. Review Table 2.0. Verify the narrower order conditions for insect suppression or professional salvage assessment. Separate any area outside F-5-001 before using §5.5.',
      )
    else if (uncertain)
      reminders.push('Confirm the watershed designation before checking the Horsefly exclusion in §5.5.')
    else if (complete(fsw)) {
      reminders.push(
        '§5.5 · In an Appendix H reporting unit of the Cariboo, Cottonwood or Horsefly outside F-5-001, ECA ≥25% triggers hydrological assessment by a qualified resource professional before authorization or activity. Check the IWAP 2nd edition v2.1 standard and follow the recommendations in the site plan. This is an assessment trigger only.',
      )
      gate.checks.push('key-unit')
    }
    if (!complete('legal-objective'))
      reminders.push('Read the legal land use objectives for the §5.6 fish habitat check.')
    if (
      hits('legal-objective').some(
        (h) => identifier(h, 'Plan') === 'Cariboo Chilcotin Land Use Plan' && h.name === 'Critical Habitat for Fish',
      )
    )
      reminders.push(
        '§5.6 · Verify mapped critical fish habitat exclusions and each claimed exception against both Map 4 and the current order.',
      )
    if (!complete('community-watershed'))
      reminders.push('Read community watersheds and check licensed waterworks separately.')
    if (hits('community-watershed').length) {
      reminders.push(
        '§5.10 · An absent assessment or one over five years old requires assessment before ADV declaration. Check coverage of proposed work and follow recommendations.',
      )
      gate.checks.push('community')
    }
  }
  if (held && (held.id === '24' || held.id === '828') && !mapped.some((f) => identifier(f, 'FSP') === held.id))
    notes.push({
      title: 'Recorded FSP ' + held.id + ' · footprint confirmation required',
      limits: [],
      reminders: ['No complete matching unit read. Resolve the permit and unit map before applying any plan terms.'],
      url: plans[held.id],
    })
  return notes
}

/** Conditional arithmetic on a reviewer's documented inputs. Never updates a rule fact. */
export interface PlanInputs {
  reference?: string
  keyUnit?: string
  eca?: string
  assessment?: string
  monitor?: string
  riparian?: string
}
export function checkPlanInput(gate: PlanGate, input: PlanInputs): string[] {
  if (gate.state !== 'reading' || !input.reference?.trim()) return []
  const answers: string[] = []
  if (gate.checks.includes('key-unit')) {
    const percent = Number(input.eca)
    if (input.keyUnit?.trim() && input.eca?.trim() && Number.isFinite(percent) && percent >= 0 && percent <= 100) {
      answers.push(
        '§5.5 · ' +
          input.keyUnit.trim() +
          ' · ' +
          percent +
          '% ECA · ' +
          (percent >= 25
            ? 'assessment triggered before authorization or activity'
            : 'below the 25% assessment trigger'),
      )
    } else answers.push('§5.5 · Confirm the Appendix H reporting unit and its assessed ECA (0–100%).')
  }
  const valid = (value?: string) => !!value && validDate(value) && value <= gate.date
  if (gate.checks.includes('community')) {
    const a = input.assessment
    if (a === 'absent') answers.push('§5.10 · No assessment. Obtain one before ADV declaration.')
    else if (a && valid(a)) {
      const anniversary = String(Number(a.slice(0, 4)) + 5) + a.slice(4)
      answers.push(
        '§5.10 · Assessment ' +
          a +
          ' · ' +
          (gate.date > anniversary
            ? 'over five years old. Obtain a new assessment before ADV declaration.'
            : 'within five years. Verify the proposed activity was assessed.'),
      )
    } else answers.push('§5.10 · Confirm the date of a relevant assessment or record its absence.')
  }
  if (gate.checks.includes('annual')) {
    if (input.riparian?.trim()) {
      const percent = Number(input.riparian)
      answers.push(
        Number.isFinite(percent) && percent >= 0 && percent <= 100
          ? '§5.1.3.4.2.2 · ' +
              percent +
              '% disturbed · ' +
              (percent > 10 ? 'above 10%' : 'at or below 10%') +
              '. Verify the full stream length and crossing inventory.'
          : 'Confirm the disturbed riparian proportion (0–100%).',
      )
    }
    const m = input.monitor
    answers.push(
      valid(m)
        ? 'Monitoring dated ' +
            m +
            (m!.slice(0, 4) === gate.date.slice(0, 4)
              ? ' · review-year record supplied. Verify method and complete annual history.'
              : ' · request the review-year record and check the annual schedule.')
        : 'Confirm the most recent monitoring date.',
    )
  }
  return answers
}

// Use a documented cumulative percentage only. The calculator's polygon area may
// differ from the order's forest land or combined reporting area.
export function worksheetAnswers(row: WatershedReview, input: PlanInputs) {
  if (row.gate) return checkPlanInput(row.gate, input)
  if (!row.documentedEca || !input.reference?.trim()) return []
  const { scope, maximum } = row.documentedEca
  const value = Number(input.eca)
  if (!input.eca?.trim() || !Number.isFinite(value) || value < 0 || value > 100)
    return ['Enter documented cumulative ECA for ' + scope + ' (0–100%).']
  return [
    scope +
      ' · ' +
      value +
      '% ECA · ' +
      (value > maximum ? 'above' : value === maximum ? 'at' : 'below') +
      ' the ' +
      maximum +
      '% reference. Check other restrictions and exceptions separately.',
  ]
}
