/**
 * What the LiDAR tools hand to a map saved as a web page (`docs/map-html.md`, **Grids and point clouds**): the cells
 * and returns behind what they draw. Every tool builds its list here, so one kind of grid is named, coloured and
 * measured one way.
 */
import type { LidarControl } from 'maplibre-gl-lidar'
import { gridOfPieces, gridOfWindows, gridOnCrs } from '@/lib/mapHtml/crsGrid'
import type { CarriedCloud, CarriedGrid, CloudColouring } from '@/lib/mapHtml/carried'
import { localFrame } from '@/lib/geo/sceneCamera'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { DIFFERENCE_CLASSES, type LidarGrid } from '@/lib/lidar/chmMapComparison'
import { readAnalysisGrid } from '@/lib/lidar/sourceGrids'
import { outputNames, type FolderTile, type TileRecord } from '@/lib/lidar/tileChmFolder'
import { cellValue } from '@/lib/rasterSources/style'
import type { RasterStyle } from '@/lib/rasterSources/types'
import { heatmapSamples, HEATMAP_COLORS, type CanopyHeatmaps, type HeatmapKey } from './canopyHeatmaps'
import { DETAIL_LAYER, loadHeightDetail, maskEligible } from './heightDetail'
import { RASTER_RAMP_HEX } from './imports/raster'
import type { RasterLayer } from './imports/types'
import { heightColor } from './change/layers'
import { flights, type Tile, type View } from './change/surveys'
import type { MapSide } from './chmMaps/useChmMapComparison'
import type { Surface } from './inventory/property/grid'
import type { Terrain } from './inventory/property/terrain'
import type { ChmFolder } from './tileChm/chmFolderAccess'
import { regionalValues, type RegionalLayer } from './regional/layers'
import { treePointVertices, type PointAppearance } from './treePointLayer'
import type { TreeCrop } from './treeIsolation'
import { GROUND_CLASSES, type AnalysisSummary, type RasterKey } from './types'
import { GROUND_COLORS } from '@/lib/lidar/groundClasses'

/**
 * What an imported grid measures, from its name and its values: a file says nothing of it itself. Unsure, it says
 * nothing, and the grid keeps a chart and a legend of its own.
 */
export function measureOf(name: string, minimum: number, maximum: number): { quantity?: string; unit?: string } {
  const words = name.toLowerCase().replace(/[^a-z0-9%]+/g, ' ')
  const says = (pattern: RegExp) => pattern.test(words)
  if (says(/slope/)) return { quantity: 'slope', unit: says(/pct|percent|%/) ? '%' : says(/deg/) ? '°' : '' }
  if (says(/cover|density/) && minimum >= 0 && maximum <= 100)
    return { quantity: 'cover', unit: maximum > 1 ? '%' : '' }
  // Metres, going by what heights and elevations in metres can be; in feet they would mostly not fit.
  if (says(/\bn?chm(\d+m)?\b|canopy|height|\bndsm(\d+m)?\b/) && minimum > -20 && maximum < 110)
    return { quantity: 'height', unit: 'm' }
  if (says(/\bd[tse]m(\d+m)?\b|elev|terrain|ground|surface/) && minimum > -500 && maximum < 6200)
    return { quantity: 'elevation', unit: 'm' }
  return {}
}

export function importedGrid(layer: RasterLayer): CarriedGrid {
  return {
    ...gridOnCrs(Number(layer.source.crs.replace('EPSG:', '')), layer.nativeBounds, layer.width, layer.height),
    ...(layer.lidarProduct === 'confidence' ? {} : measureOf(layer.name, layer.minimum, layer.maximum)),
    id: layer.id,
    label: layer.name.replace(/\.tiff?(\.gz)?$/i, ''),
    layers: [`import-${layer.id}-raster`],
    opacity: layer.opacity,
    style:
      layer.lidarProduct === 'confidence'
        ? {
            kind: 'categories',
            categories: GROUND_CLASSES.map((label, i) => ({ value: i + 1, label, color: GROUND_COLORS[i] })),
          }
        : { kind: 'ramp', min: layer.minimum, max: layer.maximum, colors: RASTER_RAMP_HEX },
    read: () => layer,
  }
}

const COLOURING: Record<string, CloudColouring> = {
  elevation: 'z',
  intensity: 'strength',
  classification: 'kind',
  rgb: 'rgb',
}

/** The canvas a GeoLibre control draws its points on: nothing on it but the clouds. */
export function controlCanvas(control: LidarControl | null) {
  const deck = control?.getDeckOverlay() as unknown as
    | { _overlay?: { _deck?: { getCanvas(): HTMLCanvasElement | null } } }
    | undefined
  return deck?._overlay?._deck?.getCanvas()
}

/** The clouds a GeoLibre control holds: of a streamed one, the returns it has loaded for this view. */
export function controlClouds(control: LidarControl | null, label?: string): CarriedCloud[] {
  if (!control) return []
  const state = control.getState()
  return control.getPointClouds().flatMap((info) => {
    const data = control.getPointCloudData(info.id)
    if (!data) return []
    // Room kept for a part still on its way holds no returns.
    const ranges = data.nodeRanges ?? [{ start: 0, count: data.pointCount }]
    const count = ranges.reduce((sum, range) => sum + range.count, 0)
    const column = <T extends ArrayLike<number>>(values: T, size = 1, from = 0, step = size) => {
      const out = new Float64Array(count * size)
      let next = 0
      for (const { start, count: held } of ranges)
        for (let i = start; i < start + held; i++)
          for (let n = 0; n < size; n++) out[next++] = values[i * step + from + n]
      return out
    }
    const [lng, lat, up] = data.coordinateOrigin
    const scheme = typeof state.colorScheme === 'string' ? state.colorScheme : 'elevation'
    return {
      id: info.id,
      label: label ?? info.name.replace(/\.(copc\.)?la[sz]$/i, ''),
      ...(count < info.pointCount ? { detail: 'The returns loaded for the view it was saved from.' } : {}),
      count,
      base: state.zOffsetEnabled ? -(state.zOffset ?? 0) : 0,
      colouring: COLOURING[scheme] ?? 'z',
      pointSize: state.pointSize,
      hidden: [...control.getHiddenClassifications()],
      read: () => ({
        lng: column(data.positions, 1, 0, 3).map((value) => value + lng),
        lat: column(data.positions, 1, 1, 3).map((value) => value + lat),
        z: column(data.positions, 1, 2, 3).map((value) => value + up),
        kind: data.hasClassification && data.classifications ? column(data.classifications) : null,
        strength: data.hasIntensity && data.intensities ? column(data.intensities) : null,
        rgb: data.hasRGB && data.colors ? column(data.colors, 3, 0, 4) : null,
      }),
    }
  })
}

/** The returns cut out for one tree or one plot, in the colours the page gives them. */
export function cropCloud(
  crop: TreeCrop,
  layer: string,
  onTerrain: boolean,
  appearance?: PointAppearance,
): CarriedCloud {
  return {
    id: `crop-${crop.id}`,
    label: 'Isolated returns',
    layers: [layer],
    count: crop.points.length,
    base: onTerrain ? 0 : crop.ground_m,
    colouring: 'rgb',
    ...(appearance?.colour === 'black'
      ? {}
      : { rgbLabel: appearance?.colour === 'segment' ? 'Tree' : 'Height above ground' }),
    pointSize: Math.max(2, (appearance?.pointSize ?? 2.5) * 2),
    read: () => {
      const { vertices } = treePointVertices(crop, appearance)
      const { points } = crop
      return {
        lng: points.map(({ lon }) => lon),
        lat: points.map(({ lat }) => lat),
        z: points.map(({ z }) => z),
        kind: points.map(({ classification }) => classification),
        rgb: Float64Array.from({ length: points.length * 3 }, (_, i) =>
          Math.round(vertices[Math.floor(i / 3) * 6 + 3 + (i % 3)] * 255),
        ),
      }
    },
  }
}

const SOURCE_GRIDS: { file: string; raster?: RasterKey; label: string; quantity: string; unit: string }[] = [
  { file: 'height-1m.tif', raster: 'height', label: 'Height above ground', quantity: 'height', unit: 'm' },
  { file: 'dtm-1m.tif', raster: 'terrain', label: 'Ground elevation', quantity: 'elevation', unit: 'm' },
  {
    file: 'ground-confidence.tif',
    raster: 'confidence',
    label: 'Terrain confidence',
    quantity: 'ground confidence',
    unit: 'class',
  },
  { file: 'dsm-1m.tif', label: 'Surface elevation', quantity: 'elevation', unit: 'm' },
  { file: 'slope.tif', raster: 'slope', label: 'Ground slope', quantity: 'slope', unit: '°' },
  { file: 'elevated-first-return-cover.tif', raster: 'cover', label: 'Cover over 2 m', quantity: 'cover', unit: '%' },
  {
    file: 'ground-support-distance.tif',
    raster: 'support',
    label: 'Distance to a ground return',
    quantity: 'support',
    unit: 'm',
  },
]

/** The analysed tile's 1 m grids. The one on the map goes in, with heights and the ground; the others are offered. */
export function analysisGrids(
  summary: AnalysisSummary,
  base: string,
  shown: RasterKey | null,
  opacity: number,
): CarriedGrid[] {
  const { crs, bounds_utm: bounds, width, height } = summary
  if (!crs || !bounds || !width || !height) return []
  const place = gridOnCrs(Number(crs.replace('EPSG:', '')), bounds, width, height)
  return SOURCE_GRIDS.flatMap(({ file, raster, ...rest }): CarriedGrid[] => {
    const look = raster ? summary.rasters[raster] : summary.rasters.terrain
    if (!look) return []
    return [
      {
        ...place,
        ...rest,
        id: file.replace('.tif', ''),
        detail: '1 m cells',
        layers: raster ? [`analysis-${raster}`] : [],
        opacity,
        ...(raster === shown || raster === 'height' || raster === 'terrain' ? {} : { optional: true }),
        style:
          raster === 'confidence'
            ? {
                kind: 'categories',
                categories: GROUND_CLASSES.map((label, i) => ({ value: i + 1, label, color: look.colors[i] })),
              }
            : { kind: 'ramp', min: look.min, max: look.max, colors: look.colors },
        read: () => readAnalysisGrid(base, file, fetch),
      },
    ]
  })
}

/** The canopy workflow's own grid: heights at 1 m with roofs left out, or cover as the page samples it. */
export function heatmapGrid(
  data: CanopyHeatmaps,
  key: HeatmapKey,
  summary: AnalysisSummary,
  base: string,
  opacity: number,
): CarriedGrid | null {
  const style = { kind: 'ramp' as const, min: 0, max: key === 'height' ? 40 : 100, colors: HEATMAP_COLORS }
  const layers = [`canopy-heatmap-${key}`, ...(key === 'height' ? [DETAIL_LAYER] : [])]
  if (key === 'height') {
    const { crs, bounds_utm: bounds, width, height } = summary
    if (!crs || !bounds || !width || !height) return null
    return {
      ...gridOnCrs(Number(crs.replace('EPSG:', '')), bounds, width, height),
      ...{ id: 'canopy-height', label: 'Canopy height', detail: '1 m cells, roofs left out' },
      ...{ quantity: 'height', unit: 'm', layers, style, opacity },
      read: async () => {
        const { grid, mask } = await loadHeightDetail(base, summary.source_sha256)
        return {
          values: grid.values.map((value, i) => (maskEligible(mask, i) && value !== grid.noData ? value : NaN)),
        }
      },
    }
  }
  const over = key === 'density2' ? 2 : 5
  return {
    ...gridOnCrs(3857, data.grid.bounds_mercator, data.grid.width, data.grid.height),
    ...{ id: `cover-${over}`, label: `Canopy cover over ${over} m`, detail: `In a ${data.density_window_m} m window` },
    ...{ quantity: 'cover', unit: '%', layers, style, opacity },
    read: () => ({ values: heatmapSamples(data, key) }),
  }
}

/** BC Albers on NAD83(CSRS), which the regional layers are published in. */
const REGIONAL_EPSG = 3153

export function regionalCarried(layer: RegionalLayer, opacity: number): CarriedGrid {
  const { id, title, unit, width, height, left, top, resolution } = layer
  const quantity = id === 'bem' ? 'elevation' : id === 'chm' ? 'height' : unit === '%' ? 'cover' : id
  return {
    ...gridOnCrs(REGIONAL_EPSG, [left, top - height * resolution, left + width * resolution, top], width, height),
    ...{
      id: `regional-${id}`,
      label: title,
      detail: `${resolution} m cells`,
      quantity,
      layers: ['regional-grid'],
      opacity,
    },
    unit: unit === 'index' || unit === 'fraction' ? '' : unit,
    style: { kind: 'ramp', min: layer.min, max: layer.max, colors: layer.colors },
    read: async () => ({ values: await regionalValues(layer, new AbortController().signal) }),
  }
}

const CANOPY_HEIGHT = { quantity: 'height', unit: 'm' }

/** The analysed tile's heights as the comparison with published maps measures them. */
export function lidarSideGrid({ epsg, bounds, width, height, heights }: LidarGrid, style: RasterStyle): CarriedGrid {
  return {
    ...gridOnCrs(epsg, bounds, width, height),
    ...{ id: 'lidar', label: 'LiDAR, 1 m', detail: 'Highest return less ground', layers: ['chm-lidar'] },
    ...{ ...CANOPY_HEIGHT, style, opacity: 0.9 },
    read: () => ({ values: heights }),
  }
}

/** A published canopy map over the tile on its own cells, and what the page subtracts from it in 10 m blocks. */
export function publishedGrids(id: string, side: MapSide, lidar: LidarGrid, style: RasterStyle): CarriedGrid[] {
  const { source, windows, pictures, comparison } = side
  const { values, width, height } = comparison.difference
  const [west, , , north] = lidar.bounds
  const none = new Set(source.values?.nodata)
  return [
    {
      ...gridOfWindows(windows, (raw) => (none.has(raw) ? NaN : cellValue(raw, source.values))),
      ...{ id, label: source.label, detail: source.detail, credit: source.credit },
      ...{ ...CANOPY_HEIGHT, style: source.style ?? style, opacity: 0.9 },
      layers: pictures.map((_, i) => `chm-${id}-${i}`),
    },
    {
      ...gridOnCrs(
        lidar.epsg,
        [west, north - height * comparison.blockM, west + width * comparison.blockM, north],
        width,
        height,
      ),
      ...{ id: `${id}-difference`, label: `${source.label} less LiDAR`, detail: `${comparison.blockM} m block means` },
      ...{ quantity: 'height difference', unit: 'm', layers: [`chm-${id}-difference`], opacity: 0.9 },
      credit: source.credit,
      style: {
        kind: 'classes',
        classes: DIFFERENCE_CLASSES.map(({ min, max, color, label }) => ({
          ...(Number.isFinite(min) ? { min } : {}),
          ...(Number.isFinite(max) ? { max } : {}),
          ...{ color, label },
        })),
      },
      read: () => ({ values }),
    },
  ]
}

/** The canopy models made from a folder of tiles, joined where they share a coordinate system and a cell size. */
export function tileModelGrids(
  folder: Pick<ChmFolder, 'read'>,
  made: readonly { tile: Pick<FolderTile, 'name'>; record: TileRecord }[],
  style: RasterStyle,
): CarriedGrid[] {
  const sheets = new Map<string, typeof made>()
  for (const one of made) {
    const { epsg, grid } = one.record
    if (!epsg) continue
    // Tiles off the same whole cells cannot share rows and columns.
    const offset = [grid.west, grid.north].map((edge) => (((edge / grid.cellM) % 1) + 1).toFixed(3))
    const key = [epsg, grid.cellM, ...offset].join()
    sheets.set(key, [...(sheets.get(key) ?? []), one])
  }
  return [...sheets.values()].map((sheet, i) => {
    const [{ record }] = sheet
    return {
      ...gridOfPieces(
        record.epsg!,
        [record.grid.cellM, record.grid.cellM],
        sheet.map(({ tile, record: { grid } }) => ({
          ...{ west: grid.west, north: grid.north, width: grid.width, height: grid.height },
          cells: async () => {
            const { tif } = outputNames(tile)
            const file = await folder.read(tif)
            if (!file) throw Error(`${tif} is no longer in the folder`)
            const { fromBlob } = await openGeoTiffModule()
            const image = await (await fromBlob(file)).getImage()
            return (await image.readRasters({ interleave: true })) as unknown as ArrayLike<number>
          },
        })),
      ),
      ...{ id: `tiles-${i}`, label: sheets.size > 1 ? `Canopy height ${i + 1}` : 'Canopy height' },
      detail: `${sheet.length} ${sheet.length === 1 ? 'tile' : 'tiles'}, ${record.grid.cellM} m cells`,
      ...{ ...CANOPY_HEIGHT, style, opacity: 0.9 },
      layers: sheet.map(({ tile }) => `tile-chm-${outputNames(tile).tif}`),
    }
  })
}

/** Steps between `breaks` in a page's own colours, one more colour than breaks. */
const steps = (breaks: readonly number[], colors: readonly string[], unit: string): RasterStyle => ({
  kind: 'classes',
  classes: colors.map((color, i) => ({
    ...(i ? { min: breaks[i - 1] } : {}),
    ...(i < breaks.length ? { max: breaks[i] } : {}),
    ...{ color, label: i < breaks.length ? `≤ ${breaks[i]} ${unit}` : `> ${breaks[i - 1]} ${unit}` },
  })),
})

/** BC Albers on NAD83, which the property tool works in. */
const PROPERTY_EPSG = 3005

/** The page's colours for the surface with its trees, low to high. */
const SURFACE_COLOURS = ['#163840', '#1c5e56', '#378a6c', '#78b771', '#c1d793', '#f1eedc']

/** A property's 1 m surfaces. The map draws at most one of them, `shown`, as `layer`; the others go along. */
export function propertyGrids(
  surface: Surface,
  terrain: Terrain,
  shown: string | undefined,
  layer: string,
  { canopy, slope }: Record<'canopy' | 'slope', { breaks: readonly number[]; colors: readonly string[] }>,
): CarriedGrid[] {
  const { x, y, width, height, ground } = surface
  const place = gridOnCrs(PROPERTY_EPSG, [x, y - height, x + width, y], width, height)
  const grid = (raster: string, rest: Pick<CarriedGrid, 'label' | 'quantity' | 'unit' | 'style' | 'read'>) => ({
    ...{ ...place, ...rest, id: raster, detail: '1 m cells' },
    layers: raster === shown ? [layer] : [],
  })
  let low = Infinity,
    high = -Infinity
  for (const z of ground ?? [])
    if (Number.isFinite(z)) {
      low = Math.min(low, z)
      high = Math.max(high, z)
    }
  return [
    grid('chm', {
      ...{ ...CANOPY_HEIGHT, label: 'Canopy height', style: steps(canopy.breaks, canopy.colors, 'm') },
      read: () => ({ values: surface.canopy }),
    }),
    ...(ground && high > low
      ? [
          // Not the page's relief picture, which shows shade and contours rather than elevations.
          grid('elevation', {
            ...{ label: 'Ground elevation', quantity: 'elevation', unit: 'm' },
            style: { kind: 'ramp', min: low, max: high, colors: RASTER_RAMP_HEX },
            read: () => ({ values: ground }),
          }),
          grid('dsm', {
            ...{ label: 'Surface elevation', quantity: 'elevation', unit: 'm' },
            style: { kind: 'ramp', min: low, max: high + 25, colors: SURFACE_COLOURS },
            read: () => ({ values: ground.map((z, i) => z + surface.canopy[i]) }),
          }),
        ]
      : []),
    ...(terrain
      ? [
          grid('slope', {
            ...{ label: 'Ground slope', quantity: 'slope', unit: '%' },
            style: steps(slope.breaks, slope.colors, '%'),
            read: () => ({ values: terrain.slope }),
          }),
        ]
      : []),
  ]
}

/** Both surveys of one site: heights a reader can compare and subtract, the ground, and the sampled returns. */
export function surveyData(
  tile: Tile,
  shown: Pick<View, 'flight' | 'surface'>,
): {
  grids: CarriedGrid[]
  clouds: CarriedCloud[]
} {
  const frame = localFrame(tile.site)
  const place = (east: number, north: number) => frame.point(east, north).toArray() as [number, number]
  const cells = 200
  const sheet = {
    ...{ width: cells, height: cells, cell: [1, 1] as const },
    corners: [place(-100, 100), place(100, 100), place(100, -100), place(-100, -100)],
  }
  /** The tile's rows run north from its south edge; a grid's run south. */
  const fromNorth = (value: (col: number, row: number) => number) => ({
    values: Float32Array.from({ length: cells * cells }, (_, i) => value(i % cells, cells - 1 - Math.floor(i / cells))),
  })
  const height = (scan: Tile['scans'][number], i: number) => (scan.canopy[i] < 0 ? NaN : scan.canopy[i] / 100)
  return {
    grids: [
      ...tile.scans.flatMap((scan, flight): CarriedGrid[] => [
        {
          ...{ ...sheet, ...CANOPY_HEIGHT, id: `height-${flight}`, label: `Height, ${flights[flight].label}` },
          detail: 'Highest return in each 1 m cell',
          layers: shown.surface === 'height' && shown.flight === flight ? ['ground'] : [],
          style: {
            kind: 'ramp',
            min: 0,
            max: 35,
            colors: ['#98836a', '#eda554', '#237d6c', '#4db183', '#b8de91', '#fcf1ad'],
          },
          read: () => fromNorth((col, row) => height(scan, row * cells + col)),
        },
        {
          ...{ ...sheet, id: `ground-${flight}`, label: `Ground, ${flights[flight].label}` },
          ...{ quantity: 'elevation', unit: 'm', layers: [], optional: true },
          style: { kind: 'ramp', min: tile.z - 20, max: tile.z + 60, colors: RASTER_RAMP_HEX },
          read: () =>
            fromNorth((col, row) => {
              const z = scan.ground[row * (cells + 1) + col]
              return z === -32768 ? NaN : z / 100 + tile.z
            }),
        },
      ]),
      {
        ...{ ...sheet, id: 'change', label: 'Height change, 2021 less 2018' },
        layers: shown.surface === 'change' ? ['ground'] : [],
        ...{ quantity: 'height difference', unit: 'm' },
        style: { kind: 'ramp', min: -10, max: 10, colors: ['#bb4a27', '#f8b66e', '#e8e6d3', '#5cb9ae', '#14647d'] },
        read: () =>
          fromNorth((col, row) => height(tile.scans[1], row * cells + col) - height(tile.scans[0], row * cells + col)),
      },
    ],
    clouds: tile.scans.map(({ points }, flight) => ({
      id: `returns-${flight}`,
      label: `Returns, ${flights[flight].label}`,
      detail: 'A sample of the survey’s returns',
      // Never empty: a cloud without layers of its own is taken to be on the map.
      layers: shown.flight === flight ? ['returns', 'detail', 'measured-returns'] : ['none'],
      count: points.length / 4,
      base: tile.z,
      colouring: 'rgb',
      rgbLabel: 'Height above ground',
      pointSize: 2.6,
      read: () => {
        const count = points.length / 4
        const lng = new Float64Array(count),
          lat = new Float64Array(count),
          z = new Float64Array(count),
          rgb = new Uint8Array(count * 3)
        for (let i = 0; i < count; i++) {
          const [x, y] = place(points[i * 4] / 100, points[i * 4 + 1] / 100)
          lng[i] = x
          lat[i] = y
          z[i] = points[i * 4 + 2] / 100 + tile.z
          rgb.set(heightColor(points[i * 4 + 3] / 100), i * 3)
        }
        return { lng, lat, z, rgb }
      },
    })),
  }
}

/** What the workflow and analysis layers are called, where their ids do not say it. */
export const ANALYSIS_LAYER_NAMES = {
  'workflow-gaps': 'Canopy gaps',
  'workflow-plots': 'Plots',
  'workflow-plot-lines': 'Plots',
  'workflow-clearance': 'Clearance',
  'workflow-forest': 'Crowns and stands',
  'workflow-forest-lines': 'Crowns and stands',
  'workflow-tree-tops': 'Treetops',
  'workflow-selected': 'Selected',
  'analysis-crowns': 'Crown regions',
  'roofs-fill': 'Building outlines',
  'roofs-line': 'Building outlines',
  trees: 'Tree candidates',
  'reference-area': 'Reference area',
  'reference-trees': 'Reference trees',
  'stand-trees': 'Tree crowns',
  'stand-trees-lines': 'Tree crowns',
  'stand-gaps': 'Canopy gaps',
  'stand-plots': 'Plots',
  'stand-plots-lines': 'Plots',
  'stand-clearance-lines': 'Clearance',
  'explorer-plots-casing': '3D explorer plots',
  'explorer-plots-line': '3D explorer plots',
  'explorer-plots-hit': '3D explorer plots',
}
