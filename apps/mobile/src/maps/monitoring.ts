import type { Place } from '@/lib/mapApps/places'
import {
  categoryIndex,
  ENMODS_CATEGORIES,
  isPlaced,
  locationTitle,
  readEnmods,
  sitePermits,
  withinWindow,
  type EnmodsAuthorizations,
  type EnmodsPlacedLocation,
} from '@/maps/enmods/snapshot'
import { yieldToNavigation, type Reader } from './source'

function sitePlace(location: EnmodsPlacedLocation, index: EnmodsAuthorizations): Place {
  const p = location.properties
  const order = categoryIndex(p.TYPE)
  const bucket = ENMODS_CATEGORIES[order]
  const permits = sitePermits(p, index)
  const visits = p.FIELD_VISIT_COUNT ?? 0
  const observations = p.OBSERVATION_COUNT ?? 0
  const watershed = [p.WATERSHED_GROUP_NAME, p.WATERSHED_GROUP_CD].filter(Boolean).join(' · ')
  const detail = [
    'ID · ' + p.ID,
    p.TYPE && 'Type · ' + p.TYPE,
    p.DESCRIPTION,
    'Established · ' + (p.ESTABLISHED_DATE || 'Not recorded'),
    p.CLOSED_DATE && 'Closed · ' + p.CLOSED_DATE,
    'Last visit · ' + (p.LATEST_FIELD_VISIT || 'None recorded'),
    'Visits · ' + visits,
    'Observations · ' + observations,
    permits.length ? undefined : 'Authorization · None listed',
    ...permits.map(({ permit, holder }) => 'Authorization · ' + permit + ' · ' + (holder || 'Holder unavailable')),
    p.ELEVATION != null ? 'Elevation · ' + [p.ELEVATION, p.ELEVATION_UNITS].join(' ').trim() : undefined,
    p.WELL_IDENTIFICATION_TAG_NO && 'Well tag · ' + p.WELL_IDENTIFICATION_TAG_NO,
    watershed && 'Watershed group · ' + watershed,
    p.GEOREFERENCE_SOURCE && 'Located from · ' + p.GEOREFERENCE_SOURCE,
  ].filter((v): v is string => !!v)
  return {
    title: locationTitle(location),
    // Use the existing Field layer switches for the same six web categories.
    layer: bucket.label,
    geometry: location.geometry,
    detail,
    legendLabel: bucket.label,
    legendOrder: order,
    color: bucket.color,
    facts: {
      monitoring: {
        id: p.ID,
        type: p.TYPE,
        permits: permits.map(({ permit }) => permit).join(', '),
        holders: permits
          .map(({ holder }) => holder)
          .filter(Boolean)
          .join('; '),
        latest: p.LATEST_FIELD_VISIT,
        visits,
        observations,
        watershed,
        established: p.ESTABLISHED_DATE,
        closed: p.CLOSED_DATE,
      },
    },
  }
}

/** Retain numbers and site data if the small permit index is temporarily unavailable. */
export async function monitoring(r: Reader) {
  let incomplete = false
  const { locations, authorizations } = await readEnmods(r.json, (error) => {
    if (r.signal.aborted) throw error
    incomplete = true
    return {}
  })
  const places: Place[] = []
  for (let i = 0; i < locations.length; i++) {
    if (i % 1024 === 0) await yieldToNavigation(r.signal)
    const location = locations[i]
    if (isPlaced(location)) places.push(sitePlace(location, authorizations))
  }
  return {
    places,
    note:
      (incomplete ? 'Authorization holders unavailable. ' : '') +
      'BC EnMoDS · Sampling locations and counts. Sample results are not included.',
  }
}

export function monitoringSince(places: Place[], since: string | null) {
  return since ? places.filter((p) => withinWindow(p.facts?.monitoring?.latest, since)) : places
}
