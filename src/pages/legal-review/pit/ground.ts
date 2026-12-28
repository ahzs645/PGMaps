import { LAYER_DATING_LABELS } from '@/lib/legal/groundAsOf'
import type { GroundFeature, GroundRead } from '@/lib/legal/ground/groundRecord'
import {
  GROUND_CATALOGUE,
  groundInstrument,
  groundLayer,
  type GroundCatalogue,
  type GroundLayer,
} from '@/lib/legal/groundInstruments'
import { pitRoadLayer } from './accessRoadLayer'
import { minePermitLayers } from './miningLayers'

export const municipalities: GroundLayer = {
  id: 'municipalities',
  title: 'Legally defined municipal boundaries',
  typeName: 'pub:WHSE_LEGAL_ADMIN_BOUNDARIES.ABMS_MUNICIPALITIES_SP',
  geometryField: 'SHAPE',
  key: 'LGL_ADMIN_AREA_ID',
  catalogue: 'https://catalogue.data.gov.bc.ca/dataset/e3c3c580-996a-4668-8bc5-6aa7c7dc4932',
  fields: ['LGL_ADMIN_AREA_ID', 'ADMIN_AREA_NAME'],
  geometry: 'area',
  feature: {
    id: { label: 'Administrative area', fields: ['LGL_ADMIN_AREA_ID'], fallback: 'LGL_ADMIN_AREA_ID' },
    name: ['ADMIN_AREA_NAME'],
    details: [],
    identifiers: [{ label: 'Area ID', field: 'LGL_ADMIN_AREA_ID' }],
  },
  date: null,
  context: 'Identifies the municipality whose current zoning records should be checked.',
}

const streams: GroundLayer = {
  id: 'fwa-streams',
  title: 'Freshwater Atlas stream network',
  typeName: 'pub:WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP',
  geometryField: 'GEOMETRY',
  key: 'LINEAR_FEATURE_ID',
  catalogue: 'https://catalogue.data.gov.bc.ca/dataset/92344413-8035-4c08-b996-65a9b3f62fca',
  fields: ['LINEAR_FEATURE_ID', 'GNIS_NAME', 'BLUE_LINE_KEY', 'STREAM_ORDER'],
  geometry: 'line',
  // The existing crossings review also searches for streams within 50 m of roads.
  near: {
    metres: 50,
    why: 'Show nearby mapped streams for field verification. This search distance is independent of legal setbacks.',
  },
  feature: {
    id: { label: 'Stream segment', fields: ['LINEAR_FEATURE_ID'], fallback: 'LINEAR_FEATURE_ID' },
    name: ['GNIS_NAME'],
    details: [
      { label: 'Blue line key', field: 'BLUE_LINE_KEY' },
      { label: 'Stream order', field: 'STREAM_ORDER' },
    ],
    identifiers: [{ label: 'FWA segment', field: 'LINEAR_FEATURE_ID' }],
  },
  date: null,
  context: 'Check mapped watercourses and field conditions along each disturbance footprint.',
}

const additionalLayers: GroundLayer[] = [
  municipalities,
  {
    ...groundLayer('tantalis')!,
    context: 'Locate Crown land files and check the actual grant, terms and dates with the registry.',
  },
  groundLayer('alr')!,
  streams,
  pitRoadLayer,
  ...minePermitLayers,
]

export const pitCatalogue: GroundCatalogue = {
  ...GROUND_CATALOGUE,
  version: `pit-2/${GROUND_CATALOGUE.version}`,
  layers: [
    { ...groundLayer('private')!, context: 'Parcel boundaries for title searches' },
    groundLayer('mineral-tenure')!,
    ...additionalLayers,
  ],
  instruments: [groundInstrument('mineral-placer-tenure')!, groundInstrument('alr')!],
}

function featureMeasure(feature: GroundFeature, layer: GroundLayer): string {
  if (layer.geometry === 'area') return `${Math.round(feature.overlapHa * 10_000)} m²`
  const near = feature.near
  if (near?.insideM === undefined) return 'Length unrecorded'
  const length = (metres: number) => (metres > 0 && metres < 1 ? 'under 1 m' : `${Math.round(metres)} m`)
  const inside = `${length(near.insideM)} inside the footprint`
  return near.metres && near.nearM !== undefined
    ? `${inside} · ${length(near.nearM)} within ${near.metres} m including the footprint`
    : inside
}

export interface PitMapHit {
  id: string
  description: string
  boundary?: true
}

/** Keep boundary contacts in a separate group in both the screen and the printable report. */
export function pitHitGroups(hits: readonly PitMapHit[]) {
  return [
    { label: '', hits: hits.filter((hit) => !hit.boundary) },
    { label: 'Small boundary overlaps', hits: hits.filter((hit) => hit.boundary) },
  ].filter((group) => group.hits.length > 0)
}

/** Each added layer's measured records, even if the service returned only part of the result. */
export function pitGroundLayers(read?: GroundRead) {
  return additionalLayers.map((layer) => {
    const result = layer.context
      ? read?.context?.find((r) => r.layer === layer.id)
      : read?.instruments.find((r) => r.instrument === layer.id)
    const hits: PitMapHit[] = (result?.features ?? []).map((f) => ({
      id: f.id,
      description: [f.name, featureMeasure(f, layer), ...f.details].join(' · '),
    }))
    for (const f of result?.slivers ?? [])
      hits.push({ id: f.id, boundary: true, description: `${f.name} · boundary overlap ${f.overlapM2} m²` })
    const nearby = layer.near?.metres
    let status = 'Not checked'
    if (result?.status === 'failed') status = 'Lookup failed'
    else if (result?.status === 'truncated') status = 'Partial results'
    else if (result?.status === 'read') {
      if (nearby)
        status = hits.length ? 'Mapped streams inside or nearby' : `No mapped line inside or within ${nearby} m`
      else status = hits.length ? 'Mapped overlaps' : 'No mapped overlap'
    }
    const date = read?.asOf?.layers.find((l) => l.layer === layer.id)
    const message = [
      read && !result ? 'This saved read has no result for this layer. Check the footprint to fetch it.' : undefined,
      result?.message,
      date && LAYER_DATING_LABELS[date.dating],
    ]
      .filter(Boolean)
      .join(' ')
    return { title: layer.title, url: layer.catalogue, status, hits, message: message || undefined }
  })
}
