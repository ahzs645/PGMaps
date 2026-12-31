import {
  dedupeRows,
  parseCsv,
  rowsFromJsonPayload,
  type RawMonitor,
  type BcAirStationRow,
  type SpartanMonitorRow,
} from './monitorRows'

type Sources = { csv: (path: string) => Promise<string>; json: (path: string) => Promise<unknown> }

function parseSpartanRows(text: string): RawMonitor[] {
  if (!text) return []

  return (parseCsv(text) as unknown as SpartanMonitorRow[]).map((row) => ({
    id: row.Site_Code,
    name: row.City && row.Country ? `${row.City}, ${row.Country}` : row.City || row.Site_Code,
    network: 'SPARTAN',
    latitude: row.Latitude,
    longitude: row.Longitude,
    status: row.End_date ? 'inactive' : 'active',
    parameters: ['PM2.5', 'Aerosol'],
    source: 'spartan',
    date: row.End_date || row.Start_date,
  }))
}

function parseBcEnvRows(text: string): RawMonitor[] {
  if (!text) return []

  return (parseCsv(text) as unknown as BcAirStationRow[]).map((row) => ({
    id: row.SERIAL_CODE || row.EMS_ID,
    name: row.STATION_NAME,
    network: 'BC ENV',
    latitude: row.LATITUDE,
    longitude: row.LONGITUDE,
    city: row.CITY,
    province: 'BC',
    status: row.STATUS,
    parameters: ['PM2.5', 'O3', 'NO2', 'PM10', 'SO2'],
    source: row.CATEGORY || 'bc-env',
    date: row.DATE_PST,
    pm25Recent: row.PM25,
    pm25TwentyFourHour: row.PM25_24,
  }))
}

export async function supplementalMonitorRows({ csv, json }: Sources): Promise<RawMonitor[]> {
  const optional = (path: string, network: string) =>
    json(path)
      .then((data) => rowsFromJsonPayload(data, network))
      .catch(() => [])
  const [spartanRows, ascentRows, bcEnvRows, improveRows, nattsRows, ncoreRows, nearRoadRows, pm25SpeciationRows] =
    await Promise.all([
      csv('/data/spartan.csv')
        .then(parseSpartanRows)
        .catch(() => []),
      optional('/data/ascent-sites.json', 'ASCENT'),
      csv('/data/bc/bc_air_monitoring_stations.csv')
        .then(parseBcEnvRows)
        .catch(() => []),
      optional('/data/epa/improve.json', 'EPA IMPROVE'),
      optional('/data/epa/natts.json', 'EPA NATTS'),
      optional('/data/epa/ncore.json', 'EPA NCORE'),
      optional('/data/epa/near_road.json', 'EPA NEAR ROAD'),
      optional('/data/epa/pm25_speciation.json', 'EPA CSN STN'),
    ])

  return [
    ...spartanRows,
    ...ascentRows,
    ...bcEnvRows,
    ...improveRows,
    ...nattsRows,
    ...ncoreRows,
    ...nearRoadRows,
    ...pm25SpeciationRows,
  ]
}

// Both clients use the same network rows, optional sources and deduplication for published maps.
export async function staticMonitorRows(sources: Sources): Promise<RawMonitor[]> {
  let rows: RawMonitor[]
  try {
    rows = parseCsv(await sources.csv('/data/monitors.csv'))
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    const data = await sources.json('/data/monitors/all.json')
    if (!Array.isArray(data)) throw error
    rows = data
  }
  return dedupeRows([...rows, ...(await supplementalMonitorRows(sources))])
}
