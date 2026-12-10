import type { Polygon } from 'geojson'
import { groundLayer, groundInstrument, GROUND_CATALOGUE } from '@/lib/legal/groundInstruments'
import type { Pack } from '../../../packages/legal-rules/src/contract'
import { addCase, updateCase, caseGroundKey, caseGroundState, type LegalCase, type ReviewFile } from './reviewFile'

export const bcReviewDay = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Vancouver',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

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
export const pitCatalogue = {
  ...GROUND_CATALOGUE,
  // Read all parcel owner types as geographic context. A mapped classification cannot establish title.
  layers: [{ ...parcels, context: 'Parcel boundaries for title searches' }, mineral],
  instruments: [groundInstrument('mineral-placer-tenure')!],
}

export function pitEvidence(c: LegalCase) {
  const state = caseGroundState(c)
  const read = state.kind === 'current' ? state.read : undefined
  const parcelRead = read?.context?.find((r) => r.layer === parcels.id)
  const claimRead = read?.instruments.find((r) => r.instrument === 'mineral-placer-tenure')
  const prefix = `${caseGroundKey(c)?.signature}/${c.review.date}/`
  const records: { key: string; request: string; reference: string }[] = []
  function request(id: string, label: string) {
    const key = prefix + id
    if (!records.some((r) => r.key === key))
      records.push({ key, request: label, reference: c.recordReferences?.[key] ?? '' })
  }
  const layers = [
    { layer: parcels, result: parcelRead, kind: 'parcel' },
    { layer: mineral, result: claimRead, kind: 'tenure' },
  ].map(({ layer, result, kind }) => {
    const hits = (result?.features ?? []).map((f) => ({
      id: f.id,
      description: `${f.name} · ${(f.overlapHa * 10000).toFixed(0)} m²`,
    }))
    for (const f of result?.slivers ?? [])
      hits.push({ id: f.id, description: `${f.name} · boundary overlap ${f.overlapM2} m²` })
    for (const f of hits) {
      if (kind === 'parcel')
        request('title/' + f.id, `Land title or Crown land status record and survey plan for ${f.id}`)
      else
        request('tenure/' + f.id, `Mineral Titles Online tenure extract and relevant surface-access terms for ${f.id}`)
    }
    const status = !read
      ? 'Not checked'
      : !result || result.status === 'failed'
        ? 'Lookup incomplete'
        : result.status === 'truncated'
          ? 'Partial results'
          : hits.length
            ? 'Mapped overlaps'
            : 'No mapped overlap'
    return { title: layer.title, url: layer.catalogue, status, hits, message: result?.message }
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
  return {
    layers,
    records,
    outstanding: records.filter((r) => !r.reference.trim()).length,
    readOn: read?.readOn,
    ownership: 'Ownership requires title evidence. Map overlaps alone leave it open.',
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
      note: 'Illustrative proposal near Wells, BC. Check documents against the footprint and assessment date.',
    })
    ids.push(made.id)
  }
  return { file: next, id: ids[0] }
}
