/**
 * A field file as trees or as plot volumes, by its column names (case and punctuation ignored):
 *
 * - **Trees**: a plot column, species, DBH (cm) and height (m); optionally live/dead, BEC zone, a
 *   per-tree expansion (trees/ha) and the plot's longitude/latitude. FAIB's `faib_tree_detail.csv`
 *   reads as is (`CLSTR_ID`+`PLOT`, `SPECIES`, `DBH`, `HEIGHT`, `LV_D`, `PHF_TREE`).
 * - **Plots**: a plot column and a volume per hectare column (`m3ha`, `vol_ha`, `VHA_*`…), with
 *   optional longitude/latitude.
 *
 * DOM and network free.
 */
import { parseCsvRows } from '@/lib/parseCsv'
import type { FieldTree } from './fieldSample'

export interface FieldPlotVolume {
  id: string
  lonLat: [number, number] | null
  m3ha: number
}

export type FieldFile =
  | { kind: 'trees'; trees: FieldTree[]; skipped: number; perHaColumn: string | null; clusterColumn: string | null }
  | { kind: 'plots'; plots: FieldPlotVolume[]; skipped: number; volumeColumn: string }

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const find = (header: string[], names: string[]) => {
  const keys = header.map(key)
  for (const n of names) {
    const i = keys.indexOf(n)
    if (i >= 0) return i
  }
  return -1
}
const num = (v: string | undefined) => {
  if (v === undefined || v.trim() === '' || /^na$/i.test(v.trim())) return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}

export function readFieldFile(text: string): FieldFile {
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ''))
  if (rows.length < 2) throw Error('The file has no rows under its header.')
  const header = rows[0]
  const at = (names: string[]) => find(header, names)
  const cluster = at(['clstrid', 'cluster'])
  const plotCol = at(['plot', 'plotid', 'plotno', 'plotnumber', 'plotname', 'sampleid', 'site', 'siteidentifier'])
  if (plotCol < 0 && cluster < 0) throw Error('No plot column: name one plot, plot_id or CLSTR_ID.')
  const lon = at(['lon', 'lng', 'long', 'longitude', 'x'])
  const lat = at(['lat', 'latitude', 'y'])
  const lonLatOf = (r: string[]): [number, number] | null => {
    const x = num(r[lon]),
      y = num(r[lat])
    return lon >= 0 && lat >= 0 && x !== null && y !== null && Math.abs(x) <= 180 && Math.abs(y) <= 90 ? [x, y] : null
  }
  const plotOf = (r: string[]) =>
    [cluster >= 0 ? r[cluster] : '', plotCol >= 0 && plotCol !== cluster ? r[plotCol] : ''].filter(Boolean).join(' / ')
  const dbh = at(['dbh', 'dbhcm', 'diameter'])
  const species = at(['species', 'sp', 'spp', 'speciescode', 'spcd'])
  if (dbh >= 0 && species >= 0) {
    const height = at(['height', 'ht', 'heightm', 'totalheight'])
    const status = at(['lvd', 'livedead', 'status', 'treeclass', 'live'])
    const bec = at(['bec', 'beczone', 'zone'])
    const perHa = at(['phftree', 'perha', 'tph', 'treesperha', 'expansion', 'expansionfactor', 'stemsperha'])
    let skipped = 0
    const trees: FieldTree[] = []
    for (const r of rows.slice(1)) {
      const d = num(r[dbh])
      if (d === null || !r[species]) {
        skipped++
        continue
      }
      const s = status >= 0 ? (r[status] ?? '').trim().toUpperCase() : ''
      trees.push({
        plot: plotOf(r) || '1',
        species: r[species].trim(),
        dbhCm: d,
        heightM: height >= 0 ? num(r[height]) : null,
        live: !(s === 'D' || s === 'DEAD' || s === 'FALSE' || s === '0'),
        bec: bec >= 0 ? (r[bec] ?? '').trim() : undefined,
        lonLat: lonLatOf(r),
        perHa: perHa >= 0 ? num(r[perHa]) : null,
      })
    }
    if (!trees.length) throw Error('No tree rows have a DBH and a species.')
    return {
      kind: 'trees',
      trees,
      skipped,
      perHaColumn: perHa >= 0 ? header[perHa] : null,
      clusterColumn: cluster >= 0 && plotCol >= 0 && plotCol !== cluster ? header[cluster] : null,
    }
  }
  const keys = header.map(key)
  const volume = keys.findIndex((k) =>
    /^(m3ha|m3perha|volha|volumeha|volperha|volumeperha|vha.*|netvolha|grossvolha)$/.test(k),
  )
  if (volume < 0)
    throw Error('Neither trees (plot, species, DBH, height) nor plot volumes (plot and an m³/ha column) found.')
  let skipped = 0
  const plots: FieldPlotVolume[] = []
  for (const r of rows.slice(1)) {
    const v = num(r[volume])
    if (v === null) {
      skipped++
      continue
    }
    plots.push({ id: plotOf(r) || String(plots.length + 1), lonLat: lonLatOf(r), m3ha: v })
  }
  if (!plots.length) throw Error('No plot rows have a volume.')
  return { kind: 'plots', plots, skipped, volumeColumn: header[volume] }
}
