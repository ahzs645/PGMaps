import type { Polygon } from 'geojson'
import { emptyReviewCase } from '@/lib/legal/review/reviewCase'
import { LAYER_DATING_LABELS } from '@/lib/legal/groundAsOf'
import { groundLayer } from '@/lib/legal/groundInstruments'
import type { Pack } from '../../../packages/legal-rules/src/contract'
import { addCase, updateCase, caseGroundKey, caseGroundState, type LegalCase, type ReviewFile } from './reviewFile'

import { zoningChecks } from './pit/zoning'
import { miningChecks } from './pit/mining'
import { accessChecks } from './pit/access'
import { environmentChecks } from './pit/environment'
import { federalAssessmentChecks } from './pit/federalAssessment'
import { siteHistoryCheck } from './pit/siteHistory'
import { pitGroundLayers, type PitMapHit } from './pit/ground'
import { surfaceOwnership } from './pit/ownership'
import { PIT_CHECK_VERSION, PIT_SOURCE_REVIEW_DATE, type PitCheckContext } from './pit/types'

export { pitCatalogue } from './pit/ground'

export const pitRecordSources = [
  { label: 'LTSA title and plan searches', url: 'https://ltsa.ca/property-owners/how-can-i/search-for-a-title/' },
  { label: 'GATOR Crown land registry', url: 'https://a100.gov.bc.ca/pub/gator/' },
  {
    label: 'BC Mineral Titles Online',
    url: 'https://www2.gov.bc.ca/gov/content/industry/mineral-exploration-mining/mineral-titles/mineral-placer-titles/mineraltitlesonline',
  },
]

/** The day in British Columbia (`YYYY-MM-DD`, Pacific time) at `millis`. */
export const bcDayOf = (millis: number) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Vancouver',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(millis))
export const bcReviewDay = () => bcDayOf(Date.now())

export type PitPart = 'pit' | 'access'
export const pitNames = { pit: 'Gravel pit', access: 'Access road' } as const

// Illustrative disturbance footprints near Wells, BC. The road polygon includes its clearing width.
export const pitFootprints: Record<PitPart, Polygon> = {
  pit: {
    type: 'Polygon',
    coordinates: [
      [
        [-121.5764, 53.1047],
        [-121.5754, 53.1047],
        [-121.5754, 53.1053],
        [-121.5764, 53.1053],
        [-121.5764, 53.1047],
      ],
    ],
  },
  access: {
    type: 'Polygon',
    coordinates: [
      [
        [-121.5754, 53.10485],
        [-121.5724, 53.10405],
        [-121.5724, 53.1042],
        [-121.5754, 53.105],
        [-121.5754, 53.10485],
      ],
    ],
  },
}
const parcels = groundLayer('private')!
const mineral = groundLayer('mineral-tenure')!
/** Preserves document keys used by the first release and scopes entered facts to the same geometry and date. */
export function pitEvidencePrefix(c: LegalCase) {
  return `${caseGroundKey(c)?.signature ?? 'no-footprint'}/${c.review.date}/`
}

export function pitEvidence(c: LegalCase) {
  const state = caseGroundState(c)
  const read = state.kind === 'current' ? state.read : undefined
  const parcelRead = read?.context?.find((r) => r.layer === parcels.id)
  const claimRead = read?.instruments.find((r) => r.instrument === 'mineral-placer-tenure')
  if (!c.pitPart) throw Error('A pit or access footprint is required.')
  const prefix = pitEvidencePrefix(c)
  const answers: Record<string, string> = Object.fromEntries(
    Object.entries(c.pitAnswers ?? {})
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => [key.slice(prefix.length), value]),
  )
  const context: PitCheckContext = { part: c.pitPart, date: c.review.date, answers, read }
  const ownership = surfaceOwnership(context, c.recordReferences?.[prefix + 'surface-status'])
  const checks = [
    ownership,
    ...miningChecks(context),
    ...zoningChecks(context),
    siteHistoryCheck(context),
    ...accessChecks(context),
    ...environmentChecks(context),
    ...federalAssessmentChecks(context),
  ]

  const records: { id: string; key: string; request: string; reference: string }[] = []
  function request(id: string, label: string) {
    const key = prefix + id
    if (!records.some((r) => r.key === key))
      records.push({ id, key, request: label, reference: c.recordReferences?.[key] ?? '' })
  }
  const layers = [
    { layer: parcels, result: parcelRead, kind: 'parcel' },
    { layer: mineral, result: claimRead, kind: 'tenure' },
  ].map(({ layer, result, kind }) => {
    const hits: PitMapHit[] = (result?.features ?? []).map((f) => ({
      id: f.id,
      description: [f.name, `${(f.overlapHa * 10000).toFixed(0)} m²`, ...f.details].join(' · '),
    }))
    for (const f of result?.slivers ?? [])
      hits.push({ id: f.id, boundary: true, description: `${f.name} · boundary overlap ${f.overlapM2} m²` })
    for (const f of hits) {
      if (kind === 'parcel')
        request('title/' + f.id, `Land title or Crown land status record and survey plan for ${f.id}`)
      else
        request('tenure/' + f.id, `Mineral Titles Online tenure extract and relevant surface-access terms for ${f.id}`)
    }
    const status = !result
      ? 'Not checked'
      : result.status === 'failed'
        ? 'Lookup incomplete'
        : result.status === 'truncated'
          ? 'Partial results'
          : hits.length
            ? 'Mapped overlaps'
            : 'No mapped overlap'
    const dating = read?.asOf?.layers.find((l) => l.layer === layer.id)
    const parcelCoverage =
      kind === 'parcel' && read && result && result.status !== 'failed'
        ? `Parcel fabric above the boundary-overlap threshold covers ${Math.min(read.footprintHa, result.coveredHa).toFixed(3)} of ${read.footprintHa.toFixed(3)} ha in this lookup.`
        : undefined
    const message = [result?.message, parcelCoverage, dating && LAYER_DATING_LABELS[dating.dating]]
      .filter(Boolean)
      .join(' ')
    return { title: layer.title, url: layer.catalogue, status, hits, message: message || undefined }
  })
  if (
    !parcelRead ||
    parcelRead.status !== 'read' ||
    !read ||
    parcelRead.coveredHa < read.footprintHa * 0.999999 ||
    !parcelRead.features.length
  )
    request('unmapped', 'Title or Crown land status search and survey plan for the unresolved footprint')
  if (!claimRead || claimRead.status !== 'read')
    request('claim-search', 'Mineral Titles Online search covering the whole footprint')
  request(
    'permission',
    c.pitPart === 'pit'
      ? 'Mines Act permit and approved pit plan, or the documented basis for an exemption'
      : 'Road access authorization and plan, including any easement, owner consent or Crown tenure covering the corridor',
  )
  for (const check of checks) if (check.record) request(check.record.id, check.record.request)
  const currentKeys = new Set(records.map((r) => r.key))
  const otherReferences = Object.entries(c.recordReferences ?? {})
    .filter(([key, value]) => key.startsWith(prefix) && !currentKeys.has(key) && value.trim())
    .map(([key, reference]) => ({ id: key.slice(prefix.length), reference }))
  return {
    otherReferences,
    layers: [...layers, ...pitGroundLayers(read)],
    checks,
    answers,
    checkVersion: PIT_CHECK_VERSION,
    sourceReviewDate: PIT_SOURCE_REVIEW_DATE,
    records,
    outstanding: records.filter((r) => !r.reference.trim()).length,
    readOn: read?.readOn,
    asOf: read?.asOf?.date,
    ownership: ownership.detail,
  }
}

/** Add the two example footprints atomically so each retains its own map and document evidence. */
export function addPitProject(file: ReviewFile, library: readonly Pack[], date: string) {
  let next = file
  const ids: string[] = []
  for (const part of ['pit', 'access'] as const) {
    const made = addCase(next, part === 'pit' ? 'block' : 'road', {
      name: pitNames[part],
      shape: pitFootprints[part],
      library,
      date,
    })
    next = updateCase(made.file, made.id, {
      pitPart: part,
      review: emptyReviewCase([], date),
      note: 'Illustrative proposal near Wells, BC. Check documents against the footprint and assessment date.',
    })
    ids.push(made.id)
  }
  return { file: next, id: ids[0] }
}
