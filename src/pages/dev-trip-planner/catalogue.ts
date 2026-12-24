/**
 * The data layers the trip planner offers: what each shows, its key, where it is previewed, who
 * publishes it, and how it is drawn and read. Every one is an open source that covers BC; what has no
 * open source here is listed in `NOT_OPEN`, so the page can say so. DOM and network free, apart from
 * the loaders a layer is given.
 */
import type { LucideIcon } from 'lucide-react'
import {
  Bird,
  CloudFog,
  CloudRain,
  CloudSun,
  Construction,
  Flame,
  FlameKindling,
  Leaf,
  Moon,
  Mountain,
  Route,
  Shrub,
  Signal,
  Snowflake,
  Sparkles,
  Thermometer,
  Trees,
  TriangleAlert,
  Truck,
  Footprints,
  Waves,
  Waypoints,
  Wind,
} from 'lucide-react'
import type { KeySwatchSpec } from '@pgmaps/geo-toolkit/ui/key-swatch'
import type { MapStyleValue } from '@/components/ui/map-layers'
import { GEOMET_CREDIT } from '@/lib/weather/geomet'
import { databcIdentifyUrl, databcTiles, type DrawRule } from './databcStyle'
import { loadCellSignal, loadConstruction, loadRoadConditions, loadSteepGrades } from './loaders'

type Point = readonly [number, number]
type Row = Record<string, unknown>

/** A choice a layer offers in its legend, such as how many years of fires. */
export interface LayerChoice {
  label: string
  options: readonly { value: string; label: string }[]
  initial: string
}

export type LayerDrawing =
  | {
      kind: 'tiles'
      tiles: (choice: string) => string
      minZoom: number
      maxZoom: number
      tileSize: number
      opacity: number
      /** What is under a point, from the layer's own service. Absent when it can only draw. */
      ask?: (point: Point, zoom: number, choice: string) => string
      say?: (row: Row) => string | null
    }
  | {
      /** A GeoMet layer with its own times: a forecast, or radar's last hours. */
      kind: 'timed'
      layer: string
      style: string
      opacity: number
      /** Drawn over it at the same hour. */
      over?: { layer: string; style: string }
      smooth?: boolean
      say: (value: number) => string | null
    }
  | {
      kind: 'features'
      load: (signal: AbortSignal) => Promise<GeoJSON.FeatureCollection>
      color: MapStyleValue<string>
      width?: MapStyleValue<number>
      radius?: MapStyleValue<number>
      fillOpacity?: number
      /** Read again this often while shown. */
      refreshMs?: number
      say: (properties: Row) => string | null
    }
  | { kind: 'aurora'; opacity: number; say: (percent: number) => string }

export interface TripLayer {
  id: string
  label: string
  group: 'Around the road' | 'Weather'
  icon: LucideIcon
  key: KeySwatchSpec
  low?: string
  high?: string
  description: string
  shows: string
  preview: { place: string; at: Point; zoom: number }
  source: string
  updated: string
  /** Nothing is drawn from further out. */
  minZoom?: number
  choice?: LayerChoice
  credit: string
  /** More words a search should find it by. */
  also?: string
  draw: LayerDrawing
}

const text = (value: unknown) => (value === null || value === undefined ? '' : String(value).trim())
const hectares = (value: unknown) => {
  const n = Number(value)
  return Number.isFinite(n) ? `${n < 10 ? n.toFixed(1) : Math.round(n).toLocaleString('en-CA')} ha` : ''
}
const titled = (value: string) =>
  value === value.toUpperCase() ? value.toLowerCase().replace(/(^|[\s(/.-])\p{L}/gu, (c) => c.toUpperCase()) : value
const parts = (...values: (string | false | null | undefined)[]) => values.filter(Boolean).join(' · ') || null

function databc(
  layer: string,
  rules: readonly DrawRule[],
  options: {
    minZoom: number
    opacity?: number
    fields: readonly string[]
    say: (row: Row) => string | null
    filter?: (choice: string) => string | undefined
  },
): LayerDrawing {
  const { minZoom, opacity = 1, fields, say, filter = () => undefined } = options
  return {
    kind: 'tiles',
    tiles: (choice) => databcTiles(layer, rules, filter(choice)),
    minZoom,
    maxZoom: 20,
    tileSize: 512,
    opacity,
    ask: (point, zoom, choice) => databcIdentifyUrl(layer, rules, fields, point, zoom, filter(choice)),
    say,
  }
}

const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best'
const GIBS_CREDIT = 'Imagery from NASA EOSDIS GIBS'
const DATABC_CREDIT = 'DataBC, Open Government Licence – British Columbia'
const DRIVEBC_CREDIT = 'DriveBC, Open Government Licence – British Columbia'
const ROADS_CREDIT = 'National Road Network, Open Government Licence – Canada'

const PAVED = '#16a34a'
const SEALED = '#84cc16'
const GRAVEL = '#d97706'
const DIRT = '#92400e'

const FIRE_YEARS = [5, 10, 25, 50] as const
const thisYear = new Date().getUTCFullYear()

export const TRIP_LAYERS: readonly TripLayer[] = [
  {
    id: 'construction',
    label: 'Construction',
    group: 'Around the road',
    icon: Construction,
    key: { kind: 'steps', colors: ['#f59e0b', '#dc2626'] },
    low: 'Minor',
    high: 'Major',
    description: 'Road work and planned events on provincial highways, with what to expect at each.',
    shows: 'Active work, by how much it holds traffic up',
    preview: { place: 'Lower Mainland', at: [-122.6, 49.25], zoom: 7.6 },
    source: 'DriveBC Open511',
    updated: 'Every few minutes',
    credit: DRIVEBC_CREDIT,
    also: 'road work closures events',
    draw: {
      kind: 'features',
      load: loadConstruction,
      color: ['match', ['get', 'severity'], 'MAJOR', '#dc2626', 'MODERATE', '#ea580c', '#f59e0b'],
      width: 5,
      radius: 6,
      refreshMs: 5 * 60_000,
      say: (p) => parts(text(p.road), text(p.what)),
    },
  },
  {
    id: 'conditions',
    label: 'Road conditions',
    group: 'Around the road',
    icon: TriangleAlert,
    key: { kind: 'steps', colors: ['#38bdf8', '#6366f1', '#dc2626'] },
    low: 'Wet',
    high: 'Closed',
    description: 'What drivers are meeting on the highway today: snow, slush, ice, slides and crashes.',
    shows: 'Reported conditions and incidents',
    preview: { place: 'Rogers Pass', at: [-117.6, 51.25], zoom: 7.4 },
    source: 'DriveBC Open511',
    updated: 'Every few minutes',
    credit: DRIVEBC_CREDIT,
    also: 'incidents crashes ice snow winter traffic',
    draw: {
      kind: 'features',
      load: loadRoadConditions,
      color: ['match', ['get', 'class'], 'incident', '#dc2626', 'ice', '#6366f1', '#38bdf8'],
      width: 4.5,
      radius: 6,
      refreshMs: 5 * 60_000,
      say: (p) => parts(text(p.road), text(p.what)),
    },
  },
  {
    id: 'surface',
    label: 'Road surface',
    group: 'Around the road',
    icon: Route,
    key: { kind: 'steps', colors: [PAVED, SEALED, GRAVEL, DIRT] },
    low: 'Paved',
    high: 'Dirt',
    description: 'What provincial highways and side roads are surfaced with. Gravel is slow and hard on a trailer.',
    shows: 'Pavement, sealed gravel, gravel and dirt',
    preview: { place: 'Williams Lake', at: [-122.14, 52.13], zoom: 8.2 },
    source: 'BC Ministry of Transportation and Transit',
    updated: 'By the ministry, no set date',
    minZoom: 6,
    credit: DATABC_CREDIT,
    also: 'pavement gravel paved',
    draw: databc(
      'WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_SURFACE_TYPE_SP',
      [
        { where: { field: 'SURFACE_TYPE', is: ['Dirt', 'Cleared', 'Uncleared'] }, stroke: DIRT, width: 3 },
        { where: { field: 'SURFACE_TYPE', is: ['Gravel'] }, stroke: GRAVEL, width: 3 },
        { where: { field: 'SURFACE_TYPE', is: ['Surface Treated', 'Cold Mix'] }, stroke: SEALED, width: 3 },
        { where: { field: 'SURFACE_TYPE', is: ['Hot Mix', 'Concrete'] }, stroke: PAVED, width: 3 },
      ],
      {
        minZoom: 6,
        fields: ['SURFACE_TYPE', 'YEAR_PAVED'],
        say: (row) => {
          const kind = text(row.SURFACE_TYPE)
          const words =
            {
              'Hot Mix': 'Asphalt',
              'Cold Mix': 'Cold-mix asphalt',
              'Surface Treated': 'Sealed gravel',
              Uncleared: 'Not built up',
              Cleared: 'Cleared, not surfaced',
            }[kind] ?? kind
          return parts(words, Number(row.YEAR_PAVED) > 1900 && `surfaced ${row.YEAR_PAVED}`)
        },
      },
    ),
  },
  {
    id: 'winter',
    label: 'Winter upkeep',
    group: 'Around the road',
    icon: Truck,
    key: { kind: 'steps', colors: ['#16a34a', '#84cc16', '#f59e0b', '#ea580c', '#7f1d1d'] },
    low: 'First',
    high: 'Not kept',
    description:
      'How soon each highway is plowed and sanded. Class A roads are cleared first; class F is not maintained in winter.',
    shows: 'Winter maintenance class, A to F',
    preview: { place: 'Kootenays', at: [-117.3, 49.7], zoom: 7.6 },
    source: 'BC Ministry of Transportation and Transit',
    updated: 'By the ministry, no set date',
    minZoom: 5,
    credit: DATABC_CREDIT,
    also: 'plow snow maintenance class',
    draw: databc(
      'WHSE_IMAGERY_AND_BASE_MAPS.MOT_HWY_MAINTENANCE_CLASS_SP',
      [
        ['A -> WADC  > 5,000', '#16a34a'],
        ['B -> WADC  1,000 TO 5,000', '#84cc16'],
        ['C -> SBR and TTR', '#f59e0b'],
        ['D -> Other Regular', '#ea580c'],
        ['E -> Other Irregular', '#dc2626'],
        ['F -> No Winter Maintenance', '#7f1d1d'],
      ].map(([value, stroke]) => ({ where: { field: 'WINTER_CLASS_RATING', is: [value] }, stroke, width: 3 })),
      {
        minZoom: 5,
        fields: ['WINTER_CLASS_RATING'],
        say: (row) => {
          const kind = text(row.WINTER_CLASS_RATING)[0]
          if (!kind) return null
          return kind === 'F' ? 'Class F · not maintained in winter' : `Winter class ${kind}`
        },
      },
    ),
  },
  {
    id: 'grades',
    label: 'Steep grades',
    group: 'Around the road',
    icon: Mountain,
    key: { kind: 'steps', colors: ['#f59e0b', '#ea580c', '#dc2626'] },
    low: '6%',
    high: '10%+',
    description: 'Long climbs and descents on main roads, where a heavy rig needs a low gear and cool brakes.',
    shows: 'Main roads steeper than 6% over a kilometre',
    preview: { place: 'Coquihalla Highway', at: [-121.1, 49.65], zoom: 8.4 },
    source: 'Worked out here from the road network and terrain',
    updated: 'Roads as of 2018',
    credit: ROADS_CREDIT,
    also: 'hills climbs brakes truck mountain',
    draw: {
      kind: 'features',
      load: loadSteepGrades,
      color: ['match', ['get', 'step'], 1, '#f59e0b', 2, '#ea580c', '#dc2626'],
      width: ['interpolate', ['linear'], ['zoom'], 5, 3, 10, 6] as never,
      say: (p) => parts(`${text(p.percent)}% for ${(Number(p.metres) / 1000).toFixed(1)} km`, text(p.name)),
    },
  },
  {
    id: 'parks',
    label: 'Parks and protected land',
    group: 'Around the road',
    icon: Trees,
    key: { kind: 'dots', colors: ['#15803d', '#0e7490', '#a16207'] },
    description: 'Provincial parks, protected areas and ecological reserves, by name.',
    shows: 'Provincial parks and protected areas',
    preview: { place: 'Wells Gray Park', at: [-120.0, 52.2], zoom: 7 },
    source: 'BC Parks, through DataBC',
    updated: 'As boundaries change',
    minZoom: 4,
    credit: DATABC_CREDIT,
    also: 'public land crown protected ecological reserve',
    draw: databc(
      'WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW',
      [
        { fill: '#15803d', fillOpacity: 0.34, stroke: '#15803d', width: 1 },
        {
          where: { field: 'PROTECTED_LANDS_DESIGNATION', is: ['PROTECTED AREA'] },
          fill: '#0e7490',
          fillOpacity: 0.4,
          stroke: '#0e7490',
        },
        {
          where: { field: 'PROTECTED_LANDS_DESIGNATION', is: ['ECOLOGICAL RESERVE'] },
          fill: '#a16207',
          fillOpacity: 0.5,
          stroke: '#a16207',
        },
      ],
      {
        minZoom: 4,
        fields: ['PROTECTED_LANDS_NAME', 'PROTECTED_LANDS_DESIGNATION'],
        say: (row) =>
          parts(titled(text(row.PROTECTED_LANDS_NAME)), titled(text(row.PROTECTED_LANDS_DESIGNATION)).toLowerCase()),
      },
    ),
  },
  {
    id: 'forest-roads',
    label: 'Forest roads',
    group: 'Around the road',
    icon: Waypoints,
    key: { kind: 'dashes', colors: ['#166534', '#166534', '#b45309', '#b45309'] },
    low: 'Active',
    high: 'Retired',
    description: 'Forest service roads and road permits. Gravel, often single lane, and shared with logging trucks.',
    shows: 'Road tenures, active and retired',
    preview: { place: 'East of Prince George', at: [-122.2, 53.85], zoom: 10 },
    source: 'BC Ministry of Forests',
    updated: 'Nightly',
    minZoom: 8,
    credit: 'BC Ministry of Forests through DataBC, for viewing only',
    also: 'fsr logging gravel backcountry',
    draw: databc(
      'WHSE_FOREST_TENURE.FTEN_ROAD_SECTION_LINES_SVW',
      [
        { where: { field: 'LIFE_CYCLE_STATUS_CODE', is: ['RETIRED'] }, stroke: '#b45309', width: 1.6, dash: [7, 5] },
        { where: { field: 'LIFE_CYCLE_STATUS_CODE', is: ['ACTIVE', 'PENDING'] }, stroke: '#166534', width: 2 },
      ],
      {
        minZoom: 8,
        fields: ['FOREST_FILE_ID', 'FILE_TYPE_DESCRIPTION', 'LIFE_CYCLE_STATUS_CODE'],
        say: (row) =>
          parts(
            text(row.FILE_TYPE_DESCRIPTION),
            text(row.FOREST_FILE_ID),
            text(row.LIFE_CYCLE_STATUS_CODE).toLowerCase(),
          ),
      },
    ),
  },
  {
    id: 'burns',
    label: 'Burn scars',
    group: 'Around the road',
    icon: FlameKindling,
    key: { kind: 'area', colors: ['#b91c1c'] },
    description: 'Where wildfires have burned: open views and wildflowers, but also bare slopes and falling trees.',
    shows: 'Fire perimeters by year',
    preview: { place: 'Cariboo', at: [-121.6, 51.5], zoom: 6.6 },
    source: 'BC Wildfire Service',
    updated: 'Each year after the season',
    minZoom: 5,
    credit: DATABC_CREDIT,
    also: 'fire history wildfire perimeter',
    choice: {
      label: 'How far back',
      options: FIRE_YEARS.map((years) => ({ value: String(years), label: `${years} years` })),
      initial: '10',
    },
    draw: databc(
      'WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_FIRE_POLYS_SP',
      [{ fill: '#b91c1c', fillOpacity: 0.3, stroke: '#991b1b', width: 1 }],
      {
        minZoom: 5,
        fields: ['FIRE_YEAR', 'FIRE_CAUSE', 'FIRE_SIZE_HECTARES'],
        filter: (years) => `FIRE_YEAR>=${thisYear - (Number(years) || 10)}`,
        say: (row) => parts(`Burned in ${text(row.FIRE_YEAR)}`, hectares(row.FIRE_SIZE_HECTARES)),
      },
    ),
  },
  {
    id: 'floods',
    label: 'Flood zones',
    group: 'Around the road',
    icon: Waves,
    key: { kind: 'area', colors: ['#1d4ed8'] },
    description:
      'Mapped 200-year floodplains and alluvial fans. The province stopped the program in 2003, so an unmapped valley is not a safe one.',
    shows: 'Floodplains mapped 1974 to 2003',
    preview: { place: 'Prince George', at: [-122.72, 53.92], zoom: 10 },
    source: 'BC Ministry of Water, Land and Resource Stewardship',
    updated: 'Not since 2003',
    minZoom: 6,
    credit: DATABC_CREDIT,
    also: 'floodplain river high water',
    draw: databc(
      'WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW',
      [{ fill: '#1d4ed8', fillOpacity: 0.32, stroke: '#1d4ed8', width: 1 }],
      {
        minZoom: 6,
        fields: ['FLOODPLAIN_NAME'],
        say: () => 'Inside a mapped 200-year floodplain',
      },
    ),
  },
  {
    id: 'wildlife',
    label: 'Wildlife and hunting',
    group: 'Around the road',
    icon: Bird,
    key: { kind: 'line', colors: ['#b45309'] },
    description: 'The management units hunting and trapping rules are written for. Wear orange in the fall.',
    shows: 'Wildlife management units',
    preview: { place: 'Omineca', at: [-122.4, 54.2], zoom: 6.4 },
    source: 'BC Ministry of Water, Land and Resource Stewardship',
    updated: 'As the regulation changes',
    minZoom: 4,
    credit: DATABC_CREDIT,
    also: 'game zone hunt',
    draw: databc(
      'WHSE_WILDLIFE_MANAGEMENT.WAA_WILDLIFE_MGMT_UNITS_SVW',
      [{ fill: '#b45309', fillOpacity: 0.07, stroke: '#b45309', width: 1.6 }],
      {
        minZoom: 4,
        fields: ['WILDLIFE_MGMT_UNIT_ID', 'GAME_MANAGEMENT_ZONE_NAME'],
        say: (row) =>
          parts(`Unit ${text(row.WILDLIFE_MGMT_UNIT_ID)}`, titled(text(row.GAME_MANAGEMENT_ZONE_NAME)) || null),
      },
    ),
  },
  {
    id: 'rivers',
    label: 'Rivers',
    group: 'Around the road',
    icon: Shrub,
    key: { kind: 'line', colors: ['#0284c7'] },
    description: 'Every mapped stream, with its name and size: where to paddle, fish or fill a tank.',
    shows: 'Streams by name and order',
    preview: { place: 'Clearwater', at: [-120.03, 51.65], zoom: 11.2 },
    source: 'BC Freshwater Atlas',
    updated: 'As corrections are made',
    minZoom: 10,
    credit: DATABC_CREDIT,
    also: 'streams creek water fishing paddle',
    draw: databc('WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP', [{ stroke: '#0284c7', width: 1.4 }], {
      minZoom: 10,
      fields: ['GNIS_NAME', 'STREAM_ORDER'],
      say: (row) => parts(text(row.GNIS_NAME) || 'Unnamed stream', `order ${text(row.STREAM_ORDER)}`),
    }),
  },
  {
    id: 'trails',
    label: 'Trails',
    group: 'Around the road',
    icon: Footprints,
    key: { kind: 'dashes', colors: ['#0f766e', '#0f766e', '#0f766e', '#0f766e'] },
    description: 'Recreation trails kept by Recreation Sites and Trails BC and its partners.',
    shows: 'Recreation trails',
    preview: { place: 'Whistler', at: [-122.98, 50.12], zoom: 10.6 },
    source: 'Recreation Sites and Trails BC',
    updated: 'Nightly',
    minZoom: 8,
    credit: DATABC_CREDIT,
    also: 'hiking biking walk',
    draw: databc('WHSE_FOREST_TENURE.FTEN_RECREATION_LINES_SVW', [{ stroke: '#0f766e', width: 2.4, dash: [6, 3] }], {
      minZoom: 8,
      fields: ['PROJECT_NAME'],
      say: (row) => titled(text(row.PROJECT_NAME)) || null,
    }),
  },
  {
    id: 'cell',
    label: 'Cell signal',
    group: 'Around the road',
    icon: Signal,
    key: { kind: 'dots', colors: ['#2563eb', '#0f766e'] },
    low: 'LTE',
    high: '5G',
    description: 'Where carriers report LTE or 5G service outdoors. Outside it, plan on no signal.',
    shows: 'Reported LTE and 5G coverage, all carriers',
    preview: { place: 'Highway 16', at: [-121.6, 53.6], zoom: 6.4 },
    source: 'CRTC',
    updated: 'Each year (year end 2024)',
    credit: 'CRTC wireless coverage',
    also: 'mobile phone lte 5g coverage internet',
    draw: {
      kind: 'features',
      load: loadCellSignal,
      color: ['match', ['get', 'technology'], '5G', '#0f766e', '#2563eb'],
      width: 0.6,
      fillOpacity: 0.3,
      say: (p) => `${text(p.technology)} reported here`,
    },
  },
  {
    id: 'snow',
    label: 'Snow on the ground',
    group: 'Around the road',
    icon: Snowflake,
    key: {
      kind: 'gradient',
      colors: ['#00003c', '#0000ff', '#0096ff', '#00ffff', '#96ff64', '#ffff00', '#ff7800', '#ff0000', '#820000'],
    },
    low: '1 cm',
    high: '95 cm',
    description: 'How deep the snow lies, hour by hour for the next two days.',
    shows: 'Modelled snow depth',
    preview: { place: 'Revelstoke', at: [-118.2, 51.0], zoom: 6.2 },
    source: 'Environment Canada, HRDPS model',
    updated: 'Every 6 hours',
    credit: GEOMET_CREDIT,
    also: 'winter depth',
    draw: {
      kind: 'timed',
      layer: 'HRDPS.CONTINENTAL_SD',
      style: 'SNOWDEPTH-LINEAR',
      opacity: 0.7,
      // The model gives metres; its style is in centimetres.
      say: (value) => (value * 100 < 1 ? 'No snow on the ground' : `${Math.round(value * 100)} cm of snow`),
    },
  },
  {
    id: 'dark-sky',
    label: 'Dark sky',
    group: 'Around the road',
    icon: Moon,
    key: { kind: 'gradient', colors: ['#020617', '#334155', '#fbbf24', '#fffbeb'] },
    low: 'Dark',
    high: 'Bright',
    description: 'City lights seen from orbit. Camp in the black for stars.',
    shows: 'Night lights in 2016',
    preview: { place: 'Southern BC', at: [-120.6, 50.2], zoom: 5.6 },
    source: 'NASA Black Marble (Suomi NPP VIIRS)',
    updated: 'One composite, 2016',
    credit: GIBS_CREDIT,
    also: 'stars light pollution night bortle',
    draw: {
      kind: 'tiles',
      tiles: () => `${GIBS}/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`,
      minZoom: 0,
      maxZoom: 8,
      tileSize: 256,
      opacity: 0.85,
    },
  },
  {
    id: 'aurora',
    label: 'Aurora',
    group: 'Around the road',
    icon: Sparkles,
    key: { kind: 'gradient', colors: ['#34d399', '#a3e635', '#facc15', '#f97316'] },
    low: 'Low',
    high: 'High',
    description: 'The chance of northern lights overhead in the next hour or so, if the sky is dark and clear.',
    shows: 'Chance of aurora overhead',
    preview: { place: 'Northern Canada', at: [-108, 63], zoom: 2.9 },
    source: 'NOAA SWPC, OVATION model',
    updated: 'Every few minutes',
    credit: 'NOAA Space Weather Prediction Center',
    also: 'northern lights',
    draw: {
      kind: 'aurora',
      opacity: 0.6,
      say: (percent) => (percent < 5 ? 'Quiet (under 5%) · aurora' : `${Math.round(percent)}% chance of aurora`),
    },
  },
  {
    id: 'green-up',
    label: 'Spring green-up',
    group: 'Around the road',
    icon: Leaf,
    key: { kind: 'gradient', colors: ['#d6c3a0', '#d9d77b', '#7fae3f', '#14532d'] },
    low: 'Bare',
    high: 'Green',
    description: 'How green the land is by mid May: valley bottoms first, high country weeks later.',
    shows: 'Vegetation index for the period from 9 May 2026',
    preview: { place: 'Thompson and Okanagan', at: [-120, 50.3], zoom: 6 },
    source: 'NASA MODIS (Terra), 8-day NDVI',
    updated: 'One period, May 2026',
    credit: GIBS_CREDIT,
    also: 'bloom flowers leaves ndvi vegetation',
    draw: {
      kind: 'tiles',
      tiles: () => `${GIBS}/MODIS_Terra_NDVI_8Day/default/2026-05-09/GoogleMapsCompatible_Level9/{z}/{y}/{x}.png`,
      minZoom: 0,
      maxZoom: 9,
      tileSize: 256,
      opacity: 0.75,
    },
  },
  {
    id: 'wind',
    label: 'Wind',
    group: 'Weather',
    icon: Wind,
    key: { kind: 'gradient', colors: ['#00007f', '#0000ff', '#00ffff', '#ffff00', '#ff7800', '#ff0000', '#7f0000'] },
    low: '0',
    high: '110 km/h',
    description: 'Wind 10 m up, with arrows the way it blows. A high-sided rig feels a crosswind from about 50 km/h.',
    shows: 'Forecast wind speed and direction',
    preview: { place: 'Hecate Strait', at: [-130.6, 53.6], zoom: 5.4 },
    source: 'Environment Canada, HRDPS model',
    updated: 'Every 6 hours',
    credit: GEOMET_CREDIT,
    draw: {
      kind: 'timed',
      layer: 'HRDPS.CONTINENTAL_WSPD',
      style: 'WINDSPEEDKMH-LINEAR',
      over: { layer: 'HRDPS.CONTINENTAL_UU', style: 'WINDARROWKMH' },
      opacity: 0.6,
      // Metres a second in the model.
      say: (value) => `${Math.round(value * 3.6)} km/h`,
    },
  },
  {
    id: 'rain',
    label: 'Rain and snow',
    group: 'Weather',
    icon: CloudRain,
    key: {
      kind: 'steps',
      colors: [
        '#99ccff',
        '#0098ff',
        '#00ff66',
        '#00cc00',
        '#006600',
        '#ffff33',
        '#ff9900',
        '#ff0000',
        '#ff0299',
        '#660099',
      ],
    },
    low: '0.1',
    high: '200 mm/h',
    description: 'What the radar has seen over the last three hours. Falling snow shows as the rain it would melt to.',
    shows: 'Precipitation rate by radar',
    preview: { place: 'South coast', at: [-124.5, 49.7], zoom: 5.8 },
    source: 'Environment Canada, North American radar composite',
    updated: 'Every 6 minutes',
    credit: GEOMET_CREDIT,
    also: 'radar precipitation storm',
    draw: {
      kind: 'timed',
      layer: 'RADAR_1KM_RRAI',
      style: 'Radar-Rain_14colors',
      opacity: 0.8,
      say: (value) => (value < 0.1 ? 'Nothing falling' : `${value.toFixed(1)} mm/h`),
    },
  },
  {
    id: 'temperature',
    label: 'Temperature',
    group: 'Weather',
    icon: Thermometer,
    key: {
      kind: 'gradient',
      colors: ['#000083', '#0000ff', '#00a0ff', '#40ffb7', '#ffff00', '#ff7000', '#ff0000', '#500000'],
    },
    low: '−40',
    high: '40 °C',
    description: 'Air temperature through the next two days, and what each town reports now.',
    shows: 'Forecast temperature, and towns right now',
    preview: { place: 'Interior BC', at: [-121.6, 52.2], zoom: 5.4 },
    source: 'Environment Canada, HRDPS model',
    updated: 'Every 6 hours',
    credit: GEOMET_CREDIT,
    also: 'heat cold freeze',
    draw: {
      kind: 'timed',
      layer: 'HRDPS.CONTINENTAL_TT',
      style: 'TEMPERATURE-LINEAR',
      opacity: 0.5,
      say: (value) => `${Math.round(value)} °C`.replace('-', '−'),
    },
  },
  {
    id: 'fog',
    label: 'Fog',
    group: 'Weather',
    icon: CloudFog,
    key: { kind: 'area', colors: ['#8b4dff'] },
    high: 'Under 800 m',
    description: 'Where fog is forecast to cut what you can see to under 800 metres.',
    shows: 'Forecast fog',
    preview: { place: 'Central Interior', at: [-122.6, 53.2], zoom: 5.4 },
    source: 'Environment Canada, HRDPS-WEonG',
    updated: 'Every 6 hours',
    credit: GEOMET_CREDIT,
    also: 'visibility mist',
    draw: {
      kind: 'timed',
      layer: 'HRDPS-WEonG_2.5km_LiquidFogVisibility',
      style: 'LiquidFogVisibility_Dis',
      opacity: 0.65,
      say: (value) => (value > 0 && value <= 800 ? `Fog, ${Math.round(value / 50) * 50} m to see by` : 'No fog'),
    },
  },
  {
    id: 'smoke',
    label: 'Smoke',
    group: 'Weather',
    icon: CloudSun,
    key: { kind: 'steps', colors: ['#21c5f4', '#0d6796', '#fefc37', '#fd993f', '#fe3b3b', '#650205'] },
    low: '1',
    high: '100 µg/m³',
    description: 'Fine particles near the ground: wildfire smoke in summer, wood stoves and traffic in winter.',
    shows: 'Forecast PM2.5',
    preview: { place: 'British Columbia', at: [-122, 53], zoom: 4.6 },
    source: 'Environment Canada, RAQDPS with FireWork',
    updated: 'Every 12 hours',
    credit: GEOMET_CREDIT,
    also: 'air quality haze pm2.5',
    draw: {
      kind: 'timed',
      layer: 'RAQDPS.SFC_PM2.5',
      style: 'PM2.5_0to100ugm3_Dis',
      opacity: 0.6,
      // Kilograms a cubic metre in the model.
      say: (value) => `${(value * 1e9).toFixed(value < 1e-8 ? 1 : 0)} µg/m³ of fine particles`,
    },
  },
  {
    id: 'wildfires',
    label: 'Wildfires',
    group: 'Weather',
    icon: Flame,
    key: { kind: 'area', colors: ['#ef4444'] },
    description: 'Fires burning or out this season, with their size and stage of control.',
    shows: "This season's fire perimeters",
    preview: { place: 'Fraser Canyon', at: [-121.7, 50.8], zoom: 7 },
    source: 'BC Wildfire Service',
    updated: 'Daily in fire season',
    minZoom: 4,
    credit: DATABC_CREDIT,
    also: 'fire active',
    draw: databc(
      'WHSE_LAND_AND_NATURAL_RESOURCE.PROT_CURRENT_FIRE_POLYS_SP',
      [{ fill: '#ef4444', fillOpacity: 0.45, stroke: '#b91c1c', width: 1.4 }],
      {
        minZoom: 4,
        fields: ['FIRE_NUMBER', 'FIRE_STATUS', 'FIRE_SIZE_HECTARES'],
        say: (row) => parts(`Fire ${text(row.FIRE_NUMBER)}`, text(row.FIRE_STATUS), hectares(row.FIRE_SIZE_HECTARES)),
      },
    ),
  },
]

export const tripLayer = (id: string | null | undefined): TripLayer | undefined =>
  TRIP_LAYERS.find((layer) => layer.id === id)

/** Layers of the same kind of trip map that nobody publishes openly for BC. */
export const NOT_OPEN =
  'Live traffic flow, crash hotspots, airspace, fuel and charging prices, noise, pollen and scenic routes have no open source for BC, so they are not offered.'

/** Turning one on: a timed layer replaces the other timed one, since they share the time slider. */
export function toggleLayer(on: readonly string[], id: string): string[] {
  if (on.includes(id)) return on.filter((other) => other !== id)
  const timed = tripLayer(id)?.draw.kind === 'timed'
  return [...on.filter((other) => !timed || tripLayer(other)?.draw.kind !== 'timed'), id]
}

export function searchLayers(query: string): TripLayer[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return TRIP_LAYERS.filter((layer) => {
    const said = `${layer.label} ${layer.group} ${layer.shows} ${layer.also ?? ''}`.toLowerCase()
    return words.every((word) => said.includes(word))
  })
}
