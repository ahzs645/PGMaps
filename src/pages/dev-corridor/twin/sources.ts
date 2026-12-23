import type { Source } from './model'

const cer = 'https://open.canada.ca/data/en/dataset/'
export const sources = {
  hotspots: { label: 'CWFIS satellite hotspots, 2023', href: 'https://cwfis.cfs.nrcan.gc.ca/datamart' },
  perimeter: {
    label: 'BC Wildfire Service perimeter K21633',
    href: 'https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-historical',
  },
  transmission: {
    label: 'BC transmission lines',
    href: 'https://catalogue.data.gov.bc.ca/dataset/bc-transmission-lines',
  },
  weather: { label: 'Environment Canada hourly climate', href: 'https://api.weather.gc.ca/collections/climate-hourly' },
  forecast: { label: 'NOAA GFS forecast archive', href: 'https://registry.opendata.aws/noaa-gfs-bdp-pds/' },
  ensemble: {
    label: 'NOAA GEFS ensemble, by dynamical.org (CC BY 4.0)',
    href: 'https://dynamical.org/catalog/noaa-gefs-forecast-35-day/',
  },
  gauge: {
    label: 'Water Survey of Canada 08LG048',
    href: 'https://wateroffice.ec.gc.ca/report/historical_e.html?stn=08LG048',
  },
  incidents: { label: 'CER pipeline incidents', href: `${cer}7dffedc4-23fa-440c-a36d-adf5a6cc09f1` },
  contraventions: {
    label: 'CER damage-prevention contraventions',
    href: `${cer}43c4a4ea-6da8-4b02-8f07-986caafd9223`,
  },
  parcels: {
    label: 'ParcelMap BC parcel fabric',
    href: 'https://catalogue.data.gov.bc.ca/dataset/parcelmap-bc-parcel-fabric',
  },
  osm: { label: 'OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' },
  sentinel: {
    label: 'Copernicus Sentinel-2',
    href: 'https://sentinels.copernicus.eu/web/sentinel/sentinel-data-access',
  },
  river: {
    label: 'BC Freshwater Atlas',
    href: 'https://catalogue.data.gov.bc.ca/dataset/freshwater-atlas-stream-network',
  },
  terrain: { label: 'Terrain tiles on AWS', href: 'https://registry.opendata.aws/terrain-tiles/' },
  lidar: { label: 'LidarBC, July 2024', href: 'https://lidar.gov.bc.ca/' },
  lidar2021: {
    label: 'LidarBC, 29 July 2021',
    href: 'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093h/2021/pointcloud/bc_093h039_2_3_3_xyes_8_utm10_2021.laz',
  },
  teareCreek: {
    label: 'BC Wildfire Service perimeter G30210',
    href: 'https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-historical',
  },
  climate: {
    label: 'Environment Canada daily climate',
    href: 'https://api.weather.gc.ca/collections/climate-daily',
  },
  floods1950: {
    label: 'B.C. floods and landslides, 1950 to 1979',
    href: 'https://www.env.gov.bc.ca/wsd/public_safety/flood/pdfs_word/floods_landslides_south2.pdf',
  },
  floods1980: {
    label: 'B.C. floods and landslides, 1980 to 2006',
    href: 'https://www.env.gov.bc.ca/wsd/public_safety/flood/pdfs_word/floods_landslides_south3.pdf',
  },
  floodUpdate: {
    label: 'CER flood response, December 2021',
    href: 'https://neb-one.gc.ca/en/about/news-room/whats-new/2021/cer-response-to-bc-flooding-december-6-2021-update.html',
  },
  fireAirspace: {
    label: 'Canadian Aviation Regulations, section 601.15',
    href: 'https://laws-lois.justice.gc.ca/eng/regulations/SOR-96-433/section-601.15.html',
  },
  dronesAtFires: {
    label: 'Transport Canada on drones near wildfires',
    href: 'https://www.canada.ca/en/transport-canada/news/2026/07/reminder-flying-a-drone-near-wildfires-is-illegal-and-dangerous.html',
  },
  tsbShelley: {
    label: 'TSB investigation P18H0088',
    href: 'https://bst-tsb.gc.ca/eng/rapports-reports/pipeline/2018/p18h0088/p18h0088.html',
  },
  tsbBurnaby: {
    label: 'TSB investigation P07H0040',
    href: 'https://bst-tsb.gc.ca/eng/rapports-reports/pipeline/2007/p07h0040/p07h0040.html',
  },
  tsbCoquihalla: {
    label: 'TSB investigation P00H0037',
    href: 'https://bst-tsb.gc.ca/sites/default/files/rapports-reports/pipeline/P00H0037/eng/P00H0037.pdf',
  },
  impactRadius: {
    label: 'US rule for the impact radius, 49 CFR 192.903',
    href: 'https://www.law.cornell.edu/cfr/text/49/192.903',
  },
  impactArea: {
    label: 'CER Filing Manual, Guide E',
    href: 'https://www.cer-rec.gc.ca/en/applications-hearings/submit-applications-documents/filing-manuals/filing-manual/filing-manual-guide-e-change-class-location-opr-s-42.html',
  },
  census: {
    label: 'Statistics Canada, 2021 census blocks',
    href: 'https://catalogue.data.gov.bc.ca/dataset/census-geographic-attribute-file',
  },
  bushCreek: {
    label: 'BC Hydro, Shuswap restoration',
    href: 'https://www.bchydro.com/news/press_centre/news_releases/2023/shuswap-restoration.html',
  },
} satisfies Record<string, Source>
