import { destination } from '@/features/terrain-viewshed/model'
import { cycloneColor, hurricaneCategory, NHC_WIND_BANDS } from './cyclones'
import { gefsRecords, GEFS_CREDIT, MILTON_CYCLE as CYCLE, type GefsTracks } from './gefs'
import { HOUR, utc, type HazardFeed, type HazardRecord } from './records'
import { tropicalAnalysis, tropicalBulletin } from './tropicalArchive'
import { waveArchive } from './waveArchive'

export const TROPICAL_REPLAY = {
  label: 'Hurricane Milton',
  time: CYCLE + 3 * HOUR,
  center: [-84.5, 25.5] as [number, number],
  zoom: 4.4,
}

export const MILTON_WIND_BANDS = NHC_WIND_BANDS

type Quadrants = [ne: number, se: number, sw: number, nw: number]
type Forecast = [hour: number, lon: number, lat: number, wind: number, r34: Quadrants, r50?: Quadrants, r64?: Quadrants]

// NHC forecast archive, https://ftp.nhc.noaa.gov/atcf/archive/2024/aal142024.dat.gz
// OFCL records at 2024100812, lead hours 3..120. Knots and nautical miles.
// The 3 h advisory position at 15 UTC lists MSLP 929 hPa. Leads 72+ are EX.
const FORECAST: Forecast[] = [
  [3, -88.4, 22.7, 130, [90, 80, 80, 90], [45, 45, 45, 45], [25, 25, 25, 25]],
  [12, -87.2, 23.6, 130, [120, 100, 100, 110], [50, 50, 45, 50], [30, 25, 25, 25]],
  [24, -85.5, 25.2, 125, [150, 130, 110, 130], [60, 60, 50, 60], [30, 30, 30, 30]],
  [36, -83.8, 26.8, 110, [190, 140, 120, 150], [90, 60, 60, 80], [30, 30, 35, 35]],
  [48, -81.5, 28.1, 85, [240, 150, 120, 160], [100, 60, 50, 80], [20, 20, 20, 20]],
  [60, -78.4, 29.1, 65, [260, 150, 150, 200], [110, 50, 50, 70], [20, 20, 20, 20]],
  [72, -74.9, 29.7, 55, [240, 130, 160, 170], [80, 0, 40, 40]],
  [96, -67.9, 30.4, 45, [130, 120, 110, 90]],
  [120, -60.6, 31.8, 35, [0, 120, 0, 0]],
]
export const TROPICAL_REPLAY_TIMES = FORECAST.map(([hour]) => CYCLE + hour * HOUR)
// Retrospective NHC best track. Rows [DDHH UTC, lon, lat, sustained kt, hPa]
// through the forecast cycle. https://ftp.nhc.noaa.gov/atcf/archive/2024/bal142024.dat.gz
const BEST = [
  [518, -95.5, 22.5, 35, 1006],
  [600, -95.5, 22.7, 35, 1004],
  [606, -95.2, 22.6, 45, 999],
  [612, -94.8, 22.5, 55, 991],
  [618, -94.1, 22.5, 70, 986],
  [700, -93.4, 22.5, 75, 981],
  [706, -92.9, 22.1, 90, 972],
  [712, -92.2, 21.8, 120, 943],
  [718, -91.3, 21.7, 150, 908],
  [720, -90.9, 21.8, 155, 895],
  [800, -90.4, 21.8, 145, 902],
  [806, -89.5, 21.9, 125, 925],
  [812, -88.8, 22.5, 125, 929],
]

/** Maximum reach by quadrant. The straight sector joins depict the agency
 * reporting convention, not a measured isopleth or a track uncertainty cone. */
function windFootprint(center: number[], radii: Quadrants): GeoJSON.Polygon {
  const ring = radii.flatMap((radius, q) =>
    radius === 0
      ? [center]
      : Array.from({ length: 19 }, (_, i) => {
          const { lng, lat } = destination({ lng: center[0], lat: center[1] }, q * 90 + i * 5, radius * 1852)
          return [lng, lat]
        }),
  )
  ring.push(ring[0])
  return { type: 'Polygon', coordinates: [ring.reverse()] }
}

/** With `gefs`, the ensemble's archived tracks are drawn under the advisory. */
export function milton(requested: number | null, gefs?: GefsTracks): HazardFeed {
  const index =
    requested === null || requested > TROPICAL_REPLAY_TIMES[TROPICAL_REPLAY_TIMES.length - 1]
      ? 0
      : Math.max(0, TROPICAL_REPLAY_TIMES.filter((time) => time <= requested).length - 1)
  const [, x, y, , r34, r50, r64] = FORECAST[index]
  const asOf = TROPICAL_REPLAY_TIMES[index]
  const rows: HazardRecord['rows'] = [['Cycle', utc(CYCLE)]]
  const records: HazardRecord[] = [
    {
      title: 'Milton · best track',
      geometry: { type: 'LineString', coordinates: BEST.map((row) => row.slice(1, 3)) },
      color: '#b7dffa',
      rows: [['Through', utc(CYCLE)]],
      note: 'Post-season analysis up to the forecast cycle.',
    },
    {
      title: 'Milton · forecast',
      geometry: {
        type: 'LineString',
        coordinates: [BEST[BEST.length - 1].slice(1, 3), ...FORECAST.map(([, lon, lat]) => [lon, lat])],
      },
      line: 'dashed',
      color: '#f1d2ff',
      rows,
      note: 'Forecast centre positions from the October 8 advisory.',
    },
  ]
  for (const [i, radii] of [r34, r50, r64].entries()) {
    const { label, color } = MILTON_WIND_BANDS[i]
    if (!radii) continue
    records.push({
      geometry: windFootprint([x, y], radii),
      color,
      title: `Milton · ${label} wind radii`,
      subtitle: utc(asOf),
      rows: [...rows, ['NE · SE · SW · NW', radii.join(' · ') + ' nmi']],
      note: 'Maximum extent in each quadrant. Winds vary inside these sectors.',
    })
  }
  for (const [ddhh, lon, lat, wind, pressure] of BEST) {
    records.push({
      geometry: { type: 'Point', coordinates: [lon, lat] },
      color: cycloneColor(wind),
      radius: 4,
      title: 'Milton · best track',
      subtitle: utc(Date.UTC(2024, 9, Math.floor(ddhh / 100), ddhh % 100)),
      rows: [
        ['Wind', wind + ' kt'],
        ['Pressure', pressure + ' hPa'],
      ],
      note: 'Post-season NHC analysis.',
    })
  }
  FORECAST.forEach(([hour, lon, lat, wind], i) => {
    const stage = hour >= 72 ? 'Extratropical' : 'Category ' + hurricaneCategory(wind)
    records.push({
      geometry: { type: 'Point', coordinates: [lon, lat] },
      color: cycloneColor(wind),
      radius: index === i ? 11 : 6,
      title: 'Milton · ' + (i === 0 ? 'advisory position' : 'forecast'),
      subtitle: utc(TROPICAL_REPLAY_TIMES[i]),
      label: index === i ? `Milton · ${wind} kt` : `+${hour} h`,
      rows: [...rows, ['Stage', stage], ['Wind', wind + ' kt'], ['Pressure', i === 0 ? '929 hPa' : undefined]],
      note: 'Archived NHC forecast from 8 October 2024.',
    })
  })
  const url = 'https://www.nhc.noaa.gov/archive/2024/MILTON.shtml'
  return {
    source: gefs ? 'NHC Milton · advisory 15 UTC / ' + GEFS_CREDIT : 'NHC · Milton archive',
    focus: [x, y],
    asOf,
    archive: true,
    note: 'Best track and dashed forecast',
    records: [...(gefs ? gefsRecords(gefs, asOf) : []), ...records.map((r) => ({ ...r, url }))],
  }
}

/** Each basin has a different publication schedule. Use its latest
 * nominal discussion through this frame, independently of the OFCL run. */
export function miltonAxes(time = TROPICAL_REPLAY_TIMES[0], motion = false): HazardFeed {
  const atlantic = tropicalBulletin(time, 'AT')
  const pacific = tropicalBulletin(time, 'EP')
  return {
    source: 'NHC historical analyses via Iowa State',
    asOf: Math.max(atlantic?.issued ?? 0, pacific?.issued ?? 0),
    archive: true,
    note: 'Retrospective NHC surface analyses',
    records: [...tropicalAnalysis(time, 'AT'), ...tropicalAnalysis(time, 'EP'), ...waveArchive(time, motion)],
  }
}
