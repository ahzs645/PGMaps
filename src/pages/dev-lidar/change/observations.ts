import { surveyCrowns } from '@/lib/forestry/crowns'
import { sentinelPair, sentinelScene, type Index } from '@/lib/forestry/sentinel'
import forest from './forest.sentinel.json'
import hillside from './hillside.sentinel.json'
import open from './open.sentinel.json'
import landscape from './landscape.sentinel.json'
import { observation } from './landscape'
import type { Scan, Site, Tile, View } from './surveys'

const tiles = { forest, hillside, open }
export const dates = Object.keys(forest.scenes).sort()
const first = '2018-07-24',
  summer = '2020-06-23',
  pre = '2021-06-18',
  post = '2021-09-21',
  flight = '2021-11-25',
  later = '2022-07-13'
export const metrics = {
  ndvi: 'NDVI · greenness',
  ndmi: 'NDMI · moisture',
  nbr: 'NBR · burn ratio',
  dnbr: 'dNBR · burn change',
  recovery: 'NBR · recovery',
}
export type Metric = keyof typeof metrics
export function isMetric(key: string): key is Metric {
  return Object.prototype.hasOwnProperty.call(metrics, key)
}
export function plotOf(cell: number) {
  return Math.floor(cell / 4000) * 10 + Math.floor((cell % 200) / 20)
}
export function spectralDay(view: View) {
  return view.spectral ?? (view.flight ? flight : first)
}
export function metricLabel(view: View) {
  if (view.surface === 'dnbr') return 'Jun − Sep 2021'
  if (view.surface === 'recovery') return 'Jul 2022 − Sep 2021'
  return spectralDay(view)
}
export function metricGrid(site: Site, view: View) {
  const { surface } = view
  if (!isMetric(surface)) return
  const grid = tiles[site]
  if (surface === 'dnbr' || surface === 'recovery') {
    const burn = surface === 'dnbr'
    const pair = burn ? sentinelPair(grid, pre, post) : sentinelPair(grid, post, later)
    return Array.from({ length: 100 }, (_, i) => {
      const p = pair.plot(i)
      return p && (p.before.nbr - p.after.nbr) * (burn ? 1 : -1)
    })
  }
  const scene = sentinelScene(grid, spectralDay(view))
  return Array.from({ length: 100 }, (_, i) => scene.read(i)?.[surface as Index])
}

export const burnPair = (site: Site) => sentinelPair(tiles[site], pre, post)
export const recoveryPair = (site: Site) => sentinelPair(tiles[site], post, later)
export const surveyPair = (site: Site) => sentinelPair(tiles[site], pre, flight)

/** Keep the survey structure and imagery clock independent. No later scenes feed earlier views. */
export function modelEvidence(site: Site, view: View) {
  if (view.surface === 'trees') return view.flight ? surveyPair(site) : undefined
  if (view.surface !== 'landscape') return
  const day = observation(view).date
  if (day >= later) return sentinelPair(landscape, pre, later)
  if (day >= post) return sentinelPair(landscape, pre, post)
  if (day >= pre) return sentinelPair(landscape, summer, pre)
  if (day >= summer) return sentinelPair(landscape, first, summer)
}

export function structurePlots(scan: Scan) {
  const { original, fitted, asymmetric } = surveyCrowns(scan)
  const plots = Array.from({ length: 100 }, () => ({ high: 0, valid: 0, crowns: 0, fitted: 0, asymmetric: 0 }))
  scan.canopy.forEach((height, i) => {
    const p = plots[plotOf(i)]
    p.crowns += original.footprint[i]
    p.fitted += fitted.footprint[i]
    p.asymmetric += asymmetric.footprint[i]
    if (height >= 0) p.valid++
    if (height > 500) p.high++
  })
  return plots.map((p) => ({
    high: p.valid >= 320 ? p.high / p.valid : undefined,
    crowns: p.crowns / 400,
    fitted: p.fitted / 400,
    asymmetric: p.asymmetric / 400,
  }))
}

export function pairedStructure(tile: Tile) {
  const pair = surveyPair(tile.id)
  const plots = structurePlots(tile.scans[1])
  let count = 0,
    high = 0,
    crowns = 0,
    fitted = 0,
    asymmetric = 0
  plots.forEach((plot, i) => {
    if (plot.high === undefined || !pair.plot(i)) return
    high += plot.high
    crowns += plot.crowns
    fitted += plot.fitted
    asymmetric += plot.asymmetric
    count++
  })
  if (!count) return
  return { count, high: high / count, crowns: crowns / count, fitted: fitted / count, asymmetric: asymmetric / count }
}

export function plotCSV(tile: Tile) {
  const scenes = dates.map((day) => sentinelScene(tiles[tile.id], day))
  const [a, b] = tile.scans.map(structurePlots)
  const rows = [
    'east_m,north_m,canopy_gt5_fraction_2018,crown_fraction_2018,canopy_gt5_fraction_2021,crown_fraction_2021,' +
      dates.flatMap((day) => ['ndvi', 'ndmi', 'nbr'].map((metric) => metric + '_' + day)).join(',') +
      ',dnbr_jun_sep_2021,nbr_change_sep_2021_jul_2022,fitted_fraction_2018,fitted_fraction_2021,asymmetric_fraction_2018,asymmetric_fraction_2021',
  ]
  const burn = metricGrid(tile.id, { flight: 1, surface: 'dnbr' })!
  const recovery = metricGrid(tile.id, { flight: 1, surface: 'recovery' })!
  for (let i = 0; i < 100; i++) {
    rows.push(
      [
        (i % 10) * 20 - 90,
        Math.floor(i / 10) * 20 - 90,
        a[i].high,
        a[i].crowns,
        b[i].high,
        b[i].crowns,
        ...scenes.flatMap((scene) => {
          const v = scene.read(i)
          return [v?.ndvi, v?.ndmi, v?.nbr]
        }),
        burn[i]?.toFixed(3),
        recovery[i]?.toFixed(3),
        a[i].fitted,
        b[i].fitted,
        a[i].asymmetric,
        b[i].asymmetric,
      ].join(','),
    )
  }
  return rows.join('\n')
}
