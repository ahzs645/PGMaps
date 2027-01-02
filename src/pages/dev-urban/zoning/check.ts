/** The City's zoning limits for a drawn proposal. Loaded with the panel: the rules and their history are large. */
import { municipalFindingsReport } from '@ahzs645/legalkit/municipal'
import { encodeFindingsReport } from '@ahzs645/legalkit/rules'
import { evaluate, type Review } from '@/maps/bcassessment/bylaws/municipal/engine'
import { observation, type Catalogue, type Site } from '@/maps/bcassessment/bylaws/municipal/model'
import { baseZone, usesFor } from '@/maps/bcassessment/bylaws/municipal/zoning'
import { ZONING_EXHIBITS } from '@/maps/bcassessment/bylaws/zoningExhibits'
import { ZONING_AMENDMENTS } from '@/maps/bcassessment/bylaws/zoningHistory'
import type { Study } from '../types'
import { measure, type Portion } from './measure'

export { loadCatalogue } from '@/maps/bcassessment/bylaws/municipal/catalogue'
export { usesFor }
export const snapshot = observation.observed

const history = { exhibits: ZONING_EXHIBITS, amendments: ZONING_AMENDMENTS }

export interface ZoningInput {
  catalogue: Catalogue
  study: Study
  baseline: boolean
  code: string
  /** The study area's mapped part in this zone. Without one the zone is a what-if over the whole area. */
  portion: Portion | null
  /** How many zones the study area holds. */
  zones: number
  use: string
  units: number | null
}

export type Outcome = 'within' | 'outside' | 'check' | 'missing'
export interface LimitRow {
  id: string
  label: string
  detail: string
  outcome: Outcome
  clause: string
  href: string
}

const outcomes: Partial<Record<string, Outcome>> = { within: 'within', outside: 'outside', missing: 'missing' }
/** Dimensions a footprint and a height can answer. Yards, parking and the rest need a survey and a plan. */
const measured = ['height', 'storeys', 'coverage', 'far', 'gross', 'density']
const fieldOf = (id: string) => id.split('.').at(-2) ?? ''

export function checkZoning(input: ZoningInput) {
  const { catalogue, study, baseline, code, portion, zones, use, units } = input
  const size = measure(baseline ? study.baseline : study.proposed, study, portion)
  const site: Site = {
    pid: null,
    address: '',
    outsideCity: false,
    parcelArea: size.areaM2,
    notes: [
      'The study area drawn in Urban studio stands in for the lot. It is not a legal parcel or a survey.',
      ...(portion && zones > 1 ? [`The study area holds ${zones} zones. This review covers its part in ${code}.`] : []),
      ...(size.estimatedFloors ? ['Storeys without a recorded count are estimated from height.'] : []),
    ],
    overlays: [
      {
        id: 'zoning',
        status: portion ? 'mapped' : 'review',
        squareMetres: size.areaM2,
        labels: [{ name: code, squareMetres: size.areaM2 }],
        notes: portion ? [] : [`${code} was chosen by hand. The City's map may show another zone.`],
      },
    ],
  }
  const review = (numbers: Record<string, number>) =>
    evaluate(
      catalogue,
      site,
      {
        date: observation.observed,
        work: ['principal'],
        use,
        // Density needs both. The area stays out otherwise: nobody has confirmed it as a lot.
        numbers: units === null ? numbers : { ...numbers, units, area: size.areaM2 },
      },
      history,
    )
  const limitsOf = (result: Review) =>
    result.findings.filter(({ id }) => id.startsWith(code + '.principal.') && measured.includes(fieldOf(id)))
  const settled = ({ status, conditionalStatus }: Review['findings'][number]) => conditionalStatus ?? status

  let result = review(size.numbers)
  // A building with no height could still be over. Only "outside" stands when some are unknown.
  const open = size.partial.filter((field) =>
    limitsOf(result).some((finding) => fieldOf(finding.id) === field && settled(finding) !== 'outside'),
  )
  if (open.length)
    result = review(Object.fromEntries(Object.entries(size.numbers).filter(([key]) => !open.includes(key as never))))

  const source = catalogue.sources['7850'].url
  const limits = limitsOf(result).map(
    (finding): LimitRow => ({
      id: finding.id,
      label: finding.title.split(' · ').at(-1)!,
      // The badge already says what is not measured.
      detail: finding.detail.replace(/^Enter measurement · m/, 'M'),
      outcome: outcomes[settled(finding)] ?? 'check',
      clause: '§ ' + finding.clause,
      href: `${source}#page=${finding.page}`,
    }),
  )
  const heights = (catalogue.zones[baseZone(code)]?.limits ?? []).filter(
    ({ field, scope, op, conditional }) => field === 'height' && scope === 'principal' && op === 'max' && !conditional,
  )
  const tallest = heights.length ? Math.max(...heights.map(({ value }) => value)) : Infinity
  return {
    review: result,
    limits,
    /** Whether the chosen use is in the zone's list, with its clause. */
    use: result.findings.find(({ id }) => id === code + '.use'),
    others: result.findings.length - limits.length,
    over: size.buildings
      .filter(({ heightM }) => heightM !== null && heightM > tallest)
      .sort((a, b) => b.heightM! - a.heightM!),
    /** The findings as the file the contract review page opens. */
    file: () => encodeFindingsReport(municipalFindingsReport(result, 'City of Prince George, BC')),
    ...size,
  }
}
export type ZoningResult = ReturnType<typeof checkZoning>
