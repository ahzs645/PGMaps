import { useEffect, useMemo, useRef, useState } from 'react'
import { FetchError, fetchJson } from '@/lib/fetchJson'
import { parseAmenities, parseParks, parseTrails, queryUrl } from '../parkData'
import { LAYER_IDS } from '../constants'
import type { ActiveLayer, CityPgOverlayData, CityPgOverlaySummary, Park, Trail, ParkAmenity } from '../types'

const CITYPG_OVERLAY_GROUPS = {
  parkAssets: [
    { path: '/data/citypg/parks_trees.geojson', label: 'Trees', color: '#16a34a' },
    { path: '/data/citypg/parks_sport_structures.geojson', label: 'Sport structure', color: '#2563eb' },
    { path: '/data/citypg/parks_site_amenities.geojson', label: 'Site amenity', color: '#f59e0b' },
    { path: '/data/citypg/parks_public_art.geojson', label: 'Public art', color: '#a855f7' },
    { path: '/data/citypg/parks_playground_equipment.geojson', label: 'Playground', color: '#ec4899' },
    { path: '/data/citypg/outdoor_ice_rinks.geojson', label: 'Outdoor rink', color: '#06b6d4' },
  ],
  parkLines: [
    { path: '/data/citypg/parks_pedestrian_structures.geojson', label: 'Pedestrian structure', color: '#7c3aed' },
    { path: '/data/citypg/parks_boardwalks.geojson', label: 'Boardwalk', color: '#92400e' },
  ],
  parkAreas: [
    { path: '/data/citypg/parks_facilities.geojson', label: 'Park facility', color: '#0ea5e9' },
    { path: '/data/citypg/parks_playing_areas.geojson', label: 'Playing area', color: '#22c55e' },
  ],
  mobilityLines: [
    { path: '/data/citypg/active_transportation_cycle_network.geojson', label: 'Cycle network', color: '#0891b2' },
    { path: '/data/citypg/active_transportation_connectors.geojson', label: 'Connector', color: '#0f766e' },
    { path: '/data/citypg/sidewalks.geojson', label: 'Sidewalk', color: '#64748b' },
    { path: '/data/citypg/walkways.geojson', label: 'Walkway', color: '#84cc16' },
    {
      path: '/data/citypg/ocp_2025_cycle_pedestrian_network.geojson',
      label: 'OCP proposed active route',
      color: '#f97316',
    },
  ],
  mobilityPoints: [{ path: '/data/citypg/traffic_counts.geojson', label: 'Traffic count', color: '#ef4444' }],
  ecologyAreas: [
    { path: '/data/citypg/ecology_sensitivity.geojson', label: 'Ecology sensitivity', color: '#16a34a' },
    { path: '/data/citypg/ecology_high_conservation_value.geojson', label: 'High conservation', color: '#15803d' },
    { path: '/data/citypg/ecology_riparian_areas.geojson', label: 'Riparian area', color: '#0ea5e9' },
    { path: '/data/citypg/ocp_2025_flood_hazard.geojson', label: 'OCP flood hazard', color: '#0284c7' },
    { path: '/data/citypg/ocp_2025_wildfire_development.geojson', label: 'OCP wildfire area', color: '#dc2626' },
  ],
  communityAreas: [
    { path: '/data/citypg/community_boundaries.geojson', label: 'Community boundary', color: '#6366f1' },
    { path: '/data/citypg/subdivision_boundaries.geojson', label: 'Subdivision', color: '#8b5cf6' },
  ],
  civicAreas: [{ path: '/data/citypg/civic_facility_buildings.geojson', label: 'Civic facility', color: '#0ea5e9' }],
  serviceLines: [{ path: '/data/citypg/snow_removal.geojson', label: 'Snow removal', color: '#38bdf8' }],
  serviceAreas: [
    { path: '/data/citypg/garbage_collection_zones.geojson', label: 'Garbage zone', color: '#65a30d' },
    { path: '/data/citypg/evacuation_zones.geojson', label: 'Evacuation zone', color: '#f97316' },
  ],
  planningLines: [],
  planningPoints: [
    {
      path: '/data/citypg/ocp_2025_proposed_park_improvements.geojson',
      label: 'OCP park improvement',
      color: '#f59e0b',
    },
    { path: '/data/citypg/ocp_2025_community_facilities.geojson', label: 'OCP community facility', color: '#06b6d4' },
  ],
  planningAreas: [],
} as const

type CityPgOverlayLayer = Exclude<ActiveLayer, 'parks' | 'trails' | 'amenities'>

const CITYPG_OVERLAY_SUMMARY: CityPgOverlaySummary = {
  parkAssets: 6382,
  parkLines: 20,
  parkAreas: 274,
  mobility: 2332,
  ecology: 7861,
  community: 165,
  services: 5485,
  planning: 172,
}

function withBase(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${base.replace(/\/$/, '')}${path}`
}

function emptyCollection<T extends GeoJSON.Geometry>(): GeoJSON.FeatureCollection<T> {
  return { type: 'FeatureCollection', features: [] }
}

function featureId(feature: GeoJSON.Feature, fallback: number): string | number {
  const props = feature.properties ?? {}
  return props.OBJECTID ?? props.objectid ?? props.ObjectID ?? feature.id ?? fallback
}

function annotateFeatures<T extends GeoJSON.Geometry>(
  geojson: GeoJSON.FeatureCollection,
  source: { label: string; color: string },
): GeoJSON.Feature<T>[] {
  return geojson.features
    .filter((feature): feature is GeoJSON.Feature<T> => Boolean(feature.geometry))
    .map((feature, index) => ({
      ...feature,
      id: featureId(feature, index),
      properties: {
        ...(feature.properties ?? {}),
        id: featureId(feature, index),
        sourceLabel: source.label,
        color: source.color,
      },
    }))
}

async function fetchLocalGeojson(path: string, signal: AbortSignal): Promise<GeoJSON.FeatureCollection> {
  let geojson: GeoJSON.FeatureCollection
  try {
    geojson = await fetchJson<GeoJSON.FeatureCollection>(withBase(path), signal)
  } catch (error) {
    // Overlay sources are optional; a missing file just contributes no features.
    if (error instanceof FetchError && error.status === 404) {
      return { type: 'FeatureCollection', features: [] }
    }
    throw error
  }
  if (geojson.type !== 'FeatureCollection' || !Array.isArray(geojson.features)) {
    throw new Error(`${path} did not return a GeoJSON FeatureCollection`)
  }
  return geojson
}

async function loadOverlayCollection<T extends GeoJSON.Geometry>(
  sources: readonly { path: string; label: string; color: string }[],
  signal: AbortSignal,
): Promise<GeoJSON.FeatureCollection<T>> {
  const collections = await Promise.all(
    sources.map(async (source) => annotateFeatures<T>(await fetchLocalGeojson(source.path, signal), source)),
  )
  return { type: 'FeatureCollection', features: collections.flat() }
}

export function useParksData(activeLayers: ActiveLayer[] = [], enabled = true) {
  const [parks, setParks] = useState<Park[]>([])
  const [trails, setTrails] = useState<Trail[]>([])
  const [amenities, setAmenities] = useState<ParkAmenity[]>([])
  const [cityOverlays, setCityOverlays] = useState<CityPgOverlayData>({
    parkAssets: emptyCollection(),
    parkLines: emptyCollection(),
    parkAreas: emptyCollection(),
    mobilityLines: emptyCollection(),
    mobilityPoints: emptyCollection(),
    ecologyAreas: emptyCollection(),
    communityAreas: emptyCollection(),
    civicAreas: emptyCollection(),
    serviceLines: emptyCollection(),
    serviceAreas: emptyCollection(),
    planningLines: emptyCollection(),
    planningPoints: emptyCollection(),
    planningAreas: emptyCollection(),
  })
  const [loading, setLoading] = useState(enabled)
  const [error, setError] = useState<string | null>(null)
  const [overlayError, setOverlayError] = useState<string | null>(null)
  const loadedOverlaysRef = useRef(new Set<CityPgOverlayLayer>())
  const activeOverlayKey = useMemo(
    () =>
      activeLayers
        .filter(
          (layer): layer is CityPgOverlayLayer =>
            layer === 'parkAssets' ||
            layer === 'mobility' ||
            layer === 'ecology' ||
            layer === 'community' ||
            layer === 'services' ||
            layer === 'planning',
        )
        .sort()
        .join('|'),
    [activeLayers],
  )

  useEffect(() => {
    if (!enabled) {
      setLoading(false)
      setError(null)
      return
    }

    const controller = new AbortController()

    async function fetchLayer(layerId: number): Promise<GeoJSON.FeatureCollection> {
      const response = await fetch(queryUrl(layerId), { signal: controller.signal })
      if (!response.ok) throw new Error(`Failed to fetch layer ${layerId}: ${response.status}`)
      return response.json()
    }

    async function loadAll() {
      setLoading(true)
      setError(null)
      try {
        const [parksGeo, trailsGeo, amenitiesGeo] = await Promise.all([
          fetchLayer(LAYER_IDS.parks),
          fetchLayer(LAYER_IDS.trails),
          fetchLayer(LAYER_IDS.amenities),
        ])

        setParks(parseParks(parksGeo))
        setTrails(parseTrails(trailsGeo))
        setAmenities(parseAmenities(amenitiesGeo))
      } catch (err) {
        if ((err as Error).name === 'AbortError') return
        setError((err as Error).message || 'Unable to load park data')
      } finally {
        setLoading(false)
      }
    }

    loadAll()
    return () => controller.abort()
  }, [enabled])

  useEffect(() => {
    if (!enabled) return

    const requestedOverlays = activeOverlayKey.split('|').filter(Boolean) as CityPgOverlayLayer[]
    const missingOverlays = requestedOverlays.filter((layer) => !loadedOverlaysRef.current.has(layer))
    if (missingOverlays.length === 0) return

    const controller = new AbortController()

    async function loadOverlays() {
      setOverlayError(null)
      try {
        await Promise.all(
          missingOverlays.map(async (layer) => {
            if (layer === 'parkAssets') {
              const [parkAssets, parkLines, parkAreas] = await Promise.all([
                loadOverlayCollection<GeoJSON.Point>(CITYPG_OVERLAY_GROUPS.parkAssets, controller.signal),
                loadOverlayCollection<GeoJSON.LineString | GeoJSON.MultiLineString>(
                  CITYPG_OVERLAY_GROUPS.parkLines,
                  controller.signal,
                ),
                loadOverlayCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>(
                  CITYPG_OVERLAY_GROUPS.parkAreas,
                  controller.signal,
                ),
              ])
              if (controller.signal.aborted) return
              setCityOverlays((current) => ({ ...current, parkAssets, parkLines, parkAreas }))
            }

            if (layer === 'mobility') {
              const [mobilityLines, mobilityPoints] = await Promise.all([
                loadOverlayCollection<GeoJSON.LineString | GeoJSON.MultiLineString>(
                  CITYPG_OVERLAY_GROUPS.mobilityLines,
                  controller.signal,
                ),
                loadOverlayCollection<GeoJSON.Point>(CITYPG_OVERLAY_GROUPS.mobilityPoints, controller.signal),
              ])
              if (controller.signal.aborted) return
              setCityOverlays((current) => ({ ...current, mobilityLines, mobilityPoints }))
            }

            if (layer === 'ecology') {
              const ecologyAreas = await loadOverlayCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>(
                CITYPG_OVERLAY_GROUPS.ecologyAreas,
                controller.signal,
              )
              if (controller.signal.aborted) return
              setCityOverlays((current) => ({ ...current, ecologyAreas }))
            }

            if (layer === 'community') {
              const [communityAreas, civicAreas] = await Promise.all([
                loadOverlayCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>(
                  CITYPG_OVERLAY_GROUPS.communityAreas,
                  controller.signal,
                ),
                loadOverlayCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>(
                  CITYPG_OVERLAY_GROUPS.civicAreas,
                  controller.signal,
                ),
              ])
              if (controller.signal.aborted) return
              setCityOverlays((current) => ({ ...current, communityAreas, civicAreas }))
            }

            if (layer === 'services') {
              const [serviceLines, serviceAreas] = await Promise.all([
                loadOverlayCollection<GeoJSON.LineString | GeoJSON.MultiLineString>(
                  CITYPG_OVERLAY_GROUPS.serviceLines,
                  controller.signal,
                ),
                loadOverlayCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>(
                  CITYPG_OVERLAY_GROUPS.serviceAreas,
                  controller.signal,
                ),
              ])
              if (controller.signal.aborted) return
              setCityOverlays((current) => ({ ...current, serviceLines, serviceAreas }))
            }

            if (layer === 'planning') {
              const [planningLines, planningPoints, planningAreas] = await Promise.all([
                loadOverlayCollection<GeoJSON.LineString | GeoJSON.MultiLineString>(
                  CITYPG_OVERLAY_GROUPS.planningLines,
                  controller.signal,
                ),
                loadOverlayCollection<GeoJSON.Point>(CITYPG_OVERLAY_GROUPS.planningPoints, controller.signal),
                loadOverlayCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>(
                  CITYPG_OVERLAY_GROUPS.planningAreas,
                  controller.signal,
                ),
              ])
              if (controller.signal.aborted) return
              setCityOverlays((current) => ({ ...current, planningLines, planningPoints, planningAreas }))
            }

            loadedOverlaysRef.current.add(layer)
          }),
        )
      } catch (err) {
        if ((err as Error).name === 'AbortError') return
        setOverlayError((err as Error).message || 'Unable to load CityPG overlay data')
      }
    }

    void loadOverlays()
    return () => controller.abort()
  }, [activeOverlayKey, enabled])

  return {
    parks,
    trails,
    amenities,
    cityOverlays,
    overlaySummary: CITYPG_OVERLAY_SUMMARY,
    loading,
    error: error ?? overlayError,
  }
}
