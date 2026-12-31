import { clusterRadius } from '@/lib/mapApps/clusters'
import { legendHeading } from '@/lib/legendHeading'
import { coverageSwatches, networkLabels, networkLegend, rgbaCss } from './networkLegend'
import { LegendSections } from '@/components/ui/legend-sections'
import { carrierDiscoveryPath, carrierUnavailable, useCarrierInventory } from './useCarrierInventory'
import { withBase } from '@/lib/dataUrl'
import {
  type RgbColor,
  type NetworkLayerDefinition,
  TELUS_LAYERS,
  BELL_LAYERS,
  ROGERS_LAYERS,
  carrierOpacity,
  carrierLayerId,
  BELL_RASTER_MIN_ZOOM,
  BELL_RASTER_MAX_ZOOM,
  ROGERS_RASTER_MIN_ZOOM,
  ROGERS_RASTER_MAX_ZOOM,
  carrierTileUrl,
} from './carrierTiles'
import { CRTC_COVERAGE_COLORS, CRTC_COVERAGE_PAINT, combinedCoverageOpacity } from './wirelessCoverage'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MVTLayer, TileLayer } from '@deck.gl/geo-layers'
import { BitmapLayer, GeoJsonLayer } from '@deck.gl/layers'
import type { Layer } from '@deck.gl/core'
import * as maplibregl from 'maplibre-gl'
import { Eye, EyeOff, Grid2X2, Image, Layers, RadioTower, Shapes } from 'lucide-react'

import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { Map as AppMap, useMap } from '@/components/ui/map'
import { useDeckOverlay } from '@/components/ui/map-deck'
import { Button } from '@/components/ui/button'
import { MapFillLayer, MapLineLayer, MapPieClusterLayer } from '@/components/ui/map-layers'
import { MapPin } from 'lucide-react'
import type { ToolbarAction } from '@/components/ui/responsive-toolbar'
import { MapTableToolbar } from '@/components/ui/map-toolbar'
import { MapLegendPanel, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { AppSelect, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { createRasterGridLayer, type RasterGridPick } from '@/components/ui/map-raster-grid'
import { GRID_NO_DATA, GRID_UNCERTAIN } from '@/lib/rasterClassGrid'
import { networkGridPalette } from '@/maps/pgdata/networkGridPalette'
import { networkSourceLevels } from '@/maps/pgdata/networkSourceLevels'
import {
  CRTC_WIRELESS_COVERAGE_PATH,
  NETWORK_AVAILABILITY_MANIFEST_URL,
  NetworkAvailabilitySources,
  networkAvailabilityTooltipHtml,
  useNetworkAvailabilityLayer,
  type NetworkAvailabilityManifest,
} from '@/maps/pgdata/networkAvailability'
import { useJsonManifest } from '@/maps/pgdata/shared'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { DATASETS } from '@/lib/dataCatalog'
import { fetchJson } from '@/lib/fetchJson'
import { formatBytes, formatDate, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import {
  CELL_SITE_BAND_COLORS,
  CELL_SITE_OPERATOR_GROUPS,
  CELL_SITES_MANIFEST_URL,
  CELL_SITES_URL,
  cellSiteId,
  cellSitePieData,
  cellSiteStructureText,
  cellSiteTooltipRows,
  cellSiteTypeText,
  countSitesByGroup,
  selectCellSites,
  siteFilterChoices,
  type SiteFilter,
  type CellSiteCollection,
  type CellSiteFeature,
  type CellSitesManifest,
} from './cellSites'

const localData = import.meta.env.DEV ? withBase('/__dev_network_data') : undefined
const inventorySource = {
  override: import.meta.env.VITE_PGMAPS_CARRIER_TILES,
  local: localData,
  discovery: withBase(carrierDiscoveryPath),
}

const CELL_SITE_COLUMNS = [
  textColumn<CellSiteFeature>('operators', 'Operators', (site) => site.properties.operators.join(', '), { width: 220 }),
  textColumn<CellSiteFeature>('location', 'Location', (site) => site.properties.location, { width: 240 }),
  textColumn<CellSiteFeature>('province', 'Province', (site) => site.properties.province, { width: 100 }),
  textColumn<CellSiteFeature>('technologies', 'Technologies', (site) => site.properties.technologies.join(', ')),
  textColumn<CellSiteFeature>('bands', 'Bands', (site) => site.properties.bands.join(', ')),
  textColumn<CellSiteFeature>('structure', 'Structure', (site) => cellSiteStructureText(site.properties), {
    width: 120,
  }),
  textColumn<CellSiteFeature>('site', 'Site', (site) => cellSiteTypeText(site.properties), { width: 110 }),
  numberColumn<CellSiteFeature>('heightM', 'Height (m)', (site) => site.properties.heightM),
  numberColumn<CellSiteFeature>('records', 'ISED records', (site) => site.properties.records, { format: String }),
  textColumn<CellSiteFeature>('lastChanged', 'Last changed', (site) => site.properties.lastChanged),
]

type BellFeatureProperties = {
  provider?: string
  layerId?: string
  label?: string
  colorHex?: string
  mapZoom?: number
  tileX?: number
  tileY?: number
  pixelCount?: number
}

type BellFeatureCollection = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, BellFeatureProperties>

type BellManifest = {
  generatedAt?: string
  bellTimestamp?: string
  layers?: Array<{
    id: string
    label: string
    polygonize?: {
      outputBytes?: number
      stats?: {
        sourceTiles?: number
        featureCount?: number
      }
    }
  }>
}

type RogersManifest = {
  generatedAt?: string
  coverageUpdated?: string
  requested?: {
    minZoom?: number
    maxZoom?: number
  }
  layers?: Array<{
    layerId: string
    label: string
    style: string
    configuredZoomRange?: {
      from?: number | null
      to?: number | null
    }
    stats?: {
      downloaded?: number
      bytesSaved?: number
      failed?: number
    }
  }>
}

type TelusManifest = {
  generatedAt?: string
  layers?: TelusManifestLayer[]
}

type TelusManifestLayer = {
  id: string
  label: string
  archives?: Array<{ type?: string; path?: string; bytes?: number }>
  stats?: {
    saved?: number
    bytes?: number
  }
}

type CrtcSnapshot = { id: string; title: string; path: string; featureCount?: number }
type CrtcLayerData = { resource: CrtcSnapshot; data: GeoJSON.FeatureCollection }

const CRTC_ROAD_COLOR = '#235791'
const CRTC_VECTOR_FILL: RgbColor = [73, 120, 180, 90]
const CRTC_VECTOR_LINE: RgbColor = [35, 87, 145, 180]

type BellLayerDataState = Record<
  string,
  {
    data: BellFeatureCollection | null
    loading: boolean
    error: string | null
  }
>
type BellRenderMode = 'raster' | 'polygon'
type RasterView = 'image' | 'grid'
type TileBoundingBox = [[number, number], [number, number]]
type DeckTileIndex = { x: number; y: number; z: number }

const BYTES_FORMAT = { fallback: 'unknown', digits: 2 }

function NetworkDeckOverlay({
  base,
  visibleTelusLayerIds,
  visibleBellLayerIds,
  visibleRogersLayerIds,
  bellRenderMode,
  bellDataById,
  rasterView,
  cellPixels,
  showGridLines,
  onGridError,
  sourceLevel,
  crtcLayers,
}: {
  base: string
  visibleTelusLayerIds: string[]
  visibleBellLayerIds: string[]
  visibleRogersLayerIds: string[]
  bellRenderMode: BellRenderMode
  bellDataById: BellLayerDataState
  rasterView: RasterView
  cellPixels: number
  showGridLines: boolean
  onGridError: (error: string) => void
  sourceLevel: string
  crtcLayers: CrtcLayerData[]
}) {
  const { map, isLoaded } = useMap()
  const tooltipRef = useRef<maplibregl.Popup | null>(null)

  const overlayRef = useDeckOverlay({
    onDismiss: () => tooltipRef.current?.remove(),
    onAttach: () => {
      tooltipRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        className: 'mapcn-tooltip pointer-events-none',
        offset: 12,
      })
    },
    onDetach: () => {
      tooltipRef.current = null
    },
  })

  useEffect(() => {
    const overlay = overlayRef.current
    if (!overlay || !map) return

    const layers: Layer[] = []
    const count = visibleTelusLayerIds.length + visibleRogersLayerIds.length + visibleBellLayerIds.length
    tooltipRef.current?.remove()
    const addGrid = (provider: 'bell' | 'rogers', definition: NetworkLayerDefinition) => {
      const sourceZoom = networkSourceLevels(provider, definition.id, sourceLevel)
      if (!sourceZoom) return
      const palette = networkGridPalette(provider, definition.id)
      const showPick = (pick: RasterGridPick | null) => {
        const popup = tooltipRef.current
        if (!popup || !map) return
        if (!pick) {
          popup.remove()
          return
        }
        const label =
          pick.value === GRID_NO_DATA
            ? 'Uncoloured in saved image'
            : pick.value === GRID_UNCERTAIN
              ? cellPixels === 1
                ? 'Unclassified source pixel'
                : 'Uncertain / mixed box'
              : provider === 'rogers' && ['4g5g', '4g5g-only'].includes(definition.id)
                ? pick.value === 2
                  ? '5G+ display class'
                  : pick.value === 3
                    ? 'LTE display class'
                    : '5G display class'
                : definition.label
        popup
          .setLngLat([pick.longitude, pick.latitude])
          .setHTML(
            mapTooltipHtml({
              title: label,
              subtitle:
                cellPixels === 1
                  ? 'Original source pixel · colour and transparency preserved'
                  : 'Simplified box grid · inferred from saved imagery',
              rows: [
                [
                  'Box',
                  `${(pick.tile.x * 256) / cellPixels + pick.column}, ${(pick.tile.y * 256) / cellPixels + pick.row}`,
                ],
                ['Source level', `z${pick.tile.z}`],
                ['Box size', `${cellPixels} × ${cellPixels} source pixels`],
                ['Agreement', `${Math.round(pick.agreement * 100)}%`],
              ],
            }),
          )
          .addTo(map)
      }
      layers.push(
        createRasterGridLayer({
          id: `dev-network-${provider}-grid-${definition.id}-${sourceLevel}-${cellPixels}`,
          tileUrl: (tile) => carrierTileUrl(base, provider, definition.id, tile),
          sourceZoom,
          palette,
          cellPixels,
          showGridLines,
          preserveSourcePixels: cellPixels === 1,
          opacity: carrierOpacity(provider, definition.color, count),
          colorForValue: (value) =>
            value === GRID_NO_DATA
              ? [0, 0, 0, 0]
              : value === GRID_UNCERTAIN
                ? [148, 163, 184, 160]
                : ([...(palette.find((entry) => entry.value === value)?.rgb ?? definition.color.slice(0, 3)), 150] as [
                    number,
                    number,
                    number,
                    number,
                  ]),
          onHover: showPick,
          onPick: showPick,
          onTileError: (error) => onGridError(error.message),
        }),
      )
    }
    for (const layerDefinition of TELUS_LAYERS) {
      if (!visibleTelusLayerIds.includes(layerDefinition.id)) continue
      const levels = networkSourceLevels('telus', layerDefinition.id, sourceLevel)
      if (!levels) continue
      layers.push(
        new MVTLayer({
          id: `dev-network-${layerDefinition.id}-${sourceLevel}`,
          data: carrierTileUrl(base, 'telus', layerDefinition.id),
          minZoom: levels.min,
          maxZoom: levels.max,
          binary: false,
          pickable: true,
          stroked: false,
          filled: true,
          opacity: (carrierOpacity('telus', layerDefinition.color, count) * 255) / layerDefinition.color[3],
          getFillColor: layerDefinition.color,
          getLineColor: [255, 255, 255, 0],
          lineWidthMinPixels: 0,
          onTileError: () => null,
          onHover: (info: { object?: unknown; coordinate?: [number, number] }) => {
            const popup = tooltipRef.current
            if (!popup || !map) return
            if (!info.object || !info.coordinate) {
              popup.remove()
              return
            }
            popup
              .setLngLat(info.coordinate)
              .setHTML(
                mapTooltipHtml({
                  title: 'TELUS coverage',
                  rows: [
                    ['Layer', layerDefinition.label],
                    ['Source', 'Saved MVT tile snapshot'],
                  ],
                }),
              )
              .addTo(map)
          },
        } as unknown as ConstructorParameters<typeof MVTLayer>[0]),
      )
    }

    for (const layerDefinition of ROGERS_LAYERS) {
      if (!visibleRogersLayerIds.includes(layerDefinition.id)) continue
      const levels = networkSourceLevels('rogers', layerDefinition.id, sourceLevel)
      if (!levels) continue
      if (rasterView === 'grid') {
        addGrid('rogers', layerDefinition)
        continue
      }
      layers.push(
        new TileLayer({
          id: `dev-network-rogers-raster-${layerDefinition.id}-${sourceLevel}`,
          minZoom: levels.min,
          maxZoom: levels.max,
          tileSize: 256,
          opacity: 1,
          pickable: true,
          getTileData: async (tile: { index?: DeckTileIndex; signal?: AbortSignal | null }) => {
            if (!tile.index) return null
            try {
              const response = await fetch(carrierTileUrl(base, 'rogers', layerDefinition.id, tile.index), {
                signal: tile.signal ?? undefined,
              })
              if (!response.ok || response.status === 204) return null
              return await createImageBitmap(await response.blob(), {
                premultiplyAlpha: 'none',
                colorSpaceConversion: 'none',
              })
            } catch (error) {
              if ((error as Error).name !== 'AbortError') return null
              throw error
            }
          },
          renderSubLayers: (props: { id: string; data: ImageBitmap | null; tile: { boundingBox: unknown } }) => {
            if (!props.data) return null
            const [[west, south], [east, north]] = props.tile.boundingBox as TileBoundingBox
            return new BitmapLayer({
              id: `${props.id}-bitmap`,
              image: props.data,
              bounds: [west, south, east, north],
              // Compare the actual saved pixels, without interpolating neighbouring colours.
              textureParameters: { minFilter: 'nearest', magFilter: 'nearest' },
              _imageCoordinateSystem: 'cartesian',
              pickable: true,
              opacity: carrierOpacity('rogers', layerDefinition.color, count),
              onHover: (info: { object?: unknown; coordinate?: number[] }) => {
                const popup = tooltipRef.current
                if (!popup || !map) return
                if (!info.object || !info.coordinate || info.coordinate.length < 2) {
                  popup.remove()
                  return
                }
                popup
                  .setLngLat([info.coordinate[0], info.coordinate[1]])
                  .setHTML(
                    mapTooltipHtml({
                      title: 'Rogers coverage',
                      rows: [
                        ['Layer', layerDefinition.label],
                        ['Source', 'Saved SpatialBuzz PNG tile snapshot'],
                        ['Zooms', `z${ROGERS_RASTER_MIN_ZOOM}-z${ROGERS_RASTER_MAX_ZOOM}`],
                      ],
                    }),
                  )
                  .addTo(map)
              },
            })
          },
          onTileError: () => null,
        } as unknown as ConstructorParameters<typeof TileLayer>[0]),
      )
    }

    for (const layerDefinition of BELL_LAYERS) {
      if (!visibleBellLayerIds.includes(layerDefinition.id)) continue
      const levels = networkSourceLevels('bell', layerDefinition.id, sourceLevel)
      if (!levels) continue
      if (rasterView === 'grid') {
        addGrid('bell', layerDefinition)
        continue
      }
      if (bellRenderMode === 'raster') {
        layers.push(
          new TileLayer({
            id: `dev-network-bell-raster-${layerDefinition.id}-${sourceLevel}`,
            minZoom: levels.min,
            maxZoom: levels.max,
            tileSize: 256,
            opacity: 1,
            getTileData: async (tile: { index?: DeckTileIndex; signal?: AbortSignal | null }) => {
              if (!tile.index) return null
              try {
                const response = await fetch(carrierTileUrl(base, 'bell', layerDefinition.id, tile.index), {
                  signal: tile.signal ?? undefined,
                })
                if (!response.ok || response.status === 204) return null
                return await createImageBitmap(await response.blob(), {
                  premultiplyAlpha: 'none',
                  colorSpaceConversion: 'none',
                })
              } catch (error) {
                if ((error as Error).name !== 'AbortError') return null
                throw error
              }
            },
            renderSubLayers: (props: { id: string; data: ImageBitmap | null; tile: { boundingBox: unknown } }) => {
              if (!props.data) return null
              const [[west, south], [east, north]] = props.tile.boundingBox as TileBoundingBox
              return new BitmapLayer({
                id: `${props.id}-bitmap`,
                image: props.data,
                bounds: [west, south, east, north],
                textureParameters: { minFilter: 'nearest', magFilter: 'nearest' },
                _imageCoordinateSystem: 'cartesian',
                opacity: carrierOpacity('bell', layerDefinition.color, count),
              })
            },
          } as unknown as ConstructorParameters<typeof TileLayer>[0]),
        )
        continue
      }

      const bellData = bellDataById[layerDefinition.id]?.data
      if (!bellData?.features.length) continue
      layers.push(
        new GeoJsonLayer({
          id: `dev-network-bell-${layerDefinition.id}`,
          data: bellData,
          pickable: true,
          stroked: false,
          filled: true,
          opacity: 0.68,
          parameters: { depthTest: false },
          getFillColor: (feature: { properties?: BellFeatureProperties }) => {
            const colorHex = feature.properties?.colorHex
            if (typeof colorHex === 'string' && /^#[0-9a-f]{6}$/i.test(colorHex)) {
              const n = parseInt(colorHex.slice(1), 16)
              return [(n >> 16) & 255, (n >> 8) & 255, n & 255, layerDefinition.color[3]]
            }
            return layerDefinition.color
          },
          onHover: (info: {
            object?: { properties?: BellFeatureProperties } | null
            coordinate?: [number, number]
          }) => {
            const popup = tooltipRef.current
            if (!popup || !map) return
            if (!info.object || !info.coordinate) {
              popup.remove()
              return
            }
            const properties = info.object.properties
            popup
              .setLngLat(info.coordinate)
              .setHTML(
                mapTooltipHtml({
                  title: 'Bell coverage',
                  rows: [
                    ['Layer', properties?.label ?? layerDefinition.label],
                    ['Source', 'Polygonized PNG tile snapshot'],
                    ['Map zoom', properties?.mapZoom],
                    [
                      'Tile',
                      properties?.tileX != null && properties.tileY != null
                        ? `${properties.tileX}/${properties.tileY}`
                        : null,
                    ],
                    ['Pixels', properties?.pixelCount],
                  ],
                }),
              )
              .addTo(map)
          },
        } as unknown as ConstructorParameters<typeof GeoJsonLayer>[0]),
      )
    }

    for (const { resource, data } of crtcLayers) {
      // Country-wide roads use MapLibre's worker tiling; keep the full source
      // geometry and disable simplification instead of expanding every line on the main thread.
      if (resource.id.includes('major-roads')) continue
      layers.push(
        new GeoJsonLayer({
          id: `dev-network-${resource.id}`,
          data,
          pickable: true,
          filled: true,
          stroked: true,
          getFillColor: CRTC_VECTOR_FILL,
          getLineColor: CRTC_VECTOR_LINE,
          getLineWidth: 1,
          lineWidthUnits: 'pixels',
          getPointRadius: 4,
          pointRadiusUnits: 'pixels',
          onHover: (info) => {
            const popup = tooltipRef.current
            if (!popup || !map) return
            if (!info.object || !info.coordinate) {
              popup.remove()
              return
            }
            popup
              .setLngLat([info.coordinate[0], info.coordinate[1]])
              .setHTML(
                mapTooltipHtml({
                  title: resource.title,
                  subtitle: 'Original saved CRTC vector geometry',
                  rows: [['Layer', resource.id]],
                }),
              )
              .addTo(map)
          },
        }),
      )
    }

    overlay.setProps({ layers })
  }, [
    overlayRef,
    base,
    bellDataById,
    bellRenderMode,
    map,
    isLoaded,
    visibleBellLayerIds,
    visibleRogersLayerIds,
    visibleTelusLayerIds,
    rasterView,
    cellPixels,
    showGridLines,
    onGridError,
    sourceLevel,
    crtcLayers,
  ])

  return null
}

/**
 * ISED sites as operator-split donut clusters: the centre counts sites, wedges
 * count the operators on them, so a shared mast adds to each of its operators.
 * Clicking a single site opens its detail card.
 */
function CellSitePieLayer({
  sites,
  visibleGroups,
  filter,
  selected,
  onSelect,
}: {
  sites: CellSiteFeature[]
  visibleGroups: ReadonlySet<string>
  filter: SiteFilter
  selected: CellSiteFeature | null
  onSelect: (site: CellSiteFeature | null) => void
}) {
  const { map } = useMap()
  const popupRef = useRef<maplibregl.Popup | null>(null)
  const openSiteRef = useRef<CellSiteFeature | null>(null)
  const data = useMemo(() => cellSitePieData(sites, visibleGroups, filter), [sites, visibleGroups, filter])
  const onSelectRef = useRef(onSelect)
  useEffect(() => {
    onSelectRef.current = onSelect
  })

  useEffect(
    () => () => {
      popupRef.current?.remove()
    },
    [],
  )
  useEffect(() => {
    popupRef.current?.remove()
  }, [sites])

  const openPopup = useCallback(
    (site: CellSiteFeature) => {
      if (!map) return
      const { properties: details } = site
      const popup = new maplibregl.Popup({ className: 'mapcn-popup', offset: 14, maxWidth: '320px' })
        .setLngLat(site.geometry.coordinates as [number, number])
        .setHTML(
          mapTooltipHtml({
            title:
              details.operators.length > 1
                ? `Shared site · ${details.operators.length} operators`
                : `${details.operators[0]} site`,
            subtitle: `ISED spectrum licence site${details.province ? ` · ${details.province}` : ''}`,
            rows: cellSiteTooltipRows(details),
          }),
        )
      // Closing clears the selection, unless this popup is being replaced by another.
      popup.on('close', () => {
        if (popupRef.current !== popup) return
        popupRef.current = null
        openSiteRef.current = null
        onSelectRef.current(null)
      })
      const previous = popupRef.current
      popupRef.current = popup
      openSiteRef.current = site
      previous?.remove()
      popup.addTo(map)
    },
    [map],
  )

  // A table row selects a site from outside this layer.
  useEffect(() => {
    if (selected && selected !== openSiteRef.current) openPopup(selected)
  }, [openPopup, selected])

  return (
    <MapPieClusterLayer
      data={data}
      bandColors={CELL_SITE_BAND_COLORS}
      preAggregated
      expandOverlappingPoints
      clusterRadius={clusterRadius}
      onPointClick={(properties) => {
        const site = sites[Number(properties.siteIndex)]
        if (!site) return
        openPopup(site)
        onSelectRef.current(site)
      }}
    />
  )
}

function NetworkGridNavigation({ sourceLevel, table }: { sourceLevel: string; table?: ToolbarAction }) {
  const { map } = useMap()
  return (
    <MapTableToolbar
      table={table}
      actions={[
        {
          id: 'inspect',
          icon: MapPin,
          label: 'Inspect Prince George',
          iconOrder: 1,
          menuOrder: 2,
          onSelect: () => map?.flyTo({ center: [-122.75, 53.915], zoom: 13 }),
        },
      ]}
      status={
        <span className="block max-w-xs rounded-md border border-border bg-background p-2 text-xs">
          {sourceLevel === 'auto' ? 'Grid follows each saved source level.' : `Comparing saved level z${sourceLevel}.`}
        </span>
      }
    />
  )
}

function layerButtonClass(active: boolean) {
  return cn(
    'flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors',
    active
      ? 'border-primary/50 bg-primary/10 text-foreground'
      : 'border-border bg-background/70 text-muted-foreground hover:bg-accent hover:text-foreground',
  )
}

/** Misc → Network: CRTC coverage, ISED cell sites and the saved carrier tiles. */
export function NetworkCoverageSection() {
  const {
    base,
    providers,
    notice,
    retry,
    visible,
    selected: coverage,
    controls,
    toggle,
    toggleAll,
    toggleProvider,
  } = useCarrierInventory(true, inventorySource)
  const { telus: visibleTelusLayerIds, bell: visibleBellLayerIds, rogers: visibleRogersLayerIds } = visible
  const [bellRenderMode, setBellRenderMode] = useState<BellRenderMode>('raster')
  const [rasterView, setRasterView] = useState<RasterView>('image')
  const [cellPixels, setCellPixels] = useState('1')
  const [showGridLines, setShowGridLines] = useState(false)
  const [sourceLevel, setSourceLevel] = useState('auto')
  const [showCrtcCoverage, setShowCrtcCoverage] = useState(true)
  const [legendOpenCount, setLegendOpenCount] = useState(0)
  const networkAvailabilityManifest = useJsonManifest<NetworkAvailabilityManifest>(NETWORK_AVAILABILITY_MANIFEST_URL)
  const crtcCoverage = useNetworkAvailabilityLayer(showCrtcCoverage, networkAvailabilityManifest.data?.generatedAt)
  const crtcCoverageBytes = networkAvailabilityManifest.data?.cartovistaResources?.find(
    (dataset) => dataset.path === CRTC_WIRELESS_COVERAGE_PATH,
  )?.gzipBytes
  const [crtcResources, setCrtcResources] = useState<CrtcSnapshot[]>([])
  const [visibleCrtcIds, setVisibleCrtcIds] = useState<string[]>([])
  const [crtcDataById, setCrtcDataById] = useState<
    Record<string, { data?: GeoJSON.FeatureCollection; error?: string; loading?: boolean }>
  >({})
  const [gridError, setGridError] = useState<string | null>(null)
  const [bellDataById, setBellDataById] = useState<BellLayerDataState>({})
  const [bellManifest, setBellManifest] = useState<BellManifest | null>(null)
  const [rogersManifest, setRogersManifest] = useState<RogersManifest | null>(null)
  const [telusManifest, setTelusManifest] = useState<TelusManifest | null>(null)
  const [cellSiteData, setCellSiteData] = useState<CellSiteCollection | null>(null)
  const [cellSitesManifest, setCellSitesManifest] = useState<CellSitesManifest | null>(null)
  const [cellSitesError, setCellSitesError] = useState<string | null>(null)
  const [visibleSiteGroupIds, setVisibleSiteGroupIds] = useState<string[]>(() =>
    CELL_SITE_OPERATOR_GROUPS.map((group) => group.id),
  )
  const visibleSiteGroups = useMemo(() => new Set(visibleSiteGroupIds), [visibleSiteGroupIds])
  const [siteFilter, setSiteFilter] = useState<SiteFilter>({})
  const choices = useMemo(
    () => siteFilterChoices(cellSiteData?.features.map((site) => site.properties) ?? []),
    [cellSiteData],
  )
  const { sites: cellSites, counts: matchedCounts } = useMemo(
    () => selectCellSites(cellSiteData, visibleSiteGroups, siteFilter),
    [cellSiteData, visibleSiteGroups, siteFilter],
  )
  const siteCountsByGroup = useMemo(() => countSitesByGroup(cellSitesManifest), [cellSitesManifest])
  const [selectedSite, setSelectedSite] = useState<CellSiteFeature | null>(null)
  const tableSources = useMemo(
    () =>
      cellSites.length
        ? [
            defineTableSource<CellSiteFeature>({
              id: 'cell-sites',
              label: 'Cell sites',
              color: CELL_SITE_BAND_COLORS[0],
              shape: 'point',
              rows: cellSites,
              columns: CELL_SITE_COLUMNS,
              getRowId: cellSiteId,
              getRowCenter: (site) => site.geometry.coordinates as [number, number],
            }),
          ]
        : [],
    [cellSites],
  )
  const availability = showCrtcCoverage ? crtcCoverage.data : null
  const technologies = useMemo(
    () =>
      availability
        ? [...new Set(availability.features.map((f) => f.properties.technology).filter((s): s is string => !!s))]
        : [],
    [availability],
  )
  const visibleBellKey = visibleBellLayerIds.join('|')
  const visibleCrtcKey = visibleCrtcIds.join('|')
  const crtcLayers = useMemo(
    () =>
      crtcResources.flatMap((resource) => {
        const data = crtcDataById[resource.id]?.data
        return visibleCrtcIds.includes(resource.id) && data ? [{ resource, data }] : []
      }),
    [crtcResources, crtcDataById, visibleCrtcIds],
  )
  useEffect(() => {
    setGridError(null)
  }, [rasterView, cellPixels, sourceLevel, visibleBellKey, visibleRogersLayerIds])

  useEffect(() => {
    if (!import.meta.env.DEV) return
    const controller = new AbortController()
    void fetchJson<{ cartovistaResources?: CrtcSnapshot[] }>(
      `${localData}/crtc-network-availability/output/manifest.json`,
      controller.signal,
    )
      .then((manifest) =>
        setCrtcResources(
          (manifest.cartovistaResources ?? []).filter((resource) => resource.path?.endsWith('.geojson.gz')),
        ),
      )
      .catch(() => {})
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    for (const resource of crtcResources) {
      if (!visibleCrtcIds.includes(resource.id) || crtcDataById[resource.id]?.data) continue
      setCrtcDataById((current) => ({ ...current, [resource.id]: { loading: true } }))
      void fetchJson<GeoJSON.FeatureCollection>(
        `${localData}/crtc-network-availability/output/${resource.path}`,
        controller.signal,
      )
        .then((data) => setCrtcDataById((current) => ({ ...current, [resource.id]: { data, loading: false } })))
        .catch((error) => {
          if (!controller.signal.aborted)
            setCrtcDataById((current) => ({ ...current, [resource.id]: { error: String(error), loading: false } }))
        })
    }
    return () => controller.abort()
    // Cached payloads stay unchanged; only visibility or inventory starts a fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleCrtcKey, crtcResources])

  useEffect(() => {
    const controller = new AbortController()
    void fetchJson<CellSitesManifest>(CELL_SITES_MANIFEST_URL, controller.signal)
      .then(setCellSitesManifest)
      .catch(() => {})
    void fetchJson<CellSiteCollection>(CELL_SITES_URL, controller.signal)
      .then(setCellSiteData)
      .catch((error) => {
        if (!controller.signal.aborted) setCellSitesError((error as Error).message)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    if (!base || !providers) return
    const ids = providers
    const read = <T,>(file: string, apply: (value: T) => void) =>
      void fetchJson<T>(base + file, signal)
        .then((v) => {
          if (!signal.aborted) apply(v)
        })
        .catch(() => {})
    if (ids.includes('bell')) {
      read<BellManifest>('/bell/output/manifest.json', setBellManifest)
    }
    if (ids.includes('telus')) {
      read<TelusManifest>('/telus/output/manifest.json', setTelusManifest)
    }
    if (ids.includes('rogers')) {
      read<RogersManifest>('/rogers/output/tiles/sync-manifest.json', setRogersManifest)
    }
    return () => controller.abort()
  }, [base, providers])

  useEffect(() => {
    const controllers: AbortController[] = []
    if (bellRenderMode !== 'polygon' || rasterView === 'grid') {
      setBellDataById({})
      return () => {}
    }

    setBellDataById((current) => {
      const next: BellLayerDataState = {}
      for (const id of visibleBellLayerIds) {
        next[id] = current[id] ?? { data: null, loading: true, error: null }
      }
      return next
    })

    for (const id of visibleBellLayerIds) {
      if (bellDataById[id]?.data || bellDataById[id]?.loading) continue
      const controller = new AbortController()
      controllers.push(controller)
      setBellDataById((current) => ({
        ...current,
        [id]: { data: current[id]?.data ?? null, loading: true, error: null },
      }))
      fetchJson<BellFeatureCollection>(`${base}/bell/output/polygons/${id}.geojson.gz`, controller.signal)
        .then((data) => {
          setBellDataById((current) => ({
            ...current,
            [id]: { data, loading: false, error: null },
          }))
        })
        .catch((error) => {
          if ((error as Error).name !== 'AbortError') {
            setBellDataById((current) => ({
              ...current,
              [id]: { data: current[id]?.data ?? null, loading: false, error: (error as Error).message },
            }))
          }
        })
    }

    return () => {
      controllers.forEach((controller) => controller.abort())
    }
    // Only react to visibility changes. Data state updates inside this effect should not retrigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, bellRenderMode, visibleBellKey, rasterView])

  const visibleBellFeatureCount = visibleBellLayerIds.reduce(
    (sum, id) => sum + (bellDataById[id]?.data?.features.length ?? 0),
    0,
  )
  const visibleBellLoadingCount = visibleBellLayerIds.filter((id) => bellDataById[id]?.loading).length
  const telusStatsById = useMemo(() => {
    const byId = new globalThis.Map<string, TelusManifestLayer>()
    for (const layer of telusManifest?.layers ?? []) byId.set(layer.id, layer)
    return byId
  }, [telusManifest])
  const rogersStatsById = useMemo(() => {
    const byId = new globalThis.Map<string, NonNullable<RogersManifest['layers']>[number]>()
    for (const layer of rogersManifest?.layers ?? []) byId.set(layer.layerId, layer)
    return byId
  }, [rogersManifest])

  // The grid view keeps a note in the top-left corner; the button joins it there.
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selectedSite ? cellSiteId(selectedSite) : null,
    onSelectRow: setSelectedSite,
    inlineButton: rasterView === 'grid',
  })

  const key = networkLegend({
    technologies,
    carriers: coverage,
    sites: matchedCounts,
    vectors: crtcLayers.map(({ resource, data }) => {
      const type = data.features[0]?.geometry?.type
      const line = type?.includes('Line')
      return {
        label: resource.title,
        symbol: line ? 'line' : type?.includes('Point') ? 'point' : 'area',
        color: resource.id.includes('major-roads')
          ? CRTC_ROAD_COLOR
          : rgbaCss(line ? CRTC_VECTOR_LINE : CRTC_VECTOR_FILL),
      }
    }),
  })
  const legend = legendHeading(
    key.title,
    key.sections.map((section) => section.title),
  )
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title={networkLabels.title}
      subtitle={['CRTC LTE/5G coverage', 'ISED cell sites', ...controls.groups.map((group) => group.name)].join(' · ')}
      dataset={DATASETS.networkAvailability}
      icon={RadioTower}
      iconClassName="bg-primary text-primary-foreground"
      titleClassName="text-base"
    >
      {retry && (
        <button type="button" className="px-4 py-2 text-sm text-primary" onClick={retry}>
          Carrier tiles unavailable · Retry
        </button>
      )}
      {!retry && providers?.length === 0 && (
        <p className="px-4 py-2 text-sm text-muted-foreground">{carrierUnavailable}</p>
      )}
      <SidebarSection
        title="CRTC LTE / 5G coverage"
        icon={Layers}
        actions={
          <span className="text-xs text-muted-foreground">
            {!showCrtcCoverage ? 'off' : crtcCoverage.data ? 'loaded' : crtcCoverage.error ? 'unavailable' : 'loading'}
          </span>
        }
      >
        <button
          type="button"
          className={layerButtonClass(showCrtcCoverage)}
          aria-pressed={showCrtcCoverage}
          onClick={() => setShowCrtcCoverage((value) => !value)}
        >
          <span className="flex min-w-0 items-center gap-3">
            {coverageSwatches.map(({ label: technology, color }) => (
              <span key={technology} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
                <span className="font-medium">{technology}</span>
              </span>
            ))}
          </span>
          {showCrtcCoverage ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
        </button>
        {crtcCoverage.error && (
          <p role="status" className="mt-2 text-xs text-destructive">
            {crtcCoverage.error}
          </p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          CRTC&apos;s 2024 wireless coverage snapshot
          {crtcCoverageBytes ? ` (${formatBytes(crtcCoverageBytes, BYTES_FORMAT)})` : ''}, inventory updated{' '}
          {formatDate(networkAvailabilityManifest.data?.generatedAt, { fallback: 'unknown' })}. Reported coverage, not
          measured signal.
        </p>
      </SidebarSection>

      <SidebarSection
        title="Cell sites (ISED)"
        icon={RadioTower}
        actions={
          <span className="text-xs text-muted-foreground">
            {cellSiteData ? `${formatNumber(cellSites.length)} shown` : cellSitesError ? 'unavailable' : 'loading'}
          </span>
        }
      >
        <div className="space-y-1.5">
          {CELL_SITE_OPERATOR_GROUPS.map((group) => {
            const active = visibleSiteGroups.has(group.id)
            return (
              <button
                key={group.id}
                type="button"
                className={layerButtonClass(active)}
                aria-pressed={active}
                onClick={() =>
                  setVisibleSiteGroupIds((current) =>
                    active ? current.filter((id) => id !== group.id) : [...current, group.id],
                  )
                }
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: `rgb(${group.color.join(', ')})` }}
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{group.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {formatNumber(siteCountsByGroup.get(group.id), { fallback: 'unknown' })} sites in inventory
                    </span>
                  </span>
                </span>
                {active ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
              </button>
            )
          })}
        </div>
        {choices.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {choices.map(({ key, label, options }) => (
              <AppSelect
                key={key}
                triggerAriaLabel={label}
                value={siteFilter[key] || 'any'}
                onValueChange={(value) => {
                  setSelectedSite(null)
                  setSiteFilter((old) => ({ ...old, [key]: value === 'any' ? undefined : value }))
                }}
                options={[{ value: 'any', label: label + ' · All' }, ...options]}
              />
            ))}
          </div>
        )}
        {cellSitesError && (
          <p role="status" className="mt-2 text-xs text-destructive">
            {cellSitesError}
          </p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          {formatNumber(cellSitesManifest?.sites, { fallback: 'All' })} sites licensees report to ISED
          {cellSitesManifest?.source?.extractDate ? `, extract of ${cellSitesManifest.source.extractDate}` : ''}.
          Clusters split by operator as you zoom; the centre counts sites, and a shared mast adds a wedge for each
          operator on it. Click a site for details. Reported sites, not measured coverage; Other includes ~5.9k railway
          radio sites.
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {cellSitesManifest?.attribution ??
            'Contains information licensed under the Open Government Licence – Canada (ISED).'}
        </p>
      </SidebarSection>

      {!!providers?.length && (
        <SidebarSection title={controls.raster ? 'Raster view' : 'Carrier tiles'} icon={Grid2X2}>
          {controls.raster && (
            <SegmentedControl
              label="Raster representation"
              value={rasterView}
              onChange={setRasterView}
              options={[
                { value: 'image', label: 'Source image', icon: Image },
                { value: 'grid', label: 'Box grid', icon: Grid2X2 },
              ]}
            />
          )}
          <div className="mt-3">
            <label className="mb-1 block text-xs font-medium" htmlFor="network-source-level">
              Saved tile level
            </label>
            <Select value={sourceLevel} onValueChange={setSourceLevel}>
              <SelectTrigger id="network-source-level" aria-label="Saved tile level">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Automatic · all saved levels</SelectItem>
                {controls.levels.map((zoom) => (
                  <SelectItem key={zoom} value={String(zoom)}>
                    Level {zoom}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-2 text-xs text-muted-foreground">
              {controls.groups.map((group) => group.levelsLabel).join(' · ')}. Only bands with tiles at the selected
              level appear.
            </p>
          </div>
          {controls.raster && rasterView === 'grid' && (
            <div className="mt-3 space-y-3">
              <SegmentedControl
                label="Grid detail"
                value={cellPixels}
                onChange={setCellPixels}
                size="sm"
                options={[
                  { value: '1', label: 'Original pixels' },
                  { value: '4', label: 'Simplified 4 × 4' },
                  { value: '8', label: 'Simplified 8 × 8' },
                ]}
              />
              <ToggleRow
                label="Show box outlines"
                active={showGridLines}
                onClick={() => setShowGridLines((value) => !value)}
              />
              <p className="text-xs text-muted-foreground">
                {cellPixels === '1'
                  ? 'One box per original pixel. Source colours, transparency and small gaps stay intact. No averaging or palette replacement. Turn outlines off for the closest visual match.'
                  : 'Simplified view: larger boxes use an 80% vote over their interior and can change small gaps or boundaries. Grey boxes have mixed or uncertain evidence.'}
              </p>
              <p className="text-xs text-muted-foreground">
                Each saved level keeps its own original pixels. Missing saved imagery stays blank.
              </p>
              {gridError && (
                <p role="status" className="text-xs text-muted-foreground">
                  Some saved imagery is unavailable; blank areas have no verified class.
                </p>
              )}
            </div>
          )}
          {controls.raster && (
            <p className="mt-3 text-xs text-muted-foreground">
              Switch views to compare the same location. Source imagery uses its saved pixels without smoothing. Both
              views use the same layer opacity.
            </p>
          )}
        </SidebarSection>
      )}
      {providers?.includes('telus') && (
        <SidebarSection
          title="TELUS MVT"
          icon={Layers}
          actions={<span className="text-xs text-muted-foreground">{visibleTelusLayerIds.length} visible</span>}
        >
          <div className="space-y-1.5">
            {TELUS_LAYERS.map((layer) => {
              const active = visibleTelusLayerIds.includes(layer.id)
              const stats = telusStatsById.get(layer.id)
              const archiveBytes = stats?.archives?.find((archive) => archive.type === 'tar.gz')?.bytes
              return (
                <button
                  key={layer.id}
                  type="button"
                  className={layerButtonClass(active)}
                  aria-pressed={active}
                  disabled={!providers?.includes('telus')}
                  onClick={() => toggle(carrierLayerId('telus', layer.id))}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: rgbaCss(layer.color) }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{layer.label}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {stats?.stats?.saved ?? 'unknown'} saved tiles ·{' '}
                        {formatBytes(archiveBytes ?? stats?.stats?.bytes, BYTES_FORMAT)}
                      </span>
                    </span>
                  </span>
                  {active ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
                </button>
              )
            })}
          </div>
        </SidebarSection>
      )}

      {providers?.includes('rogers') && (
        <SidebarSection
          title="Rogers PNG"
          icon={Layers}
          actions={<span className="text-xs text-muted-foreground">{visibleRogersLayerIds.length} visible</span>}
        >
          <div className="space-y-1.5">
            {ROGERS_LAYERS.map((layer) => {
              const active = visibleRogersLayerIds.includes(layer.id)
              const stats = rogersStatsById.get(layer.id)
              const sourceZooms =
                stats?.configuredZoomRange?.from != null && stats?.configuredZoomRange?.to != null
                  ? `source z${stats.configuredZoomRange.from}-z${stats.configuredZoomRange.to}`
                  : 'source zoom unknown'
              return (
                <button
                  key={layer.id}
                  type="button"
                  className={layerButtonClass(active)}
                  aria-pressed={active}
                  disabled={!providers?.includes('rogers')}
                  onClick={() => toggle(carrierLayerId('rogers', layer.id))}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: rgbaCss(layer.color) }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{layer.label}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {formatNumber(stats?.stats?.downloaded, { fallback: 'unknown' })} saved tiles ·{' '}
                        {formatBytes(stats?.stats?.bytesSaved, BYTES_FORMAT)}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        pulled z{rogersManifest?.requested?.minZoom ?? ROGERS_RASTER_MIN_ZOOM}-z
                        {rogersManifest?.requested?.maxZoom ?? ROGERS_RASTER_MAX_ZOOM} · {sourceZooms}
                      </span>
                    </span>
                  </span>
                  {active ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
                </button>
              )
            })}
          </div>
        </SidebarSection>
      )}

      {providers?.includes('bell') && (
        <SidebarSection
          title="Bell PNG"
          icon={Layers}
          actions={
            <span className="text-xs text-muted-foreground">
              {bellRenderMode === 'polygon' && visibleBellLoadingCount
                ? `${visibleBellLoadingCount} loading`
                : `${visibleBellLayerIds.length} visible`}
            </span>
          }
        >
          {rasterView === 'image' && (
            <div className="mb-2 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                className={layerButtonClass(bellRenderMode === 'raster')}
                aria-pressed={bellRenderMode === 'raster'}
                onClick={() => setBellRenderMode('raster')}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Image className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-medium">Raster tiles</span>
                </span>
              </button>
              <button
                type="button"
                className={layerButtonClass(bellRenderMode === 'polygon')}
                aria-pressed={bellRenderMode === 'polygon'}
                onClick={() => setBellRenderMode('polygon')}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Shapes className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-medium">Polygon debug</span>
                </span>
              </button>
            </div>
          )}
          <div className="space-y-1.5">
            {BELL_LAYERS.map((layer) => {
              const active = visibleBellLayerIds.includes(layer.id)
              const stats = bellManifest?.layers?.find((manifestLayer) => manifestLayer.id === layer.id)?.polygonize
              const state = bellDataById[layer.id]
              return (
                <button
                  key={layer.id}
                  type="button"
                  className={layerButtonClass(active)}
                  aria-pressed={active}
                  disabled={!providers?.includes('bell')}
                  onClick={() => toggle(carrierLayerId('bell', layer.id))}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: rgbaCss(layer.color) }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{layer.label}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {rasterView === 'grid'
                          ? sourceLevel === 'auto'
                            ? 'Original box grid · source z4–10'
                            : `Original box grid · source z${sourceLevel}`
                          : bellRenderMode === 'raster'
                            ? `PNG tiles · z${BELL_RASTER_MIN_ZOOM}-z${BELL_RASTER_MAX_ZOOM}`
                            : state?.loading
                              ? 'loading'
                              : `${formatNumber(stats?.stats?.featureCount, { fallback: 'unknown' })} features · ${formatBytes(stats?.outputBytes, BYTES_FORMAT)}`}
                      </span>
                      {bellRenderMode === 'polygon' && state?.error && (
                        <span className="block truncate text-xs text-destructive">{state.error}</span>
                      )}
                    </span>
                  </span>
                  {active ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
                </button>
              )
            })}
          </div>
        </SidebarSection>
      )}

      {localData && (
        <SidebarSection
          title="CRTC native vectors"
          icon={Layers}
          actions={<span className="text-xs text-muted-foreground">{visibleCrtcIds.length} visible</span>}
        >
          <p className="mb-2 text-xs text-muted-foreground">
            Coverage, road lines, broadcast contours and stations retain their original vector geometry at every map
            zoom.
          </p>
          <div className="space-y-1.5">
            {crtcResources.map((resource) => {
              const active = visibleCrtcIds.includes(resource.id),
                state = crtcDataById[resource.id]
              return (
                <button
                  key={resource.id}
                  type="button"
                  className={layerButtonClass(active)}
                  aria-pressed={active}
                  onClick={() =>
                    setVisibleCrtcIds((current) =>
                      active ? current.filter((id) => id !== resource.id) : [...current, resource.id],
                    )
                  }
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{resource.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {state?.loading
                        ? 'Loading saved vectors'
                        : state?.error
                          ? state.error
                          : `${formatNumber(resource.featureCount)} original features`}
                    </span>
                  </span>
                  {active ? <Eye className="h-3.5 w-3.5 shrink-0" /> : <EyeOff className="h-3.5 w-3.5 shrink-0" />}
                </button>
              )
            })}
            {!crtcResources.length && (
              <p className="text-xs text-muted-foreground">
                Restore the CRTC archive to view its 15 saved layers here.
              </p>
            )}
          </div>
        </SidebarSection>
      )}

      <NetworkAvailabilitySources manifest={networkAvailabilityManifest} />

      {!!providers?.length && (
        <>
          <SidebarSection title="Carrier snapshots" icon={RadioTower}>
            <p className="whitespace-pre-line text-xs text-muted-foreground">{notice}</p>
          </SidebarSection>

          <SidebarSection>
            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              <div className="font-medium text-foreground">Visible network layers</div>
              <div className="mt-1">
                {controls.groups.map((group) => group.name + ' (' + group.count + ')').join(' · ')}
              </div>
              {controls.raster && (
                <div className="mt-1">
                  {rasterView === 'grid'
                    ? cellPixels === '1'
                      ? 'Original source pixels stay intact at every saved level; labels are inferred only for picking.'
                      : 'Simplified boxes can alter boundaries; grey boxes retain uncertain evidence.'
                    : bellRenderMode === 'raster'
                      ? 'Only visible image tiles are fetched.'
                      : `${formatNumber(visibleBellFeatureCount)} loaded polygon rectangles`}
                </div>
              )}
            </div>
          </SidebarSection>

          <div className="sticky bottom-0 border-t border-border bg-background px-4 py-3">
            <div className="grid grid-cols-2 gap-2">
              {controls.groups.map(({ id: provider, action }) => (
                <Button
                  key={provider}
                  type="button"
                  variant="outline"
                  size="field"
                  touchSize="default"
                  className={controls.groups.length === 1 ? 'col-span-2' : undefined}
                  onClick={() => toggleProvider(provider)}
                >
                  {action}
                </Button>
              ))}
              {controls.groups.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="field"
                  touchSize="default"
                  className={controls.groups.length === 2 ? 'col-span-2' : undefined}
                  onClick={toggleAll}
                >
                  {controls.action}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={384}
      mobileInitialSheetState="half"
      mobileSnapKey={legendOpenCount}
      mobileSnapTo={legendOpenCount ? 'collapsed' : undefined}
      mobilePeek={<div className="text-sm font-semibold text-foreground">Network Coverage</div>}
      table={table}
    >
      <AppMap
        className="h-full w-full"
        center={[-101.5, 56.2]}
        zoom={3.2}
        minZoom={2}
        maxZoom={18}
        showStyleLoadingOverlay={false}
        deferResize={table.deferResize}
      >
        <MapTableBridge table={table} />
        {availability && (
          <MapFillLayer
            data={availability}
            fillColor={[
              'match',
              ['get', 'technology'],
              '5G',
              CRTC_COVERAGE_COLORS['5G'],
              'LTE',
              CRTC_COVERAGE_COLORS.LTE,
              CRTC_COVERAGE_COLORS.other,
            ]}
            {...CRTC_COVERAGE_PAINT}
            fillOpacity={combinedCoverageOpacity(coverage.length)}
            hoverHtml={networkAvailabilityTooltipHtml}
          />
        )}
        <NetworkDeckOverlay
          base={base}
          visibleTelusLayerIds={visibleTelusLayerIds}
          visibleBellLayerIds={visibleBellLayerIds}
          visibleRogersLayerIds={visibleRogersLayerIds}
          bellRenderMode={bellRenderMode}
          bellDataById={bellDataById}
          rasterView={rasterView}
          cellPixels={Number(cellPixels)}
          showGridLines={showGridLines}
          onGridError={setGridError}
          sourceLevel={sourceLevel}
          crtcLayers={crtcLayers}
        />
        {cellSites.length > 0 && (
          <CellSitePieLayer
            sites={cellSites}
            visibleGroups={visibleSiteGroups}
            filter={siteFilter}
            selected={selectedSite}
            onSelect={setSelectedSite}
          />
        )}
        {crtcLayers
          .filter(({ resource }) => resource.id.includes('major-roads'))
          .map(({ resource, data }) => (
            <MapLineLayer
              key={resource.id}
              sourceKey={resource.id}
              data={data}
              sourceTolerance={0}
              color={CRTC_ROAD_COLOR}
              width={1}
              opacity={0.72}
              hoverHtml={() => mapTooltipHtml({ title: resource.title, subtitle: 'Original saved CRTC road geometry' })}
            />
          ))}
        {key.sections.length > 0 && (
          <MapLegendPanel
            title={legend.title}
            collapsible
            defaultCollapsed="mobile"
            onCollapsedChange={(collapsed) => {
              // Leave room for all the groups above a phone's half-height sheet.
              if (!collapsed) setLegendOpenCount((n) => n + 1)
            }}
            width="md"
            contentClassName="space-y-2"
          >
            <LegendSections sections={key.sections} grouped={legend.grouped} />
          </MapLegendPanel>
        )}
        {rasterView === 'grid' && <NetworkGridNavigation sourceLevel={sourceLevel} table={table.action} />}
      </AppMap>
    </MapSectionLayout>
  )
}
