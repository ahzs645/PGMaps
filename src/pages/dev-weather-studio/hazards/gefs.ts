import { fetchJson } from '@/lib/fetchJson'
import tracksUrl from './milton-gefs.json?url'
import { HOUR, utc, type HazardRecord } from './records'

// scripts/weather-studio/milton-gefs.mjs extracts the 2024100812 ATCF
// records. Keep the published AEMN, never an average of displayed members.
export const MILTON_CYCLE = Date.UTC(2024, 9, 8, 12)
export const GEFS_CREDIT = 'NOAA GEFS · 8 Oct 2024 12 UTC'
export const GEFS_ARCHIVE = 'https://ftp.nhc.noaa.gov/atcf/archive/2024/'
export const GEFS_BANDS = {
  member: { label: '30 members', color: '#8bccff' },
  control: { label: 'Control', color: '#6ff5ad' },
  mean: { label: 'Mean', color: '#fff48a' },
} as const

/** A track per member: longitude, latitude, wind (kt) and pressure (hPa) every six hours. */
export type GefsTracks = Readonly<Record<string, readonly (readonly [number, number, number, number])[]>>

export const loadGefs = (signal?: AbortSignal) => fetchJson<GefsTracks>(tracksUrl, signal)

/** The advisory starts at 15 UTC between the 12 and 18 UTC GEFS samples.
 * Show the preceding published point at its own time, never interpolate. */
export function gefsTime(time: number) {
  const step = 6 * HOUR
  return MILTON_CYCLE + step * Math.floor((time - MILTON_CYCLE) / step)
}

export function gefsRecords(tracks: GefsTracks, time: number): HazardRecord[] {
  if (!Number.isFinite(time) || time < MILTON_CYCLE || time > MILTON_CYCLE + 120 * HOUR) return []
  const valid = gefsTime(time)
  const index = (valid - MILTON_CYCLE) / (6 * HOUR)
  return Object.entries(tracks).flatMap(([name, steps]): HazardRecord[] => {
    const ensemble = name === 'AEMN' ? 'mean' : name === 'AC00' ? 'control' : 'member'
    const { color } = GEFS_BANDS[ensemble]
    const [lon, lat, wind, pressure] = steps[index]
    const common: Pick<HazardRecord, 'ensemble' | 'color' | 'title' | 'url' | 'note'> = {
      ensemble,
      color,
      title: 'GEFS ' + ensemble + ' · ' + name,
      url: GEFS_ARCHIVE,
      note: 'Archived model guidance. Member spread does not define a probability or an official forecast cone.',
    }
    const rows: HazardRecord['rows'] = [['Initialized', utc(MILTON_CYCLE)]]
    return [
      {
        ...common,
        geometry: { type: 'LineString', coordinates: steps.map(([x, y]) => [x, y]) },
        subtitle: '6-hourly centre track',
        rows: [...rows, ['Through', utc(MILTON_CYCLE + 120 * HOUR)]],
      },
      {
        ...common,
        geometry: { type: 'Point', coordinates: [lon, lat] },
        radius: ensemble === 'member' ? 2.8 : 5,
        subtitle: utc(valid),
        label: ensemble === 'mean' ? 'GEFS mean' : undefined,
        rows: [...rows, ['Lead', 6 * index + ' h'], ['Model wind', wind + ' kt'], ['Pressure', pressure + ' hPa']],
      },
    ]
  })
}
