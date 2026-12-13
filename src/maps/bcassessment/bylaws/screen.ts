import { cityLegalParcel, type LegalParcel } from './parcelRecords'
import type { Shape } from '@/lib/geo/albersOverlay'
import BufferOp from 'jsts/org/locationtech/jts/operation/buffer/BufferOp.js'
import { area, intersection, toAlbers, toLngLat } from '@/lib/geo/albersOverlay'
import { boundsOf, combineExtents, normalizePid, queryCityPolygons, type CityFeature } from './cityLayers'
import {
  alignmentTolerance,
  AREA_EPSILON,
  checkCadastre,
  commercialServicingZone,
  measure,
  nonSharedArea,
} from './measure'
import { readParcelMapArea, type ParcelMapArea } from './parcelMap'
import { biaAppendixFeatures, BIA_APPENDIX, scheduleJFeatures } from './publishedBoundaries'
import { assessScheduleK, readScheduleK, type ScheduleKResult } from './scheduleK'
import {
  BIA_APPENDIX_ID,
  BIA_LEGACY_ID,
  CITY_BOUNDARY,
  CITY_CADASTRE,
  DELETED_ZONING_SCHEDULE_G,
  GISCOME_REZONING,
  OCP_LAND_USE_ID,
  OVERLAYS,
  SCHEDULE_J_ID,
  ZONING_SOURCE,
  zoneProvision,
  type BylawLink,
} from './sources'
import { checkUtilityEvidence, type UtilityEvidence } from './utilityEvidence'
import { amendmentLink, latestZoningAmendment } from './zoningHistory'
import { screenZoningExhibits } from './zoningExhibits'

export interface ParcelInput {
  geometry: Shape
  pid: string | null
}

export interface OverlayResult {
  zoneDiscrepancy?: string[]
  id: string
  status: 'mapped' | 'review' | 'no-overlap' | 'unavailable'
  squareMetres: number | null
  labels: { name: string; squareMetres: number }[]
  geometry: Shape | null
  notes: string[]
  links?: BylawLink[]
}
export interface ParcelScreen {
  cityZoning?: { attribute: string[]; mapped: string[]; records: number }
  capturedAt?: string
  parcelArea: number
  outsideCity: boolean
  notes: string[]
  overlays: OverlayResult[]
  cityFootprint?: Shape | null
  cityParcel?: { addresses: string[]; legal: LegalParcel | null }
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

const ocpLandUse = OVERLAYS.find(({ id }) => id === OCP_LAND_USE_ID)!
const fixedFeatures: Record<string, CityFeature[] | undefined> = {
  [SCHEDULE_J_ID]: scheduleJFeatures,
  [BIA_APPENDIX_ID]: biaAppendixFeatures,
}
const biaTrace = toAlbers(BIA_APPENDIX.features[0].geometry)
const biaMargin = BIA_APPENDIX.features[0].properties.margin_m
const biaInner = BufferOp.bufferOp(biaTrace, -biaMargin)
const biaOuter = BufferOp.bufferOp(biaTrace, biaMargin)
const formattedArea = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })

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
    ? queryCityPolygons(
        CITY_CADASTRE,
        ['Zoning', 'CivicAddress', 'LotID', 'DistrictLotID', 'LegalPlanID', 'BlockID'],
        signal,
        { pid },
      ).catch(() => null)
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
  const ocpFeatures = queryCityPolygons(ocpLandUse.service!, [ocpLandUse.field!], signal, query).catch(() => null)
  const overlays = await Promise.all(
    OVERLAYS.map(async (source): Promise<OverlayResult> => {
      try {
        const features =
          source.id === ZONING_SOURCE.id
            ? await zoningFeatures
            : source.id === OCP_LAND_USE_ID
              ? await ocpFeatures
              : source.service
                ? await queryCityPolygons(source.service, source.field ? [source.field] : [], signal, query)
                : fixedFeatures[source.id]
        if (!features) return unavailable(source.id, 'The map source could not be loaded. This overlay needs review.')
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
        if (source.id === BIA_APPENDIX_ID) {
          const uncertainty = area(intersection(parcel, biaOuter)) - area(intersection(parcel, biaInner))
          if (uncertainty > AREA_EPSILON) {
            warnings.push(`The parcel reaches the ${biaMargin} m review margin around the traced dashed line.`)
          }
        }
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
  let cityZoning: ParcelScreen['cityZoning']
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
      cityZoning = { attribute: cityZones, mapped: [], records: cityParcels.length }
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
        cityZoning.mapped = cityCodes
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
        const expected = cityParcels.length === 1 ? latestZoningAmendment(pid) : null
        if (
          cityCodes.length &&
          expected &&
          !cityCodes.some((code) => code.toUpperCase() === expected.zone.toUpperCase())
        ) {
          zoning.status = 'review'
          zoning.notes.push(
            `The linked Bylaw ${expected.amendment.number} amendment summary names ${expected.zone}. The City’s Schedule A GIS has no material ${expected.zone} area on this PID. Verify the adopted amendment map and any later changes.`,
          )
          zoning.links = [...(zoning.links ?? []), amendmentLink(expected.amendment)]
        }
      }
    } catch {
      notes.push('The matching City cadastre geometry could not be compared.')
    }
  }

  const servicing = overlays.find(({ id }) => id === 'servicing')
  const planning = overlays.find(({ id }) => id === OCP_LAND_USE_ID)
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
  const j = overlays.find(({ id }) => id === SCHEDULE_J_ID)
  const planningFeatures = await ocpFeatures
  if (j && j.status !== 'unavailable' && planningFeatures) {
    const ocpToa = measure(
      parcel,
      planningFeatures.filter(({ properties }) => properties.Land_Use === 'Transit Oriented Area'),
    )
    const difference = nonSharedArea(
      j.geometry ? toAlbers(j.geometry) : null,
      ocpToa.geometry ? toAlbers(ocpToa.geometry) : null,
    )
    if (difference > threshold) {
      j.status = 'review'
      j.notes.push(
        `Schedule J and the OCP transit-oriented designation differ by ${formattedArea.format(difference)} m² on this footprint.`,
      )
    }
  }
  const adoptedBia = overlays.find(({ id }) => id === BIA_APPENDIX_ID)
  const cityBia = overlays.find(({ id }) => id === BIA_LEGACY_ID)
  if (adoptedBia && adoptedBia.status !== 'unavailable' && cityBia && cityBia.status !== 'unavailable') {
    const candidateInside = intersection(parcel, biaInner)
    const cityOverlap = cityBia.geometry ? toAlbers(cityBia.geometry) : null
    const adoptedOnly =
      area(candidateInside) - (candidateInside && cityOverlap ? area(intersection(candidateInside, cityOverlap)) : 0)
    const cityOnly = area(cityOverlap) - (cityOverlap ? area(intersection(cityOverlap, biaOuter)) : 0)
    if (Math.max(adoptedOnly, cityOnly) > threshold) {
      adoptedBia.status = 'review'
      adoptedBia.notes.push(
        `Beyond the trace margin · ${formattedArea.format(Math.max(0, adoptedOnly))} m² in Appendix A alone and ${formattedArea.format(Math.max(0, cityOnly))} m² in the City GIS layer alone.`,
      )
    }
  }
  try {
    overlays.push(...screenZoningExhibits(parcel, input.geometry, await zoningFeatures.catch(() => null)))
  } catch {
    notes.push('The published zoning exhibits could not be compared on this parcel.')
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
  const legalAttributes = cityParcels?.length === 1 ? cityParcels[0].properties : null
  return {
    capturedAt: new Date().toISOString(),
    cityZoning,
    parcelArea,
    outsideCity: false,
    notes,
    overlays,
    cityFootprint,
    cityParcel: legalAttributes
      ? {
          addresses: typeof legalAttributes.CivicAddress === 'string' ? legalAttributes.CivicAddress.split(';') : [],
          legal: cityLegalParcel(legalAttributes),
        }
      : undefined,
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
