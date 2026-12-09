import type { Shape } from '@/lib/geo/albersOverlay'
import { area, toAlbers, toLngLat } from '@/lib/geo/albersOverlay'
import { boundsOf, combineExtents, normalizePid, queryCityPolygons } from './cityLayers'
import { alignmentTolerance, AREA_EPSILON, checkCadastre, commercialServicingZone, measure } from './measure'
import { readParcelMapArea, type ParcelMapArea } from './parcelMap'
import { assessScheduleK, readScheduleK, type ScheduleKResult } from './scheduleK'
import {
  CITY_BOUNDARY,
  CITY_CADASTRE,
  DELETED_ZONING_SCHEDULE_G,
  GISCOME_REZONING,
  OVERLAYS,
  ZONING_SOURCE,
  zoneProvision,
  type BylawLink,
} from './sources'
import { checkUtilityEvidence, type UtilityEvidence } from './utilityEvidence'

export interface ParcelInput {
  geometry: Shape
  pid: string | null
}

export interface OverlayResult {
  id: string
  status: 'mapped' | 'review' | 'no-overlap' | 'unavailable'
  squareMetres: number | null
  labels: { name: string; squareMetres: number }[]
  geometry: Shape | null
  notes: string[]
  links?: BylawLink[]
}
export interface ParcelScreen {
  parcelArea: number
  outsideCity: boolean
  notes: string[]
  overlays: OverlayResult[]
  cityFootprint?: Shape | null
  scheduleK?: { assessment: ScheduleKResult; city: ScheduleKResult | null } | null
  utilityEvidence?: UtilityEvidence
  parcelMapArea?: ParcelMapArea
}

const unavailable = (id: string, reason: string): OverlayResult => ({
  id,
  status: 'unavailable',
  squareMetres: null,
  labels: [],
  geometry: null,
  notes: [reason],
})

const SERVICING_DESIGNATIONS = new Set([
  'Highway Commercial',
  'Civic and Institutional',
  'Neighbourhood Centres and Corridors',
])

export async function screenParcel(input: ParcelInput, signal: AbortSignal): Promise<ParcelScreen> {
  const query = { extent: boundsOf(input.geometry) }
  const parcel = toAlbers(input.geometry)
  const parcelArea = area(parcel)
  if (parcelArea <= AREA_EPSILON) throw new Error('The parcel geometry has no measurable area.')
  const notes: string[] = []
  const threshold = alignmentTolerance(parcelArea)
  const pid = normalizePid(input.pid)

  try {
    const city = await queryCityPolygons(CITY_BOUNDARY, [], signal, query)
    const measured = measure(parcel, city)
    if (measured.squareMetres <= AREA_EPSILON && !measured.contacts) {
      return { parcelArea, outsideCity: true, notes, overlays: [] }
    }
    if (parcelArea - measured.squareMetres > threshold) {
      notes.push('This assessment footprint reaches the municipal boundary. Confirm which part lies within the City.')
    }
  } catch {
    notes.push('Municipal boundary data is unavailable. City jurisdiction needs review.')
  }

  const cadastre = pid
    ? queryCityPolygons(CITY_CADASTRE, ['Zoning'], signal, { pid }).catch(() => null)
    : Promise.resolve(null)
  const parcelMap = pid
    ? readParcelMapArea(pid, signal).catch((): ParcelMapArea => ({ status: 'unavailable' }))
    : Promise.resolve(undefined)
  const zoningFeatures = cadastre.then((features) => {
    const extent = (features ?? []).reduce(
      (bounds, feature) => combineExtents(bounds, boundsOf(feature.geometry)),
      query.extent,
    )
    return queryCityPolygons(ZONING_SOURCE.service, [ZONING_SOURCE.field], signal, { extent })
  })
  const scheduleK = readScheduleK(signal).catch(() => null)
  const overlays = await Promise.all(
    OVERLAYS.map(async (source): Promise<OverlayResult> => {
      try {
        const features =
          source.id === ZONING_SOURCE.id
            ? await zoningFeatures
            : await queryCityPolygons(source.service, source.field ? [source.field] : [], signal, query)
        const result = measure(parcel, features, source.field)
        const positive = result.squareMetres > AREA_EPSILON
        const warnings: string[] = []
        const historicGiscomeParcel = source.id === ZONING_SOURCE.id && pid === '009887288'
        const deletedSchedule =
          source.id === ZONING_SOURCE.id && (historicGiscomeParcel || result.labels.some(({ name }) => name === 'Z16'))
        if (deletedSchedule)
          warnings.push(
            'Zoning § 1.5.1 still lists Schedule G. The consolidation marks that map deleted by Bylaw 9443.',
          )
        if (historicGiscomeParcel) warnings.push('Bylaw 9546 later rezoned this parcel from Z16 to M2.')
        if (source.id === ZONING_SOURCE.id && result.labels.some(({ name }) => !zoneProvision(name))) {
          warnings.push('A mapped zone code has no verified section link in the cited consolidation.')
        }
        if (source.review && positive) warnings.push(source.review)
        if (result.contacts && !positive)
          warnings.push('The mapped boundary touches this footprint without measurable area.')
        if (positive && result.squareMetres <= threshold && !source.designation) {
          warnings.push('Only a small area intersects. Check the boundary and the intended work footprint.')
        }
        if (source.designation) {
          if (result.labels.length > 1) warnings.push('Multiple mapped designations intersect this parcel.')
          if (parcelArea - result.squareMetres > threshold || (positive && !result.labels.length)) {
            warnings.push('The designation layer leaves part or all of the parcel unclassified.')
          }
        }
        return {
          ...result,
          id: source.id,
          status: warnings.length ? 'review' : positive ? 'mapped' : 'no-overlap',
          notes: warnings,
          links: deletedSchedule
            ? [DELETED_ZONING_SCHEDULE_G, ...(historicGiscomeParcel ? [GISCOME_REZONING] : [])]
            : undefined,
        }
      } catch {
        return unavailable(source.id, 'The City layer could not be loaded or measured. This overlay needs review.')
      }
    }),
  )

  const cityParcels = await cadastre
  let cityGeometry: ReturnType<typeof toAlbers> | null = null
  let cityFootprint: Shape | null = null
  if (!pid) {
    notes.push('This assessment record has no usable PID for a City cadastre comparison.')
  } else if (!cityParcels) {
    notes.push('The City cadastre comparison is unavailable.')
  } else if (!cityParcels.length) {
    notes.push('The assessment PID has no match in the City cadastre.')
  } else {
    try {
      const { differentArea, cityZones, city } = checkCadastre(parcel, cityParcels)
      if (city) {
        cityFootprint = toLngLat(city)
        // Use the City footprint for service evidence only when the PID resolves to one record.
        if (cityParcels.length === 1) cityGeometry = city
      }
      if (differentArea > threshold) {
        const rounded = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 }).format(differentArea)
        notes.push(`The same PID has a different outline in the City cadastre (${rounded} m² of non-shared area).`)
      }
      const zoning = overlays.find(({ id }) => id === ZONING_SOURCE.id)
      if (city && zoning && zoning.status !== 'unavailable') {
        const citySchedule = measure(city, await zoningFeatures, ZONING_SOURCE.field)
        const cityCodes = materialCodes(citySchedule.labels, alignmentTolerance(area(city)))
        const assessmentCodes = materialCodes(zoning.labels, threshold)
        if (cityCodes.length && materiallyDifferent(cityCodes, assessmentCodes)) {
          zoning.status = 'review'
          zoning.notes.push(
            `The assessment and City footprints reach different Schedule A zones. City footprint · ${cityCodes.join(', ')}.`,
          )
        }
        if (cityCodes.length && cityZones.length && materiallyDifferent(cityCodes, cityZones)) {
          zoning.status = 'review'
          zoning.notes.push(
            `On the same City footprint, Schedule A shows ${cityCodes.join(', ')} and the cadastre zoning field lists ${cityZones.join(', ')}.`,
          )
        }
      }
    } catch {
      notes.push('The matching City cadastre geometry could not be compared.')
    }
  }

  const servicing = overlays.find(({ id }) => id === 'servicing')
  const planning = overlays.find(({ id }) => id === 'ocp-land-use')
  const zoning = overlays.find(({ id }) => id === 'zoning')
  if (servicing && servicing.status !== 'unavailable') {
    const ocpMatches = planning?.labels.filter(({ name }) => SERVICING_DESIGNATIONS.has(name)).map(({ name }) => name)
    const zoningMatches = zoning?.labels.filter(({ name }) => commercialServicingZone(name)).map(({ name }) => name)
    if (ocpMatches?.length) servicing.notes.push(`§ 7.1.2 mapped OCP matches · ${ocpMatches.join(', ')}.`)
    if (zoningMatches?.length)
      servicing.notes.push(`§ 7.1.3 mapped commercial zone matches · ${zoningMatches.join(', ')}.`)
    if (planning?.status === 'unavailable' || zoning?.status === 'unavailable') {
      servicing.notes.push('An input layer for the servicing overrides is unavailable.')
    }
    if (servicing.notes.length) servicing.status = 'review'
  }

  const [published, utilityEvidence, parcelMapArea] = await Promise.all([
    scheduleK
      .then((features) => {
        if (!features) return null
        const assessment = assessScheduleK(parcel, query.extent, parcelArea, features)
        const city =
          cityGeometry && cityFootprint
            ? assessScheduleK(cityGeometry, boundsOf(cityFootprint), area(cityGeometry), features)
            : null
        return { assessment, city }
      })
      .catch(() => null),
    checkUtilityEvidence(
      cityGeometry ?? parcel,
      cityGeometry && cityFootprint ? boundsOf(cityFootprint) : query.extent,
      cityGeometry ? 'city' : 'assessment',
      signal,
    ),
    parcelMap,
  ])
  return {
    parcelArea,
    outsideCity: false,
    notes,
    overlays,
    cityFootprint,
    scheduleK: published,
    utilityEvidence,
    parcelMapArea,
  }
}

function materialCodes(labels: OverlayResult['labels'], threshold: number): string[] {
  return labels.filter((label) => label.squareMetres > threshold).map(({ name }) => name)
}

function materiallyDifferent(a: string[], b: string[]): boolean {
  const normalizedA = new Set(a.map((label) => label.toUpperCase()))
  const normalizedB = new Set(b.map((label) => label.toUpperCase()))
  return normalizedA.size !== normalizedB.size || Array.from(normalizedA).some((label) => !normalizedB.has(label))
}
