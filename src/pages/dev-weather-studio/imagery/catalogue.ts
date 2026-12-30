// Layer and style pairs correspond to the PGMaps GeoMet forecast catalogue.
// This checkout predates the weather page. Keep the service names here explicit
// so a missing product never silently switches to another field or model.
const GEOMET = 'https://geo.weather.gc.ca/geomet'
const CANADA = 'Data Source: Environment and Climate Change Canada · MSC GeoMet'
const GIBS = 'https://gibs.earthdata.nasa.gov'
const EUMETVIEW = 'https://view.eumetsat.int/geoserver/wms'
const OPEN_GEO = 'https://opengeo.ncep.noaa.gov/geoserver'
const HMS =
  'https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/NOAA_Satellite_Smoke_Detection_(v1)/FeatureServer/0'

type Group = 'Radar' | 'Satellite' | 'Land observations' | 'Air quality' | 'Ocean' | 'HRDPS' | 'RDPS' | 'GDPS'
type Source =
  | { service: 'wms'; url: string; layer: string; style: string }
  | { service: 'gibs'; layer: string; daily: boolean; extension: 'jpeg' | 'png' }
  | { service: 'hms' }

interface Product<Id extends string> {
  id: Id
  group: Group
  label: string
  provider: string
  description: string
  unit: string
  defaultOpacity: number
  attribution: string
  sourceUrl: string
  legendUrl?: string
  maxZoom: number
  forecast: boolean
  /** Expected maximum delay at the most recent frame, including publication lag. */
  lagMinutes: number
  /** Nominal sampling interval. Actual frame times always come from the provider. */
  cadenceMinutes: number
  bounds?: [number, number, number, number]
  source: Source
}

function geomet<Id extends string>(
  id: Id,
  group: Group,
  label: string,
  description: string,
  unit: string,
  layer: string,
  style: string,
  options: { opacity?: number; cadence?: number; provider?: string; maxZoom?: number } = {},
): Product<Id> {
  const forecast = group !== 'Radar' && group !== 'Satellite'
  return {
    id,
    group,
    label,
    description,
    unit,
    provider: options.provider ?? 'ECCC',
    defaultOpacity: options.opacity ?? 0.8,
    attribution: CANADA,
    sourceUrl: 'https://eccc-msc.github.io/open-data/en/msc-geomet/wms/',
    legendUrl: `${GEOMET}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetLegendGraphic&SLD_VERSION=1.1.0&LAYER=${layer}${style ? `&STYLE=${style}` : ''}&FORMAT=image/png&LANG=en`,
    forecast,
    lagMinutes: forecast ? 18 * 60 : 30,
    cadenceMinutes: options.cadence ?? (forecast ? 60 : 6),
    maxZoom: options.maxZoom ?? (forecast ? 9 : 10),
    source: { service: 'wms', url: GEOMET, layer, style },
  }
}

type ModelSpec = readonly [
  field: string,
  label: string,
  description: string,
  unit: string,
  style: string,
  hrdps: string,
  rdps: string,
  gdps: string,
]

const modelFields = [
  [
    'temperature',
    'Air temperature',
    'Temperature at 2 m.',
    '°C',
    'TEMPERATURE-LINEAR',
    'HRDPS.CONTINENTAL_TT',
    'RDPS_10km_AirTemp_2m',
    'GDPS_15km_AirTemp_2m',
  ],
  [
    'wind',
    'Wind speed',
    'Wind speed at 10 m.',
    'km/h',
    'WINDSPEEDKMH-LINEAR',
    'HRDPS.CONTINENTAL_WSPD',
    'RDPS_10km_WindSpeed_10m',
    'GDPS_15km_WindSpeed_10m',
  ],
  [
    'arrows',
    'Wind arrows',
    'Arrows point downwind at 10 m. Size indicates speed.',
    'km/h',
    'WINDARROWKMH',
    'HRDPS.CONTINENTAL_UU',
    'RDPS_10km_Winds_10m',
    'GDPS_15km_Winds_10m',
  ],
  [
    'gusts',
    'Wind gusts',
    'Estimated gust speed at 10 m.',
    'km/h',
    'GUST_MS2KMH-LINEAR',
    'HRDPS.CONTINENTAL_WGE',
    'RDPS_10km_WindGust_10m',
    'GDPS_15km_WindGust_10m',
  ],
  [
    'cloud',
    'Cloud cover',
    'Total cloud cover.',
    '%',
    'CLOUD',
    'HRDPS.CONTINENTAL_NT',
    'RDPS_10km_TotalCloudCover',
    'GDPS_15km_TotalCloudCover',
  ],
  [
    'precip24',
    'Precipitation · 24 h',
    'Water equivalent in the 24 hours ending at the frame time.',
    'mm',
    'PRECIPMM-LINEAR',
    'HRDPS.CONTINENTAL.DIAG_PR_PT24H',
    'RDPS_10km_Precip-Accum24h',
    'GDPS_15km_Precip-Accum24h',
  ],
  [
    'precip',
    'Precipitation · run total',
    'Water equivalent since this model run began.',
    'mm',
    'PRECIPMM-LINEAR',
    'HRDPS.CONTINENTAL_PR',
    'RDPS_10km_Precip-Accum',
    'GDPS_15km_Precip-Accum',
  ],
  [
    'snow24',
    'Snowfall · 24 h',
    'Estimated from water equivalent using a 10 to 1 snow ratio.',
    'cm',
    'Snow-Accum_0to100cm_BlueRed',
    'HRDPS.CONTINENTAL.DIAG_SN_PT24H',
    'RDPS_10km_Snow-Accum24h',
    'GDPS_15km_Snow-Accum24h',
  ],
  [
    'snowDepth',
    'Snow depth',
    'Snow on the ground.',
    'cm',
    'SNOWDEPTH-LINEAR',
    'HRDPS.CONTINENTAL_SD',
    'RDPS_10km_SnowDepth',
    'GDPS_15km_SnowDepth',
  ],
  [
    'snowLevel',
    'Snow level',
    'Rain to snow transition above sea level where precipitation is forecast.',
    'm',
    'SnowHeight_Dis',
    'HRDPS-WEonG_2.5km_SnowLevelHeight',
    'RDPS-WEonG_10km_SnowLevelHeight',
    'GDPS-WEonG_15km_SnowLevelHeight',
  ],
] as const satisfies readonly ModelSpec[]

const models = [
  ['HRDPS', '2.5 km · Canada', 9],
  ['RDPS', '10 km · North America', 7],
  ['GDPS', '15 km · global', 7],
] as const

const forecasts = models.flatMap(([model, region, maxZoom], index) =>
  modelFields.map(([field, label, description, unit, style, ...layers]) => {
    const experimental = field === 'snowLevel' && model !== 'HRDPS'
    const key = model.toLowerCase() as Lowercase<typeof model>
    return geomet(
      `${key}-${field}`,
      model,
      label,
      `${region}. ${description}${experimental ? ' Experimental.' : ''}`,
      unit,
      layers[index],
      style,
      { provider: `ECCC ${model}`, maxZoom, opacity: field === 'arrows' ? 1 : 0.75 },
    )
  }),
)

function nexrad<Id extends string>(id: Id, workspace: 'conus' | 'alaska'): Product<Id> {
  const layer = `${workspace}_bref_qcd`
  const url = `${OPEN_GEO}/${workspace}/${layer}/ows`
  const conus = workspace === 'conus'
  return {
    id,
    group: 'Radar',
    label: conus ? 'NEXRAD · US' : 'NEXRAD · Alaska',
    provider: 'NOAA NWS',
    description: `Quality-controlled base reflectivity mosaic across ${conus ? 'the contiguous US' : 'Alaska'}. Coverage varies by radar range.`,
    unit: 'dBZ',
    defaultOpacity: 0.9,
    attribution: 'NOAA NWS / NCEP · MRMS radar',
    sourceUrl: 'https://radar.weather.gov/',
    legendUrl: `${url}?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=500&height=30&layer=${layer}`,
    maxZoom: 9,
    forecast: false,
    lagMinutes: 15,
    cadenceMinutes: 2,
    bounds: conus ? [-130, 20, -60, 55] : [-176, 50, -126, 72],
    source: { service: 'wms', url, layer, style: 'radar_reflectivity' },
  }
}

function nowCoast<Id extends string>(
  id: Id,
  label: string,
  description: string,
  layer: string,
  style: string,
  cadenceMinutes: number,
): Product<Id> {
  const strikes = style === 'lightning_density'
  const url = 'https://nowcoast.noaa.gov/geoserver/' + (strikes ? 'lightning_detection' : 'satellite') + '/wms'
  return {
    id,
    label,
    description,
    group: strikes ? 'Radar' : 'Satellite',
    provider: 'NOAA nowCOAST',
    sourceUrl: 'https://nowcoast.noaa.gov/',
    attribution: strikes ? 'NOAA NWS / OPC · derived strike density' : 'NOAA NESDIS · nowCOAST',
    unit: strikes ? '10⁻³ strikes/km²/min' : '',
    defaultOpacity: strikes ? 0.95 : 0.76,
    // The global composites only provide a GeoServer placeholder legend.
    legendUrl: strikes
      ? `${url}?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=640&height=80&layer=${layer}`
      : undefined,
    forecast: false,
    cadenceMinutes,
    lagMinutes: cadenceMinutes === 60 ? 210 : 45,
    maxZoom: 7,
    bounds: strikes
      ? [-180, -25, 180, 80]
      : style === 'reflectance'
        ? [-180, -72.75, 180, 72.75]
        : [-179.51, 10.9, -50.74, 50.56],
    source: { service: 'wms', url, layer, style },
  }
}

function gibs<Id extends string>(
  id: Id,
  group: Group,
  label: string,
  description: string,
  unit: string,
  layer: string,
  legend: string | null,
  maxZoom: number,
  cadenceMinutes = 1440,
  extension: 'jpeg' | 'png' = 'png',
): Product<Id> {
  const daily = cadenceMinutes === 1440
  return {
    id,
    group,
    label,
    description,
    unit,
    provider: 'NASA GIBS',
    attribution: 'NASA EOSDIS · GIBS',
    sourceUrl: `https://worldview.earthdata.nasa.gov/?l=${layer}`,
    defaultOpacity: id === 'imerg' ? 0.9 : 0.72,
    legendUrl: legend ? `${GIBS}/legends/${legend}_H.png` : undefined,
    maxZoom,
    forecast: false,
    lagMinutes: daily ? 3 * 1440 : id === 'imerg' ? 9 * 60 : 2 * 60,
    cadenceMinutes,
    source: { service: 'gibs', layer, daily, extension },
  }
}

// Each HLS sensor has its own daily catalogue. The date describes the pass
// in UTC, even when the viewer's local clock falls on the previous day.
function landPass<Id extends 'hls-l30' | 'hls-s30'>(id: Id): Product<Id> {
  const landsat = id === 'hls-l30'
  const sensor = landsat ? 'L30' : 'S30'
  return {
    ...gibs(
      id,
      'Land observations',
      landsat ? 'Landsat 8/9 · daily land' : 'Sentinel-2 · daily land',
      `HLS ${sensor} true colour. Only the strips observed on this UTC day appear, including clouds. Gaps stay transparent. Publication can take a week.`,
      '30 m',
      `HLS_${sensor}_Nadir_BRDF_Adjusted_Reflectance`,
      null,
      12,
    ),
    attribution: landsat
      ? 'NASA EOSDIS · GIBS HLS · USGS Landsat 8/9'
      : 'NASA EOSDIS · GIBS HLS · Contains modified Copernicus Sentinel data',
    sourceUrl: 'https://hls.gsfc.nasa.gov/',
    defaultOpacity: 1,
    lagMinutes: 7 * 1440,
  }
}

// EUMETSAT's rendered WMS products are Advanced Image Products, licensed
// CC BY 4.0 (EUMETSAT Data Policy, articles 4–6). Credit the image year.
function meteosat<Id extends string>(
  id: Id,
  label: string,
  description: string,
  layer: string,
  cadenceMinutes: number,
  bounds?: Product<Id>['bounds'],
  style = 'raster',
  unit = '',
): Product<Id> {
  return {
    id,
    label,
    description,
    group: 'Satellite',
    unit,
    provider: 'EUMETSAT',
    sourceUrl: 'https://view.eumetsat.int/',
    attribution:
      id === 'geo-ring'
        ? 'EUMETSAT geostationary ring'
        : id === 'convective-cells'
          ? 'EUMETSAT Meteosat NWC SAF RDT'
          : 'EUMETSAT Meteosat imagery',
    legendUrl:
      style === 'raster' || style === 'msg_fes:rdt_red'
        ? undefined
        : `${EUMETVIEW}?service=WMS&version=1.3.0&request=GetLegendGraphic&format=image%2Fpng&width=640&height=80&layer=${encodeURIComponent(layer)}`,
    maxZoom: 7,
    forecast: false,
    defaultOpacity: 0.78,
    lagMinutes: Math.max(cadenceMinutes * 2, 60),
    cadenceMinutes,
    bounds,
    source: { service: 'wms', url: EUMETVIEW, layer, style },
  }
}

export function imageryCredit(product: ImageryLayer, time: number) {
  if (product.id === 'hls-s30') return `${product.attribution} (${new Date(time).getUTCFullYear()})`
  if (product.source.service !== 'wms' || product.source.url !== EUMETVIEW) return product.attribution
  return `©${product.attribution} ${new Date(time).getUTCFullYear()} (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>)`
}

function smoke(): Product<'smoke'> {
  return {
    id: 'smoke',
    group: 'Air quality',
    label: 'Visible smoke',
    description:
      'Satellite-detected plumes in North America, grouped by observation end. Smoke aloft may never reach the surface.',
    provider: 'NOAA HMS',
    unit: 'density',
    defaultOpacity: 0.5,
    attribution: 'NOAA NESDIS · Hazard Mapping System',
    sourceUrl: 'https://www.arcgis.com/home/item.html?id=ab7a5fbd76e3499296350eabf599fc63',
    maxZoom: 14,
    forecast: false,
    lagMinutes: 12 * 60,
    cadenceMinutes: 180,
    source: { service: 'hms' },
  }
}

const irLegend = 'Clean_Longwave_Infrared_Window_Band'
const irDescription = 'Band 13 brightness temperature every 10 minutes. Cold areas may indicate high cloud tops.'
export const IMAGERY_LAYERS = [
  geomet(
    'radar',
    'Radar',
    'Canadian radar',
    'North American composite at 1 km, converted to rain rate every 6 minutes.',
    'mm/h',
    'RADAR_1KM_RRAI',
    'Radar-Rain_14colors',
  ),
  geomet(
    'radar-snow',
    'Radar',
    'Snow radar',
    'Snowfall rate estimated from the 1 km reflectivity composite.',
    'cm/h',
    'RADAR_1KM_RSNO',
    'Radar-Snow_14colors',
  ),
  geomet(
    'coverage',
    'Radar',
    'Radar blind spots',
    'Shading marks areas outside the radar network’s range.',
    '',
    'RADAR_COVERAGE_RRAI.INV',
    '',
    { opacity: 0.5 },
  ),
  geomet(
    'lightning',
    'Radar',
    'Lightning density',
    'Canadian Lightning Detection Network flashes on a 2.5 km grid.',
    '',
    'Lightning_2.5km_Density',
    '',
    { cadence: 10 },
  ),
  // NOAA describes this Level 5 derived product as suitable for public
  // distribution. It carries density on an 8 km grid, never raw strikes.
  nowCoast(
    'strike-density',
    'Lightning · Americas',
    'Strike density on an 8 km grid over 15 minutes, from 110°E eastward across the Americas to 0°. Scale units are thousandths of a strike per km² per minute.',
    'ldn_lightning_strike_density',
    'lightning_density',
    15,
  ),
  nexrad('nexrad', 'conus'),
  nexrad('nexrad-alaska', 'alaska'),
  gibs(
    'goes',
    'Satellite',
    'GOES-West · infrared',
    irDescription,
    '°C',
    'GOES-West_ABI_Band13_Clean_Infrared',
    irLegend,
    6,
    10,
  ),
  gibs(
    'goes-east',
    'Satellite',
    'GOES-East · infrared',
    irDescription,
    '°C',
    'GOES-East_ABI_Band13_Clean_Infrared',
    irLegend,
    6,
    10,
  ),
  gibs(
    'himawari',
    'Satellite',
    'Himawari · infrared',
    irDescription,
    '°C',
    'Himawari_AHI_Band13_Clean_Infrared',
    irLegend,
    6,
    10,
  ),
  gibs(
    'geocolor',
    'Satellite',
    'GOES-West · GeoColor',
    'Day and night composite over the Pacific and western North America.',
    '',
    'GOES-West_ABI_GeoColor',
    null,
    7,
    10,
  ),
  gibs(
    'visible',
    'Satellite',
    'GOES-West · visible',
    'Band 2 red visible imagery over the Pacific and western North America during daylight.',
    '',
    'GOES-West_ABI_Band2_Red_Visible_1km',
    null,
    7,
    10,
  ),
  nowCoast(
    'water-vapour',
    'Global water vapour',
    'Hourly infrared mosaic, typically 2–3 hours delayed. Bright areas indicate moist air in the middle to upper troposphere.',
    'global_water_vapor_imagery_mosaic',
    'reflectance',
    60,
  ),
  nowCoast(
    'global-visible',
    'Global visible',
    'Daylight cloud patterns from geostationary satellites. Hourly at about 3 km, typically 2–3 hours delayed.',
    'global_visible_imagery_mosaic',
    'reflectance',
    60,
  ),
  nowCoast(
    'goes-vapour',
    'GOES · water vapour',
    'GOES-East and West upper-level water vapour every 5 minutes across the US and adjacent ocean. Bright areas indicate moist air.',
    'goes_water_vapor_imagery',
    'goes-wv',
    5,
  ),
  meteosat(
    'geo-ring',
    'Global cloud mosaic',
    'Infrared composite from multiple geostationary satellites every 3 hours. Polar regions fall outside the satellite view.',
    'mumi:worldcloudmap_ir108',
    180,
  ),
  meteosat(
    'meteosat',
    'Meteosat · infrared',
    'SEVIRI 10.8 μm imagery covering Europe, Africa and the Atlantic every 15 minutes.',
    'msg_fes:ir108',
    15,
    [-77, -77, 77, 77],
  ),
  meteosat(
    'meteosat-indian',
    'Indian Ocean · infrared',
    'SEVIRI 10.8 μm imagery over the Indian Ocean every 15 minutes.',
    'msg_iodc:ir108',
    15,
    [-35.5, -77, 118.5, 77],
  ),
  meteosat(
    'convective-cells',
    'Meteosat · storm cells',
    'NWC SAF detects storm cells every 15 minutes over Europe, Africa and the Atlantic. Labels show the minimum IR brightness temperature. Check local warnings.',
    'msg_fes:rdt',
    15,
    [-77, -77, 77, 77],
    'msg_fes:rdt_red',
  ),
  meteosat(
    'convection',
    'Meteosat · convection RGB',
    'Daytime composite over Europe, Africa and the Atlantic. Bright yellow can indicate vigorous convection or small ice crystals in cirrus.',
    'msg_fes:rgb_convection',
    15,
    [-77, -77, 77, 77],
  ),
  meteosat(
    'cloud-height',
    'Meteosat · cloud height',
    'Highest cloud top estimated from SEVIRI over Europe, Africa and the Atlantic.',
    'msg_fes:cth',
    15,
    [-77, -77, 77, 77],
    'msg_cth',
    'm',
  ),
  meteosat(
    'flash-area',
    'Meteosat · lightning',
    'Optical lightning emissions accumulated over 5 minutes across Europe and Africa. Includes flashes within clouds.',
    'mtg_fd:li_afa',
    5,
    [-70, -70, 70, 70],
    'mtg_li_afa',
    'count / 5 min',
  ),
  gibs(
    'viirs',
    'Satellite',
    'Global true colour',
    'Daily VIIRS NOAA-20 mosaic. Unobserved areas appear black until the next overpass.',
    '',
    'VIIRS_NOAA20_CorrectedReflectance_TrueColor',
    null,
    9,
    1440,
    'jpeg',
  ),
  gibs(
    'infrared',
    'Satellite',
    'Global infrared · daily',
    'Daily Aqua MODIS band 31 brightness temperature from daytime overpasses.',
    'K',
    'MODIS_Aqua_Brightness_Temp_Band31_Day',
    'MODIS_Brightness_Temp_Band31',
    7,
  ),
  gibs(
    'cloud-top',
    'Satellite',
    'Cloud top temperature',
    'Daily Aqua MODIS daytime cloud top estimates. Gaps can indicate clear sky or missing data.',
    'K',
    'MODIS_Aqua_Cloud_Top_Temp_Day',
    'MODIS_Cloud_Top_Temp',
    6,
  ),
  gibs(
    'imerg',
    'Satellite',
    'IMERG precipitation',
    'Global half-hourly GPM rain and snow water equivalent rates. Usually several hours behind radar.',
    'mm/h',
    'IMERG_Precipitation_Rate_30min',
    'GPM_Precipitation_Rate',
    6,
    30,
  ),
  landPass('hls-l30'),
  landPass('hls-s30'),
  smoke(),
  geomet(
    'pm25',
    'Air quality',
    'Surface PM2.5',
    'Regional FireWork forecast of surface fine particles, including smoke and other sources.',
    'µg/m³',
    'RAQDPS.SFC_PM2.5',
    'PM2.5_0to100ugm3_Dis',
    { provider: 'ECCC RAQDPS', maxZoom: 7 },
  ),
  gibs(
    'aerosol',
    'Air quality',
    'Aerosol optical depth',
    'Aqua MODIS daily daytime retrievals across the full atmospheric column. Clouds can obscure the signal.',
    'AOD',
    'MODIS_Aqua_Aerosol_Optical_Depth_3km',
    'MODIS_VIIRS_AOD',
    6,
  ),
  gibs(
    'aerosol-type',
    'Air quality',
    'Aerosol type',
    'Daily NOAA-21 VIIRS Deep Blue classification of dust, smoke, high-altitude smoke and pyrocumulonimbus. Gaps occur at night and under clouds.',
    'class',
    'VIIRS_NOAA21_Aerosol_Type_Deep_Blue_Land_Ocean',
    'VIIRS_Aerosol_Type_Deep_Blue',
    6,
  ),
  gibs(
    'dust',
    'Air quality',
    'Dust score',
    'Aqua AIRS daytime dust detection score. Higher values indicate stronger evidence of dust.',
    'score',
    'AIRS_L2_Dust_Score_Day',
    'AIRS_Dust_Score',
    6,
  ),
  gibs(
    'sst',
    'Ocean',
    'Sea surface temperature',
    'Daily global GHRSST MUR analysis, combining satellite and in-situ observations.',
    '°C',
    'GHRSST_L4_MUR_Sea_Surface_Temperature',
    'GHRSST_Sea_Surface_Temperature',
    7,
  ),
  gibs(
    'sst-anomaly',
    'Ocean',
    'Sea temperature anomaly',
    'Daily global GHRSST MUR sea surface temperature departure from climatology.',
    '°C',
    'GHRSST_L4_MUR_Sea_Surface_Temperature_Anomalies',
    'GHRSST_Sea_Surface_Temperature_Anomalies',
    7,
  ),
  geomet(
    'waves',
    'Ocean',
    'Global waves',
    '25 km forecast of significant wave height from both wind waves and swell.',
    'm',
    'GDWPS_25km_HTSGW_PT1H',
    'MODELWAVEHEIGHT_OCEAN-LINEAR',
    { provider: 'ECCC GDWPS', maxZoom: 6 },
  ),
  geomet(
    'waves-coastal',
    'Ocean',
    'Coastal waves',
    '2.5 km forecast of significant wave height off the Canadian coasts.',
    'm',
    'RDWPS_2.5km_SignificantWaveHeight',
    'MODELWAVEHEIGHT_OCEAN-LINEAR',
    { provider: 'ECCC RDWPS' },
  ),
  geomet(
    'sea-global',
    'Ocean',
    'Global ocean temperature',
    'Forecast temperature in the top half metre of the ocean.',
    '°C',
    'OCEAN.GIOPS.2D_TM2',
    'SeaWaterPotentialTemp_Dis',
    { provider: 'ECCC GIOPS', cadence: 180, maxZoom: 6 },
  ),
  geomet(
    'sea-coastal',
    'Ocean',
    'BC ocean temperature',
    '2 km forecast temperature in the top half metre off the BC coast.',
    '°C',
    'CIOPS-West_2km_SeaWaterPotentialTemp_0.5m',
    'SeaWaterPotentialTemp_Dis',
    { provider: 'ECCC CIOPS-West' },
  ),
  ...forecasts,
]

export type ImageryId = (typeof IMAGERY_LAYERS)[number]['id']
export type ImageryLayer = Product<ImageryId>
export type ImagerySelection = Partial<Record<ImageryId, number>>

export function metadataUrl(product: ImageryLayer): string {
  const source = product.source
  switch (source.service) {
    case 'gibs':
      // Domains lists just this product's acquisition periods. The full WMTS
      // capabilities are ~6 MB and would need parsing for every refresh.
      return `${GIBS}/wmts/epsg3857/best/1.0.0/${source.layer}/default/GoogleMapsCompatible_Level${product.maxZoom}/all/1998-01-01.xml`
    case 'wms':
      return `${source.url}?service=WMS&version=1.3.0&request=GetCapabilities${source.url === GEOMET ? `&layer=${source.layer}` : ''}`
    case 'hms':
      return `${HMS}/query?where=1%3D1&outFields=Start,End_,Density,Satellite&returnGeometry=true&outSR=4326&f=geojson`
  }
}

function iso(time: number) {
  return new Date(time).toISOString().replace('.000Z', 'Z')
}

export function tileTemplate(product: ImageryLayer, time: number, run: number | null): string {
  const source = product.source
  if (source.service === 'gibs') {
    const date = source.daily ? iso(time).slice(0, 10) : iso(time)
    return `${GIBS}/wmts/epsg3857/best/${source.layer}/default/${date}/GoogleMapsCompatible_Level${product.maxZoom}/{z}/{y}/{x}.${source.extension}`
  }
  if (source.service !== 'wms') throw new Error('This product has no raster tiles.')
  const cycle = run === null ? '' : `&DIM_REFERENCE_TIME=${encodeURIComponent(iso(run))}`
  return `${source.url}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${source.layer}&STYLES=${source.style}&CRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=512&HEIGHT=512&FORMAT=image/png&TRANSPARENT=TRUE&TIME=${encodeURIComponent(iso(time))}${cycle}`
}
