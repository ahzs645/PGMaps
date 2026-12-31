import { formatDate } from '@/lib/format'
import { shiftIsoDate, todayIsoDate } from '@/lib/imageryFeeds/feed'
import { gibsTiles } from '@/lib/imageryFeeds/gibsHlsFeed'

/** NASA Terra MOD11A2, provided as ready-coloured tiles by GIBS. Its warm-season
 * composites have different dates and footprints from the Landsat scene catalogue.
 * https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml */
export const SURFACE_ID = 'heat-surface-temperature'
export const SURFACE_CREDIT = 'NASA GIBS · Terra MODIS · MOD11A2'
export const SURFACE_NOTE =
  'Eight-day daytime land surface temperature, about 1 km per pixel. Clouds and missing observations can leave gaps. Air temperatures and shade at individual trees can differ.'
export const SURFACE_OPACITIES = [25, 50, 75, 100]
const product = 'MODIS_Terra_L3_Land_Surface_Temp_8Day_Day'
const maxZoom = 7

/** Stops sampled in °C from NASA's Kelvin colour scale.
 * https://gibs.earthdata.nasa.gov/colormaps/v1.3/MODIS_Land_Surface_Temp.xml */
export const SURFACE_SCALE = [
  { c: 0, color: '#57ff34' },
  { c: 10, color: '#95ff00' },
  { c: 20, color: '#d7ff00' },
  { c: 30, color: '#fff100' },
  { c: 40, color: '#ffbe00' },
  { c: 50, color: '#ff8800' },
  { c: 60, color: '#ff5800' },
]

export function surfaceLayer(date: string) {
  return {
    tiles: [gibsTiles(product, date, maxZoom)],
    tileSize: 256,
    maxZoom,
    attribution: SURFACE_CREDIT,
    resampling: 'nearest' as const,
    fadeDuration: 0,
  }
}

export function surfacePeriod(date: string) {
  const start = formatDate(date, { timeZone: 'UTC', year: undefined })
  const end = formatDate(shiftIsoDate(date, 7), { timeZone: 'UTC' })
  return start + ' – ' + end
}

/** Each composite begins 8n days from 1 January, including leap years. Leave
 * four weeks for the standard products to arrive before offering a period. */
export function surfaceDates(today = todayIsoDate()) {
  const cutoff = shiftIsoDate(today, -35)
  const dates: string[] = []
  for (let year = Number(today.slice(0, 4)); year >= 2021; year--) {
    for (let day = 272; day >= 120; day -= 8) {
      const date = shiftIsoDate(year + '-01-01', day)
      if (date.slice(5, 7) >= '05' && date <= cutoff) dates.push(date)
    }
  }
  return dates
}

export type SurfaceChoice = { enabled: boolean; date: string; opacity: number }
export function defaultSurface(today = todayIsoDate()): SurfaceChoice {
  const dates = surfaceDates(today)
  return { enabled: false, date: dates.find((d) => d.slice(5, 7) === '08') ?? dates[0], opacity: 75 }
}

/** Compare the same part of the summer, even across leap years. */
export function surfaceOptions(date: string, dates: readonly string[]) {
  const year = date.slice(0, 4)
  const years = Array.from(new Set(dates.map((d) => d.slice(0, 4)))).map((y) => ({ value: y, label: y }))
  const periods = dates.filter((d) => d.startsWith(year)).map((value) => ({ value, label: surfacePeriod(value) }))
  const day = (iso: string) => Date.parse('2000' + iso.slice(4))
  function inYear(value: string) {
    const target = day(date)
    return (
      dates
        .filter((d) => d.startsWith(value))
        .sort((a, b) => Math.abs(day(a) - target) - Math.abs(day(b) - target))[0] ?? date
    )
  }
  return { year, years, periods, inYear }
}
