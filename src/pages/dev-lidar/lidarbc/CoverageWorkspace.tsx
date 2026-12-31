import { useAtomValue } from '@effect/atom-react'
import { shownRead } from '@/lib/state/results'
import { checkCatalogueArea, type CatalogueArea } from '@/lib/lidar/stacCatalogue'
import { catalogueSearchAtom } from '../state/catalogue'
import { noRead } from '../state/reads'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson'
import { Download, FileText } from 'lucide-react'
import { MapTableToolbar } from '@/components/ui/map-toolbar'
import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { basemapStyles, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { MapGeoJsonLayer, MapImageLayer, type MapQuadCoordinates } from '@/components/ui/map-layers'
import { MapSketchLayers, useMapSketch } from '@/components/ui/map-sketch'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import {
  InlineAlert,
  KeyValueRows,
  MapGradientLegendItem,
  MapLegendNote,
  MapLegendPanel,
  MapLegendSection,
  MapSwatch,
  SidebarSection,
} from '@/components/ui/map-panels'
import { ShareBars } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { DEFAULT_LOCALE } from '@/lib/format'
import { fetchJson } from '@/lib/fetchJson'
import { readGeoFiles } from '@/lib/geoFileImport'
import { readCoverageLink } from '@/lib/lidar/coverageLink'
import { sketchPolygon } from '@/lib/geo/mapSketch'
import { AREA_MAX_PARTS as MAX_BLOCKS, type AreaShape, type TileOutline } from '@/lib/lidar/lidarBcArea'
import { downloadOptions, type DataKind } from '@/lib/lidar/lidarBcDownloadPlan'
import { areaCoverage, tileId, type AreaCoverage, type TileCoverage } from '@/lib/lidar/lidarBcAreaCoverage'
import { sampleRgba } from '@/lib/lidar/demFileCoverage'
import { areaChoices, catalogueSizes, joinedArea, type PickedTile } from '@/lib/lidar/lidarBcSelection'
import type { Basemap } from '../basemaps'
import { LidarLayersControl, LidarLayersPane, LidarTerrain } from '../LidarMap'
import { LidarToolLayout } from '../LidarToolLayout'
import { LIDAR_BASE } from '../workspaceTools'
import {
  estimatedBytes,
  formatBytes,
  LIDAR_BC_PORTAL,
  LIDAR_BC_PRODUCTS,
  detailField,
  NO_FILTER,
  storedFile,
  YEAR_STOPS,
  yearColorExpression,
  type LidarBcProduct,
  type LidarBcProductId,
  type LidarBcTile,
  type LonLatBounds,
  type TileFilter,
  productById,
} from '@/lib/lidar/bcLidarIndex'
import {
  isCapped,
  useLidarBcBreakdown,
  useLidarBcCoverage,
  useLidarBcViewTiles,
  useLidarBcYearCounts,
} from './useBcLidarIndex'
import { useDemMeasure, useLidarBcArea, useTileEvidence } from './useLidarBcArea'
import {
  AREA_COLOUR,
  BlocksStep,
  CoverageStep,
  DownloadStep,
  MeasureStep,
  PICKED_COLOUR,
  PLANNED_COLOUR,
  PickedTiles,
  VERDICT_COLOURS,
  formatShare,
  verdictText,
  type AreaBlock,
} from './AreaPanel'

const BC_CENTRE: [number, number] = [-125.4, 54.6]
const count = (n: number) => n.toLocaleString(DEFAULT_LOCALE)
const tilesText = (n: number) => `${count(n)} ${n === 1 ? 'tile' : 'tiles'}`

type TileFeature = Feature<Geometry, LidarBcTile>

function positions(geometry: Geometry): Position[] {
  if (geometry.type === 'Polygon') return geometry.coordinates.flat()
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.flat(2)
  return []
}
function tileCentre(feature: TileFeature): [number, number] {
  const points = positions(feature.geometry)
  if (!points.length) return BC_CENTRE
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
}

function tableColumns(product: LidarBcProduct) {
  return [
    textColumn<TileFeature>('tile', 'Map tile', (row) => row.properties.maptile),
    numberColumn<TileFeature>('year', 'Year', (row) => row.properties.year),
    textColumn<TileFeature>('project', 'Project', (row) => row.properties.oper_name ?? null),
    product.id === 'pointcloud'
      ? numberColumn<TileFeature>('density', 'Density (pts/m²)', (row) => row.properties.density ?? null)
      : textColumn<TileFeature>('spacing', 'Cell size', (row) => row.properties.spacing ?? null),
    textColumn<TileFeature>('projection', 'Projection', (row) => row.properties.projection ?? null),
    textColumn<TileFeature>('file', 'File', (row) => storedFile(product, row.properties).url),
  ]
}

const VERDICT_EXPRESSION = [
  'match',
  ['get', 'verdict'],
  ...Object.entries(VERDICT_COLOURS).flat(),
  '#94a3b8',
] as unknown as string

function bboxOf(shape: AreaShape): [number, number, number, number] {
  const points = (shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates).flat(2)
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** Brings blocks into view: the blocks just added, or the one picked in the list. */
function FitToBlocks({ target }: { target: { shapes: AreaShape[]; n: number } }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !target.shapes.length) return
    const boxes = target.shapes.map(bboxOf)
    const west = Math.min(...boxes.map((b) => b[0])),
      south = Math.min(...boxes.map((b) => b[1])),
      east = Math.max(...boxes.map((b) => b[2])),
      north = Math.max(...boxes.map((b) => b[3]))
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: 60, maxZoom: 15, duration: 600 },
    )
  }, [map, isLoaded, target])
  return null
}

/** The measured samples as a picture over the area. */
function MeasuredLayer({ grid }: { grid: Parameters<typeof sampleRgba>[0] }) {
  const image = useMemo(() => new ImageData(sampleRgba(grid), grid.width, grid.height), [grid])
  return (
    <MapImageLayer
      id="lidarbc-measured"
      layerOrder={4}
      image={image}
      coordinates={grid.corners as MapQuadCoordinates}
      resampling="nearest"
      opacity={1}
    />
  )
}

/** Downloaded files step 4 measures: GeoTIFF rasters and LAS/LAZ point clouds. */
const MEASURABLE = /\.(tiff?|laz|las)$/i

const pickOf = (product: LidarBcProduct, feature: TileFeature | TileOutline): PickedTile => ({
  id: tileId(product.id, feature.properties),
  productId: product.id,
  tile: feature as TileOutline,
})

/**
 * Where BC has LiDAR, which products and grids cover a place, and the files to download, read live
 * from the province's tile index. Files are links only: their host allows no cross-site reads.
 */
export function CoverageWorkspace({ basemap }: { basemap: Basemap }) {
  const [productId, setProductId] = useState<LidarBcProductId>('pointcloud')
  const [filter, setFilter] = useState<TileFilter>(NO_FILTER)
  const year = filter.year
  const changeFilter = (change: Partial<TileFilter>) => {
    setFilter((previous) => ({ ...previous, ...change }))
    setSelected(null)
  }
  const [view, setView] = useState<{ bounds: LonLatBounds; zoom: number } | null>(null)
  /** The tile whose card heads the sidebar. */
  const [selected, setSelected] = useState<PickedTile | null>(null)
  /** Tiles picked to download, in the order picked. */
  const [picked, setPicked] = useState<PickedTile[]>([])
  const pickedIds = useMemo(() => new Set(picked.map((p) => p.id)), [picked])
  const [blocks, setBlocks] = useState<AreaBlock[]>([])
  const [fitTarget, setFitTarget] = useState<{ shapes: AreaShape[]; n: number }>({ shapes: [], n: 0 })
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState('')
  const [importNote, setImportNote] = useState('')
  const [limitNote, setLimitNote] = useState('')
  const [kind, setKind] = useState<DataKind>('dem')
  const [chosenState, setChosenState] = useState<{ coverage: AreaCoverage; kind: DataKind; ids: string[] } | null>(null)
  const [measureShown, setMeasureShown] = useState(true)
  const sketch = useMapSketch()
  const drawingArea = sketch.state.mode === 'drawing'
  const [sheetCollapse, setSheetCollapse] = useState(0)
  const sidebar = useRef<HTMLSpanElement>(null)
  const selectedId = selected?.id
  // A picked tile's card heads the sidebar; bring it into view.
  useEffect(() => {
    if (selectedId != null)
      sidebar.current?.parentElement?.querySelector('[data-map-sidebar-scroll]')?.scrollTo({ top: 0 })
  }, [selectedId])
  const product = LIDAR_BC_PRODUCTS.find((item) => item.id === productId)!
  const selectedProduct = selected ? productById(selected.productId)! : product
  /** All blocks as one area: what the index is read for and what files are measured over. */
  const joined = useMemo<{ shape: AreaShape | null; error: string }>(() => {
    if (!blocks.length) return { shape: null, error: '' }
    try {
      return { shape: joinedArea(blocks.map((b) => ({ label: b.name, shape: b.shape }))), error: '' }
    } catch (error) {
      return { shape: null, error: error instanceof Error ? error.message : 'The blocks could not be joined.' }
    }
  }, [blocks])
  const areaShape = joined.shape
  const areaState = useLidarBcArea(areaShape)
  // Only explicit blocks and picks initiate size lookups. Never query on camera movement.
  const lookup = useMemo(() => {
    const boxes = [...picked, ...(selected ? [selected] : [])].map((p) => bboxOf(p.tile.geometry))
    if (areaShape) boxes.push(bboxOf(areaShape))
    if (!boxes.length) return null
    const area: CatalogueArea = {
      bbox: [
        Math.min(...boxes.map((b) => b[0])),
        Math.min(...boxes.map((b) => b[1])),
        Math.max(...boxes.map((b) => b[2])),
        Math.max(...boxes.map((b) => b[3])),
      ],
    }
    return checkCatalogueArea(area) ? null : area
  }, [areaShape, picked, selected])
  const search = shownRead(useAtomValue(lookup ? catalogueSearchAtom({ area: lookup, attempt: 0 }) : noRead))
  const sizes = useMemo(() => catalogueSizes(search.data), [search.data])
  const measure = useDemMeasure(areaShape)
  const evidence = useTileEvidence(selectedProduct, selected?.tile ?? null)
  const perBlock = useMemo(() => {
    const index = areaState.index
    if (!index || blocks.length < 2) return []
    try {
      return blocks.map((block) => ({ block, coverage: areaCoverage(block.shape, index) }))
    } catch {
      return []
    }
  }, [areaState.index, blocks])
  const options = useMemo(
    () => (areaState.coverage ? downloadOptions(areaState.coverage, kind) : []),
    [areaState.coverage, kind],
  )
  // The recommended option is chosen until the reader chooses; a new check or kind starts again.
  const chosenIds = useMemo(() => {
    if (chosenState && chosenState.coverage === areaState.coverage && chosenState.kind === kind)
      return new Set(chosenState.ids)
    const first = options.find((o) => o.files.length)
    return new Set(first ? [first.id] : [])
  }, [chosenState, areaState.coverage, kind, options])
  const chooseOption = (id: string) => {
    if (!areaState.coverage) return
    const ids = new Set(chosenIds)
    if (ids.has(id)) ids.delete(id)
    else ids.add(id)
    setChosenState({ coverage: areaState.coverage, kind, ids: [...ids] })
  }
  const addBlocks = (added: AreaBlock[]) => {
    const room = Math.max(0, MAX_BLOCKS - blocks.length)
    const kept = added.slice(0, room)
    setLimitNote(
      added.length > room
        ? `${added.length - room} ${added.length - room === 1 ? 'polygon was' : 'polygons were'} left out: up to ${MAX_BLOCKS} blocks are checked at once.`
        : '',
    )
    if (!kept.length) return
    setBlocks((list) => [...list, ...kept])
    setFitTarget((t) => ({ shapes: kept.map((b) => b.shape), n: t.n + 1 }))
  }
  /** A finished drawing becomes a block. */
  const finishDrawing = () => {
    const polygon = sketch.canFinish ? sketchPolygon(sketch.state.points) : null
    sketch.clear()
    if (!polygon) return
    setImportError('')
    const drawn = blocks.filter((b) => b.source === 'Drawn').length + 1
    addBlocks([{ id: crypto.randomUUID(), name: `Drawn block ${drawn}`, source: 'Drawn', shape: polygon }])
  }
  /**
   * Everything dropped or picked, a folder's contents included: block outlines become blocks (a
   * loose shapefile's parts joined by name, `readGeoFiles`), downloaded GeoTIFFs and point clouds go
   * to step 4 to be measured over them, and ArcGIS's index, metadata and lock files are passed over.
   */
  const importBlocks = async (files: File[]) => {
    setImporting(true)
    setImportError('')
    setImportNote('')
    const read = await readGeoFiles(files)
    const added: AreaBlock[] = []
    const failed = [...read.failures]
    for (const { name, collection } of read.collections) {
      try {
        for (const choice of areaChoices(collection))
          added.push({ id: crypto.randomUUID(), name: choice.label, source: name, shape: choice.shape })
      } catch (error) {
        failed.push(`${name}: ${error instanceof Error ? error.message : 'could not be read.'}`)
      }
    }
    const data = read.unread.filter((file) => MEASURABLE.test(file.name))
    const ignored = read.unread.filter((file) => !MEASURABLE.test(file.name))
    if (data.length) measure.run(data)
    setImporting(false)
    setImportError(failed.join(' '))
    setImportNote(
      [
        data.length
          ? `${data.length === 1 ? 'One downloaded file goes' : `${data.length} downloaded files go`} to step 4 to be measured.`
          : '',
        read.passedOver.length
          ? `Passed over ${read.passedOver.length} ArcGIS index, metadata and lock ${read.passedOver.length === 1 ? 'file' : 'files'}.`
          : '',
        ignored.length ? `Not read: ${ignored.map((f) => f.name).join(', ')}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    )
    addBlocks(added)
  }
  const removeBlock = (id: string) => {
    setBlocks((list) => list.filter((b) => b.id !== id))
    setLimitNote('')
  }
  /**
   * A link with an area (`coverageLink.ts`) opens with that area as a block, and with a survey, that
   * survey's point-cloud files chosen once the area is measured. Read once, when the page opens.
   */
  const [link] = useState(() => readCoverageLink(window.location.search))
  const linkSurvey = useRef(link.survey)
  const linkRead = useRef(false)
  useEffect(() => {
    if (linkRead.current) return
    linkRead.current = true
    if (link.error) setImportError(link.error)
    if (!link.area) return
    if (link.survey) setKind('pointcloud')
    const abort = new AbortController()
    setImporting(true)
    fetchJson<FeatureCollection>(link.area, abort.signal)
      .then((collection) => {
        const choices = areaChoices(collection)
        addBlocks(
          choices.map((choice, i) => ({
            id: crypto.randomUUID(),
            name: link.name ? (choices.length > 1 ? `${link.name} ${i + 1}` : link.name) : choice.label,
            source: 'Link',
            shape: choice.shape,
          })),
        )
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return
        setImportError(`The linked area could not be read: ${error instanceof Error ? error.message : 'no answer.'}`)
      })
      .finally(() => setImporting(false))
    // Read once; `addBlocks` only adds to the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    const survey = linkSurvey.current
    const measured = areaState.coverage
    if (!survey || !measured || kind !== 'pointcloud') return
    linkSurvey.current = null
    const id = `pointcloud|${survey}`
    if (options.some((o) => o.id === id)) setChosenState({ coverage: measured, kind, ids: [id] })
    else setImportNote(`The linked survey (${survey.replace('|', ', ')}) lists no point-cloud tiles under this area.`)
  }, [areaState.coverage, kind, options])
  const togglePick = (item: PickedTile) => {
    const had = pickedIds.has(item.id)
    setPicked(had ? picked.filter((p) => p.id !== item.id) : [...picked, item])
    setSelected(had ? (selected?.id === item.id ? null : selected) : item)
  }
  const pickRows = (rows: TileCoverage[]) =>
    setPicked((list) => {
      const have = new Set(list.map((p) => p.id))
      return [
        ...list,
        ...rows
          .filter((row) => !have.has(row.id))
          .map((row) => ({ id: row.id, productId: row.productId, tile: row.tile })),
      ]
    })
  const areaTiles = useMemo<FeatureCollection | null>(() => {
    const rows = areaState.coverage?.tiles.filter((t) => t.productId === product.id)
    if (!rows?.length) return null
    return {
      type: 'FeatureCollection',
      features: rows.map((row) => ({
        type: 'Feature',
        geometry: row.tile.geometry,
        properties: { ...row.tile.properties, verdict: row.verdict, note: verdictText(row) },
      })),
    }
  }, [areaState.coverage, product.id])
  /** Over a raster's tiles, its surveys' point-cloud tiles: the only ground the raster can hold elevations on. */
  const surveyPointClouds = useMemo<FeatureCollection | null>(() => {
    const coverage = areaState.coverage
    if (!coverage || product.id === 'pointcloud') return null
    const surveys = new Set(coverage.tiles.filter((t) => t.productId === product.id).map((t) => t.survey))
    const rows = coverage.tiles.filter((t) => t.productId === 'pointcloud' && surveys.has(t.survey))
    return rows.length
      ? { type: 'FeatureCollection', features: rows.map((row) => ({ ...row.tile, properties: {} })) }
      : null
  }, [areaState.coverage, product.id])
  const blockFeatures = useMemo<FeatureCollection | null>(
    () =>
      blocks.length
        ? {
            type: 'FeatureCollection',
            features: blocks.map((b) => ({ type: 'Feature', geometry: b.shape, properties: { name: b.name } })),
          }
        : null,
    [blocks],
  )
  /** The files of the chosen download options. */
  const plannedFiles = useMemo<FeatureCollection | null>(() => {
    const features = options
      .filter((o) => chosenIds.has(o.id))
      .flatMap((o) => o.files.map((f) => ({ ...f.row.tile, properties: { maptile: f.row.tile.properties.maptile } })))
    return features.length ? { type: 'FeatureCollection', features } : null
  }, [options, chosenIds])
  const pickedCollection = useMemo<FeatureCollection | null>(
    () => (picked.length ? { type: 'FeatureCollection', features: picked.map((p) => p.tile) } : null),
    [picked],
  )
  const coverage = useLidarBcCoverage()
  const years = useLidarBcYearCounts(LIDAR_BC_PRODUCTS)
  const inView = useLidarBcViewTiles(product, view, filter)
  const breakdown = useLidarBcBreakdown(product, filter)
  const total = years.counts[product.id]?.reduce((sum, row) => sum + row.tiles, 0)
  const pointCloud = detailField(product) === 'density'
  const detailLabel = breakdown.details?.find((row) => row.key === filter.detail)?.label
  const shownCoverage = useMemo<FeatureCollection | null>(() => {
    if (!coverage.data || year == null) return coverage.data
    return { ...coverage.data, features: coverage.data.features.filter((f) => Number(f.properties?.YEAR_) === year) }
  }, [coverage.data, year])
  const tiles = useMemo(() => (inView.tiles?.features ?? []) as TileFeature[], [inView.tiles])
  const selectedCollection = useMemo<FeatureCollection | null>(
    () => (selected ? { type: 'FeatureCollection', features: [selected.tile] } : null),
    [selected],
  )
  const choose = (feature: TileFeature | undefined) => {
    setSelected(feature ? pickOf(product, feature) : null)
    if (feature) setSheetCollapse((n) => n + 1)
  }
  /** A click on a tile selects it, or unselects it when it was selected. */
  const clickTile = (feature: TileFeature | TileOutline | undefined) => {
    if (!feature) return
    togglePick(pickOf(product, feature))
    setSheetCollapse((n) => n + 1)
  }
  const tableSources = useMemo(
    () =>
      tiles.length
        ? [
            defineTableSource<TileFeature>({
              id: 'tiles',
              label: `${product.label} tiles in view`,
              shape: 'fill',
              rows: tiles,
              columns: tableColumns(product),
              getRowId: (row) => String(row.properties.OBJECTID),
              getRowCenter: tileCentre,
              exportFileName: `bc-lidar-${product.id}-tiles`,
            }),
          ]
        : [],
    [tiles, product],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selected?.productId === product.id ? String(selected.tile.properties.OBJECTID) : null,
    onSelectRow: (row) => choose(row as TileFeature),
    url: false,
    inlineButton: true,
  })
  const viewBytes = inView.count == null ? null : estimatedBytes(product, inView.count)
  const file = selected ? storedFile(selectedProduct, selected.tile.properties) : null
  const selectedProps = selected?.tile.properties
  const drawing = view != null && view.zoom >= product.minZoom

  return (
    <LidarToolLayout
      toolId="coverage"
      sidebarRef={sidebar}
      label="BC LiDAR coverage map"
      table={table}
      collapseSheetKey={sheetCollapse}
      mobilePeekSubtitle={
        inView.count == null
          ? `${product.label} · ${product.grid}`
          : `${tilesText(inView.count)} in view · ${product.label} ${product.grid}`
      }
      sidebar={
        <>
          {selected && selectedProps && file && (
            <SidebarSection
              title={`Tile ${selectedProps.maptile}`}
              subtitle={`${selectedProduct.label} · ${selectedProduct.grid}`}
              actions={
                <TextButton onClick={() => setSelected(null)} aria-label="Close the tile card">
                  Close
                </TextButton>
              }
            >
              <KeyValueRows
                rows={[
                  { label: 'Acquired', value: selectedProps.year },
                  !!selectedProps.oper_name && { label: 'Project', value: selectedProps.oper_name },
                  !!selectedProps.contract && { label: 'Contract', value: selectedProps.contract },
                  selectedProps.density != null && {
                    label: 'Point density',
                    value: `${selectedProps.density} pts/m²`,
                  },
                  !!selectedProps.spacing && { label: 'Cell size', value: selectedProps.spacing },
                  !!selectedProps.projection && { label: 'Projection', value: selectedProps.projection },
                  { label: 'Format', value: file.format },
                  file.url && sizes.has(file.url)
                    ? { label: 'Catalogue size', value: formatBytes(sizes.get(file.url)!) }
                    : selectedProduct.medianBytes != null && {
                        label: 'Typical size',
                        value: `~${formatBytes(selectedProduct.medianBytes)}`,
                      },
                ]}
              />
              {selectedProduct.id !== 'pointcloud' && (
                <div className="mt-2 text-xs" role="status">
                  {evidence.loading ? (
                    <p className="text-muted-foreground">Checking the survey&rsquo;s point-cloud tiles…</p>
                  ) : evidence.error ? (
                    <p className="text-muted-foreground">Could not check where it has data: {evidence.error}</p>
                  ) : evidence.row?.verdict === 'likely-empty' ? (
                    <InlineAlert tone="warning">
                      Likely an empty file: its survey has no point-cloud tile over this {selectedProduct.grid} tile, so
                      it can hold no elevations.
                    </InlineAlert>
                  ) : evidence.row?.verdict === 'partial' ? (
                    <InlineAlert tone="warning">
                      Elevations over at most {formatShare(evidence.row.withPointClouds ?? 0)} of this tile: its
                      survey&rsquo;s point-cloud tiles cover only that much of it.
                    </InlineAlert>
                  ) : evidence.row?.verdict === 'covered' ? (
                    <p className="text-muted-foreground">Its survey&rsquo;s point-cloud tiles cover the whole tile.</p>
                  ) : evidence.row?.verdict === 'unknown' ? (
                    <p className="text-muted-foreground">
                      Its survey has no point clouds in the index, so where it holds elevations cannot be checked here.
                    </p>
                  ) : null}
                </div>
              )}
              <div className="mt-3 flex flex-col gap-2">
                {file.url && (
                  <Button asChild size="sm" className="w-full">
                    <a href={file.url} download>
                      <Download aria-hidden="true" />
                      Download {file.format} from LidarBC
                    </a>
                  </Button>
                )}
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <TextButton onClick={() => togglePick(selected)}>
                    {pickedIds.has(selected.id) ? 'Unselect' : 'Add to selection'}
                  </TextButton>
                  <TextButton
                    onClick={() =>
                      addBlocks([
                        {
                          id: crypto.randomUUID(),
                          name: `Tile ${selectedProps.maptile} (${selectedProps.year})`,
                          source: `${selectedProduct.label} ${selectedProduct.grid}`,
                          shape: selected.tile.geometry,
                        },
                      ])
                    }
                  >
                    Check it as a block
                  </TextButton>
                </div>
              </div>
              {file.url && file.format === 'LAZ' && (
                <p className="mt-2 text-2xs text-muted-foreground">
                  Then open it in{' '}
                  <Link className="underline underline-offset-2" to={`${LIDAR_BASE}data/`}>
                    Import &amp; data
                  </Link>
                  : a tile this size is read in chunks into a whole-tile overview, with full detail for an area you zoom
                  to.
                </p>
              )}
              {selectedProps.s3RptUrl && (
                <ExternalLink className="mt-2 flex w-fit" href={selectedProps.s3RptUrl}>
                  <FileText className="mr-1 inline size-3.5" aria-hidden="true" />
                  Accuracy report
                </ExternalLink>
              )}
              {file.corrected && (
                <p className="mt-2 text-2xs text-muted-foreground">
                  The index lists this surface model as a .tif, but it is stored as a .laz point file; the link above
                  points at the stored file.
                </p>
              )}
            </SidebarSection>
          )}
          <BlocksStep
            blocks={blocks}
            areaM2={areaState.coverage?.areaM2 ?? null}
            sketch={sketch}
            onFinishDrawing={finishDrawing}
            importing={importing}
            importError={importError || joined.error}
            importNote={importNote}
            limitNote={limitNote}
            onImport={(files) => void importBlocks(files)}
            onRemove={removeBlock}
            onClear={() => {
              setBlocks([])
              setLimitNote('')
              setImportError('')
            }}
            onShow={(block) => setFitTarget((t) => ({ shapes: [block.shape], n: t.n + 1 }))}
          />
          {blocks.length > 0 && (
            <CoverageStep
              state={areaState}
              perBlock={perBlock}
              product={product}
              onProduct={(id) => {
                setProductId(id)
                changeFilter({ detail: null })
              }}
              picked={pickedIds}
              onToggle={(row) => togglePick({ id: row.id, productId: row.productId, tile: row.tile })}
              onPick={pickRows}
              onYear={(y) => changeFilter({ year: y })}
            />
          )}
          <DownloadStep
            sizes={sizes}
            ready={!!areaState.coverage}
            kind={kind}
            onKind={setKind}
            options={options}
            chosen={chosenIds}
            onChoose={chooseOption}
            onPickFiles={(tiles) =>
              setPicked((list) => {
                const have = new Set(list.map((p) => p.id))
                return [...list, ...tiles.filter((t) => !have.has(t.id))]
              })
            }
          />
          <MeasureStep ready={blocks.length > 0} measure={measure} shown={measureShown} onShown={setMeasureShown} />
          <PickedTiles
            sizes={sizes}
            picked={picked}
            onRemove={(id) => {
              setPicked((list) => list.filter((p) => p.id !== id))
              setSelected((current) => (current?.id === id ? null : current))
            }}
            onClear={() => setPicked([])}
            onFocus={(p) => {
              setSelected(p)
              setSheetCollapse((n) => n + 1)
            }}
          />
          <SidebarSection
            title="Product"
            actions={
              <InfoTip label="About the products">
                Point clouds are the original returns (LAZ). The DEM is the bare-earth surface and the DSM the top
                surface, both GeoTIFF. Each is cut to a BCGS grid: a 1:2,500 tile is about 2.6 km², a 1:10,000 tile 41
                km² and a 1:20,000 sheet 164 km². Recent LidarBC acquisitions (2023 on) use 1:2,500 tiles; older
                projects published their rasters on 1:20,000 sheets.
              </InfoTip>
            }
          >
            <div className="space-y-1.5" role="group" aria-label="LiDAR product">
              {LIDAR_BC_PRODUCTS.map((item) => {
                const tilesTotal = years.counts[item.id]?.reduce((sum, row) => sum + row.tiles, 0)
                return (
                  <ToggleRow
                    key={item.id}
                    active={item.id === productId}
                    tone="emerald"
                    label={`${item.label} · ${item.grid}`}
                    description={`${item.format} · ${tilesTotal == null ? '…' : tilesText(tilesTotal)}`}
                    trailing={
                      item.medianBytes == null ? undefined : (
                        <span className="text-2xs tabular-nums text-muted-foreground">
                          ~{formatBytes(item.medianBytes)}
                        </span>
                      )
                    }
                    onClick={() => {
                      setProductId(item.id)
                      // Densities and cell sizes differ between products; the year carries over.
                      changeFilter({ detail: null })
                    }}
                  />
                )
              })}
            </div>
            {years.error && (
              <InlineAlert tone="warning" className="mt-2">
                {years.error}
              </InlineAlert>
            )}
          </SidebarSection>
          <SidebarSection
            title="Acquisition year"
            subtitle={
              year == null
                ? total == null
                  ? undefined
                  : `${tilesText(total)} of ${product.label.toLowerCase()} in BC · select a year to filter`
                : `Showing ${year} only`
            }
            actions={
              year == null ? undefined : <TextButton onClick={() => changeFilter({ year: null })}>All years</TextButton>
            }
          >
            {breakdown.years && breakdown.years.length > 0 && (
              <ShareBars
                aria-label={`${product.label} tiles per year`}
                items={breakdown.years.map((row) => ({ key: String(row.year), label: row.year, values: [row.tiles] }))}
                max={Math.max(...breakdown.years.map((row) => row.tiles))}
                formatValue={count}
                series={[{ className: 'bg-emerald-600' }]}
                selectedKey={year == null ? null : String(year)}
                onSelect={(key) => changeFilter({ year: key == null ? null : Number(key) })}
              />
            )}
          </SidebarSection>
          <SidebarSection
            title={pointCloud ? 'Point density' : 'Cell size'}
            subtitle={
              filter.detail == null
                ? `${pointCloud ? 'Points per m²' : 'Grid cell'} of each tile${year == null ? '' : ` from ${year}`} · select one to filter`
                : `Showing ${detailLabel ?? 'one value'} only${drawing ? '' : ` · tiles draw from zoom ${product.minZoom}`}`
            }
            actions={
              filter.detail == null ? (
                <InfoTip label={pointCloud ? 'About point density' : 'About cell size'}>
                  {pointCloud
                    ? 'The density each tile was flown to, as LidarBC records it for the tile: the points per square metre of the acquisition contract, not a count of the file. Most of BC was flown at 8 pts/m²; the denser tiles are project areas flown for forestry or engineering.'
                    : 'The raster cell size LidarBC records for each tile. Rasters carry no point density: their source point clouds are listed under Point clouds. "Not stated" tiles have a blank cell size in the index.'}{' '}
                  The shaded overview at low zoom is drawn by year only, so this filter shows on the map once tiles
                  draw.
                </InfoTip>
              ) : (
                <TextButton onClick={() => changeFilter({ detail: null })}>
                  {pointCloud ? 'All densities' : 'All sizes'}
                </TextButton>
              )
            }
          >
            {breakdown.details && breakdown.details.length > 0 && (
              <ShareBars
                aria-label={`${product.label} tiles per ${pointCloud ? 'density' : 'cell size'}`}
                labelWidth="4.5rem"
                items={breakdown.details.map((row) => ({ key: row.key, label: row.label, values: [row.tiles] }))}
                max={Math.max(...breakdown.details.map((row) => row.tiles))}
                formatValue={count}
                series={[{ className: 'bg-sky-600' }]}
                selectedKey={filter.detail}
                onSelect={(key) => changeFilter({ detail: key })}
              />
            )}
            {breakdown.error && (
              <InlineAlert tone="warning" className="mt-2">
                {breakdown.error}
              </InlineAlert>
            )}
          </SidebarSection>
          <SidebarSection
            title="In this view"
            actions={
              <InfoTip label="About these sizes">
                The index lists no file sizes, and the file host blocks other sites from reading them, so the size is an
                estimate: tiles × the median {product.label.toLowerCase()} file ({product.medianNote}). Point cloud
                files vary from about 0.26 to 2.8 GB with point density and terrain.
              </InfoTip>
            }
          >
            <StatGroup
              variant="tiles"
              size="sm"
              aria-label="Tiles in this view"
              items={[
                { label: 'Tiles', value: inView.count == null ? '…' : count(inView.count) },
                {
                  label: 'Area covered',
                  value: inView.count == null ? '…' : `${count(Math.round(inView.count * product.cellKm2))} km²`,
                },
                {
                  label: 'Download size',
                  value:
                    viewBytes == null
                      ? product.medianBytes == null
                        ? 'Not measured'
                        : '…'
                      : `≈ ${formatBytes(viewBytes)}`,
                },
              ]}
            />
            {isCapped(inView) && (
              <InlineAlert tone="warning" className="mt-2">
                Showing the first {count(tiles.length)} of {count(inView.count!)} tiles. Zoom in to see them all.
              </InlineAlert>
            )}
            {inView.error && (
              <InlineAlert tone="error" className="mt-2">
                {inView.error}
              </InlineAlert>
            )}
          </SidebarSection>
          <SidebarSection
            title="Source"
            actions={
              <InfoTip label="What this page can and cannot load">
                The tile index is BC's public ArcGIS service, which allows other sites to query it, so this page reads
                it live. The files are on BC's object store, which sends no cross-site (CORS) headers: a browser can
                download them through a link but this page cannot read, preview or size them. They are also not
                cloud-optimized (the LAZ files are not COPC and the GeoTIFFs are not COG), so even with CORS they could
                not be streamed.
              </InfoTip>
            }
          >
            <p className="text-xs leading-5 text-muted-foreground">
              Tile index from LidarBC, queried live. Downloads come straight from the province.
            </p>
            <ExternalLink className="mt-2 flex w-fit text-xs" href={LIDAR_BC_PORTAL}>
              LidarBC download portal
            </ExternalLink>
          </SidebarSection>
        </>
      }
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
          center={BC_CENTRE}
          zoom={4.6}
          onMoveEnd={(state) => setView({ bounds: state.bounds, zoom: state.zoom })}
        >
          <SatelliteImagery visible={basemap === 'satellite'} />
          <LidarTerrain />
          <LidarLayersPane />
          {shownCoverage && (
            <MapGeoJsonLayer
              data={shownCoverage}
              layerOrder={1}
              color={yearColorExpression('YEAR_')}
              fillOpacity={drawing ? 0.08 : 0.35}
              lineWidth={0.8}
              lineOpacity={0.6}
            />
          )}
          {drawing && inView.tiles && (
            <MapGeoJsonLayer
              data={inView.tiles}
              layerOrder={2}
              idProperty="OBJECTID"
              color={yearColorExpression('year')}
              fillOpacity={areaTiles ? 0.06 : 0.35}
              lineWidth={0.8}
              onFeatureClick={
                drawingArea
                  ? undefined
                  : (id) => clickTile(tiles.find((t) => String(t.properties.OBJECTID) === String(id)))
              }
              hoverHtml={(p) =>
                mapTooltipHtml({
                  title: [p.maptile, p.year, p.density != null ? `${p.density} pts/m²` : p.spacing]
                    .filter((part) => part != null && String(part).trim() !== '')
                    .join(' · '),
                })
              }
            />
          )}
          {areaTiles && (
            <MapGeoJsonLayer
              data={areaTiles}
              layerOrder={3}
              idProperty="OBJECTID"
              color={VERDICT_EXPRESSION}
              fillOpacity={0.3}
              lineWidth={1.2}
              lineOpacity={0.9}
              pickPriority={1}
              onFeatureClick={
                drawingArea
                  ? undefined
                  : (id) =>
                      clickTile(
                        areaState.coverage?.tiles.find(
                          (t) => t.productId === product.id && String(t.tile.properties.OBJECTID) === String(id),
                        )?.tile,
                      )
              }
              hoverHtml={(p) =>
                mapTooltipHtml({
                  title: [p.maptile, p.year].filter((part) => part != null && String(part).trim() !== '').join(' · '),
                  subtitle: String(p.note ?? ''),
                })
              }
            />
          )}
          {surveyPointClouds && (
            <MapGeoJsonLayer
              data={surveyPointClouds}
              layerOrder={3.5}
              color={VERDICT_COLOURS.covered}
              fillOpacity={0.35}
              lineWidth={1}
              lineOpacity={0.9}
            />
          )}
          {measure.result && measureShown && <MeasuredLayer grid={measure.result.grid} />}
          {plannedFiles && (
            <MapGeoJsonLayer
              data={plannedFiles}
              layerOrder={4.5}
              color={PLANNED_COLOUR}
              fillOpacity={0}
              lineWidth={2.5}
              lineOpacity={1}
            />
          )}
          {blockFeatures && (
            <MapGeoJsonLayer
              data={blockFeatures}
              layerOrder={5}
              color={AREA_COLOUR}
              fillOpacity={0}
              lineWidth={2.5}
              lineOpacity={1}
              hoverHtml={(p) => mapTooltipHtml({ title: String(p.name ?? 'Block') })}
            />
          )}
          {pickedCollection && (
            <MapGeoJsonLayer
              data={pickedCollection}
              layerOrder={6}
              color={PICKED_COLOUR}
              fillOpacity={0.12}
              lineWidth={2.5}
              lineOpacity={1}
            />
          )}
          {selectedCollection && (
            <MapGeoJsonLayer
              data={selectedCollection}
              layerOrder={7}
              color="#e11d48"
              fillOpacity={0}
              lineWidth={3}
              lineOpacity={1}
            />
          )}
          <FitToBlocks target={fitTarget} />
          <MapSketchLayers
            shape="polygon"
            mode={sketch.state.mode}
            points={sketch.state.points}
            cursor={sketch.cursor}
            onAdd={sketch.add}
            onFinish={finishDrawing}
            onCursor={sketch.setCursor}
            onRemoveLast={sketch.undo}
            testId="lidarbc-area"
          />
          <MapTableBridge table={table} />
        </Map>
        <MapTableToolbar table={table.action} />
        {coverage.error && (
          <div className="absolute inset-x-2 top-14 z-20 md:left-2 md:right-auto md:max-w-sm">
            <InlineAlert tone="error" title="Could not load BC's LiDAR coverage">
              {coverage.error}{' '}
              <button type="button" className="underline" onClick={coverage.retry}>
                Retry
              </button>
            </InlineAlert>
          </div>
        )}
        <MapLegendPanel
          title="Acquisition year"
          description={`${product.label} · ${product.grid}${inView.loading ? ' · loading…' : ''}`}
          collapsible
          defaultCollapsed="mobile"
          width="sm"
          aria-label="BC LiDAR coverage legend"
        >
          <MapGradientLegendItem
            colors={YEAR_STOPS.map(([, colour]) => colour)}
            ticks={[String(YEAR_STOPS[0][0]), String(YEAR_STOPS[YEAR_STOPS.length - 1][0])]}
          />
          <MapLegendNote className="mt-1.5">
            {drawing
              ? 'Boxes are tiles; click one to select it, again to unselect.'
              : 'Shaded: LiDAR coverage. Zoom in for tiles.'}
          </MapLegendNote>
          {blockFeatures && (
            <MapLegendSection
              title="Under your blocks"
              className="mt-2 border-t pt-2"
              aria-label="Tiles under your blocks"
            >
              {(
                [
                  ...(areaTiles
                    ? product.id === 'pointcloud'
                      ? [[VERDICT_COLOURS.listed, 'Point-cloud tile', 'square']]
                      : [
                          [VERDICT_COLOURS.covered, 'Data throughout', 'square'],
                          [VERDICT_COLOURS.partial, 'Data in part only', 'square'],
                          [VERDICT_COLOURS['likely-empty'], 'Likely empty here', 'square'],
                          [VERDICT_COLOURS.unknown, 'Cannot check', 'square'],
                        ]
                    : []),
                  ...(surveyPointClouds
                    ? [[VERDICT_COLOURS.covered, 'The survey’s point clouds: data possible', 'square']]
                    : []),
                  [AREA_COLOUR, 'Your blocks', 'line'],
                  ...(plannedFiles ? [[PLANNED_COLOUR, 'Files to download (step 3)', 'line']] : []),
                  ...(pickedCollection ? [[PICKED_COLOUR, 'Selected tiles', 'line']] : []),
                ] as [string, string, 'square' | 'line'][]
              ).map(([colour, label, shape]) => (
                <p key={label} className="flex items-center gap-1.5 text-xs">
                  <MapSwatch color={colour} shape={shape} />
                  {label}
                </p>
              ))}
            </MapLegendSection>
          )}
        </MapLegendPanel>
      </div>
    </LidarToolLayout>
  )
}
