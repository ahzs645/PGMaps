import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAtomValue } from '@effect/atom-react'
import type { FeatureCollection, MultiPolygon } from 'geojson'
import { Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { basemapStyles, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { MapGeoJsonLayer } from '@/components/ui/map-layers'
import { InlineAlert, MapSwatch, SidebarSection } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { ExternalLink } from '@/components/ui/text-button'
import { readGeoFiles } from '@/lib/geoFileImport'
import { YEAR_STOPS, yearColorExpression } from '@/lib/lidar/bcLidarIndex'
import { areaChoices } from '@/lib/lidar/lidarBcSelection'
import {
  CATALOGUE_MAX_SPAN_DEG,
  LIDAR_STAC_API,
  LIDAR_STAC_CREDIT,
  type CatalogueArea,
} from '@/lib/lidar/stacCatalogue'
import { shownRead } from '@/lib/state/results'
import type { StacBbox } from '@/lib/stac/search'
import { uavFlights, type UavFlight } from '@/lib/uavImagery/uavCatalogue'
import type { Basemap } from '../basemaps'
import { LidarLayersControl, LidarLayersPane, LidarTerrain } from '../LidarMap'
import { LidarToolLayout } from '../LidarToolLayout'
import { noRead } from '../state/reads'
import { catalogueSearchAtom, uavCatalogueAtom } from '../state/catalogue'
import { LIDAR_BASE } from '../workspaceTools'
import { AcquisitionCard } from './AcquisitionCard'
import { boxPolygon, footprints, parseAreaParam, yearColour } from './catalogueView'
import { UavLayer } from './UavLayer'
import { UavPanel } from './UavPanel'

/** Prince George, where the 2019 floodplain survey's tiles all have COPC copies. */
const START_CENTRE: [number, number] = [-122.76, 53.915]
const START_ZOOM = 12
const COPC_COLOUR = '#0891b2'
const AREA_COLOUR = '#111827'

type View = { bounds: StacBbox; centre: [number, number] }

/** The view's box, or its centre's box when the view is wider than a search may be. */
function searchBox({ bounds, centre }: View): StacBbox {
  const half = (CATALOGUE_MAX_SPAN_DEG * 0.98) / 2
  return [
    Math.max(bounds[0], centre[0] - half),
    Math.max(bounds[1], centre[1] - half),
    Math.min(bounds[2], centre[0] + half),
    Math.min(bounds[3], centre[1] + half),
  ]
}

/** Reports the view after every move. */
function ViewReporter({ onView }: { onView: (view: View) => void }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const report = () => {
      const b = map.getBounds()
      const c = map.getCenter()
      onView({ bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], centre: [c.lng, c.lat] })
    }
    report()
    map.on('moveend', report)
    return () => {
      map.off('moveend', report)
    }
  }, [map, isLoaded, onView])
  return null
}

/** Brings a box into view when `target` changes. */
function FitTo({ target }: { target: { bbox: StacBbox; n: number } | null }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !target) return
    const [west, south, east, north] = target.bbox
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: 60, maxZoom: 17, duration: 600 },
    )
  }, [map, isLoaded, target])
  return null
}

/**
 * Every LidarBC delivery over an area, from New Graph Environment's STAC catalogues at
 * images.a11s.one: dates, DEM and DSM tiles, point clouds with exact sizes and counts, and NRCan's
 * streamable COPC copies; and their UAV imagery as a map layer. BC coverage (`/dev/lidar/coverage/`)
 * stays the province's own index; this is the second index beside it.
 */
export function CatalogueWorkspace({ basemap }: { basemap: Basemap }) {
  const [view, setView] = useState<View>({ bounds: [-122.9, 53.85, -122.6, 53.98], centre: START_CENTRE })
  const [area, setArea] = useState<CatalogueArea | null>(() => {
    const bbox = parseAreaParam(new URLSearchParams(window.location.search).get('area'))
    return bbox ? { bbox } : null
  })
  const [attempt, setAttempt] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [fit, setFit] = useState<{ bbox: StacBbox; n: number } | null>(() => (area ? { bbox: area.bbox, n: 0 } : null))
  const [fileNote, setFileNote] = useState('')
  const [uavShown, setUavShown] = useState(true)
  // Where the map opens: the linked area's centre, else Prince George. Fixed for the mount.
  const [startCentre] = useState<[number, number]>(() =>
    area ? [(area.bbox[0] + area.bbox[2]) / 2, (area.bbox[1] + area.bbox[3]) / 2] : START_CENTRE,
  )
  const [uavAttempt, setUavAttempt] = useState(0)

  const search = shownRead(useAtomValue(area ? catalogueSearchAtom({ area, attempt }) : noRead))
  const searching = !!area && !search.data && !search.error
  const uav = shownRead(useAtomValue(uavCatalogueAtom(uavAttempt)))
  const flights = useMemo(() => (uav.data ? uavFlights(uav.data.images) : null), [uav.data])
  const acquisitions = useMemo(() => search.data?.acquisitions ?? [], [search.data])
  const shownDelivery = selected ?? acquisitions[0]?.delivery ?? null
  const tiles = useMemo(() => footprints(acquisitions, shownDelivery), [acquisitions, shownDelivery])
  const copcTiles = useMemo(
    () => ({ ...tiles, features: tiles.features.filter((f) => f.properties.copc && f.properties.selected) }),
    [tiles],
  )
  const areaOutline = useMemo<FeatureCollection | null>(
    () =>
      area
        ? {
            type: 'FeatureCollection',
            features: [{ type: 'Feature', geometry: area.shape ?? boxPolygon(area.bbox), properties: {} }],
          }
        : null,
    [area],
  )

  const searchView = () => {
    setSelected(null)
    setFileNote('')
    setArea({ bbox: searchBox(view) })
  }
  const searchBlocks = async (files: File[]) => {
    setFileNote('')
    try {
      const read = await readGeoFiles(files)
      const collection = read.collections[0]?.collection
      if (!collection) throw Error(read.failures.join(' ') || 'The file holds no block outline.')
      const shape: MultiPolygon = {
        type: 'MultiPolygon',
        coordinates: areaChoices(collection).flatMap((c) =>
          c.shape.type === 'Polygon' ? [c.shape.coordinates] : c.shape.coordinates,
        ),
      }
      const points = shape.coordinates.flat(2)
      const bbox: StacBbox = [
        Math.min(...points.map((p) => p[0])),
        Math.min(...points.map((p) => p[1])),
        Math.max(...points.map((p) => p[0])),
        Math.max(...points.map((p) => p[1])),
      ]
      setSelected(null)
      setArea({ bbox, shape })
      setFit({ bbox, n: Date.now() })
      setFileNote(`${read.collections[0].name}: ${shape.coordinates.length} block outline(s).`)
    } catch (error) {
      setFileNote(error instanceof Error ? error.message : 'The file could not be read.')
    }
  }

  const sidebar = (
    <>
      <SidebarSection
        title="Search the catalogue"
        subtitle="LidarBC's DEM, DSM and point-cloud files as STAC records, refreshed monthly"
      >
        <p className="text-xs text-muted-foreground">
          Lists every delivery over the area with exact file sizes, point counts, each DEM tile's share of data and
          NRCan's streamable COPC copies where they exist. The files are links: the province's store sends no CORS
          headers, so they download whole. <Link to={`${LIDAR_BASE}coverage/`}>BC coverage</Link> keeps the province's
          own index.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={searchView} disabled={searching}>
            <Search aria-hidden="true" />
            Search this view
          </Button>
          <FileButton
            label="Search a block file"
            accept=".geojson,.json,.kml,.kmz,.zip,.shp,.dbf,.prj,.cpg,.gpkg"
            multiple
            onFiles={(files) => void searchBlocks(files)}
          >
            Block file…
          </FileButton>
        </div>
        <p className="text-xs text-muted-foreground">
          A view wider than {CATALOGUE_MAX_SPAN_DEG}° is searched round its centre; the searched area is outlined.
        </p>
        {fileNote && <InlineAlert>{fileNote}</InlineAlert>}
        {searching && <InlineAlert loading>Searching images.a11s.one…</InlineAlert>}
        {search.error && (
          <InlineAlert tone="error">
            {search.error}{' '}
            <Button size="sm" variant="link" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </InlineAlert>
        )}
        {search.data && (
          <p className="text-xs" role="status">
            {search.data.acquisitions.length} deliveries: {search.data.elevationItems} elevation and{' '}
            {search.data.pointCloudItems} point-cloud records.
            {search.data.truncated && ' The list was cut at its limit: search a smaller area.'}
          </p>
        )}
      </SidebarSection>
      {acquisitions.length > 0 && (
        <SidebarSection title="Deliveries over the area" subtitle="Newest first; the mosaic of unknown date last">
          <div className="space-y-2">
            {acquisitions.map((a) => (
              <AcquisitionCard
                key={a.delivery}
                acquisition={a}
                colour={yearColour(a.year, YEAR_STOPS)}
                selected={a.delivery === shownDelivery}
                onSelect={() => setSelected(a.delivery)}
              />
            ))}
          </div>
          <ul className="space-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-2">
              <MapSwatch color={COPC_COLOUR} shape="line" /> Tiles with a COPC copy (the delivery shown)
            </li>
            <li className="flex items-center gap-2">
              <MapSwatch color={AREA_COLOUR} shape="line" /> The area searched
            </li>
          </ul>
        </SidebarSection>
      )}
      <UavPanel
        flights={flights}
        loading={!uav.data && !uav.error}
        error={uav.error}
        retry={() => setUavAttempt((n) => n + 1)}
        shown={uavShown}
        onShown={setUavShown}
        centre={view.centre}
        onGoTo={(flight: UavFlight) => setFit({ bbox: flight.bbox, n: Date.now() })}
      />
      <SidebarSection title="Sources" variant="subsection">
        <p className="text-xs text-muted-foreground">
          {LIDAR_STAC_CREDIT}. Catalogues:{' '}
          <ExternalLink href="https://github.com/NewGraphEnvironment/stac_elevation_bc">stac_elevation_bc</ExternalLink>
          ,{' '}
          <ExternalLink href="https://github.com/NewGraphEnvironment/stac_pointcloud_bc">
            stac_pointcloud_bc
          </ExternalLink>
          , <ExternalLink href="https://github.com/NewGraphEnvironment/stac_uav_bc">stac_uav_bc</ExternalLink> (MIT),
          served at <ExternalLink href={LIDAR_STAC_API}>images.a11s.one</ExternalLink>.
        </p>
      </SidebarSection>
    </>
  )

  return (
    <LidarToolLayout
      toolId="catalogue"
      sidebar={sidebar}
      mobilePeekSubtitle={search.data ? `${acquisitions.length} deliveries over the area` : 'Search an area'}
    >
      <div className="relative min-h-0 flex-1">
        <Map
          className="absolute inset-0"
          styles={basemapStyles(basemap)}
          controls={
            <MapControls position="top-right" showZoom showCompass>
              <LidarLayersControl />
            </MapControls>
          }
          center={startCentre}
          zoom={START_ZOOM}
        >
          <SatelliteImagery visible={basemap === 'satellite'} />
          <LidarTerrain />
          <LidarLayersPane />
          <ViewReporter onView={setView} />
          <FitTo target={fit} />
          {tiles.features.length > 0 && (
            <MapGeoJsonLayer
              data={tiles}
              layerOrder={2}
              idProperty="id"
              color={yearColorExpression('year')}
              fillOpacity={['case', ['get', 'selected'], 0.3, 0.05] as unknown as number}
              lineWidth={['case', ['get', 'selected'], 1.2, 0.4] as unknown as number}
              lineOpacity={0.9}
              hoverHtml={(p) =>
                mapTooltipHtml({
                  title: String(p.maptile),
                  subtitle: [
                    String(p.delivery),
                    [p.dem && 'DEM', p.dsm && 'DSM', p.laz && 'LAZ', p.copc && 'COPC'].filter(Boolean).join(' · '),
                    typeof p.validPercent === 'number' ? `${p.validPercent.toFixed(0)}% of the DEM holds data` : '',
                  ]
                    .filter(Boolean)
                    .join(' — '),
                })
              }
            />
          )}
          {copcTiles.features.length > 0 && (
            <MapGeoJsonLayer data={copcTiles} layerOrder={3} color={COPC_COLOUR} fillOpacity={0} lineWidth={2.5} />
          )}
          {areaOutline && (
            <MapGeoJsonLayer data={areaOutline} layerOrder={4} color={AREA_COLOUR} fillOpacity={0} lineWidth={2} />
          )}
          {flights && <UavLayer flights={flights} visible={uavShown} />}
        </Map>
      </div>
    </LidarToolLayout>
  )
}
