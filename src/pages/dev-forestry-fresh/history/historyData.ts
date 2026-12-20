import type { Site } from '../navigation'

export type Series = 'frames' | 'pine' | 'livevolume' | 'deadvolume'
type Grid = { id: string; year: number; n: number; rle: number[] }
type StudyArea = {
  name: string
  frames: Grid[]
  pine: Grid[]
  volume: { livevolume: Grid; deadvolume: Grid }
}
export type ArchiveEntry = { id: string; title: string; path: string; theme: string; key: string; note: string }
export type HistoryData = {
  historical: {
    sites: Record<Site, StudyArea>
    nodata: number
    scale: number
    volumeScale: number
    width: number
    height: number
  }
  archive: ArchiveEntry[]
}

export const seriesNames: Record<Series, string> = {
  frames: 'Beetle mortality · all forest volume',
  pine: 'Beetle mortality · pine only',
  livevolume: 'VRI · live volume',
  deadvolume: 'VRI · dead volume',
}

export const isBeetle = (series: Series) => series === 'frames' || series === 'pine'

export function selectedGrid(area: StudyArea, series: Series, year: number) {
  return isBeetle(series) ? area[series].find((frame) => frame.year === year) : area.volume[series]
}

export type Sample = { series: Series; year: number }

// Only these source ZIPs have verified regional samples in the snapshots.
export function samplesByLayer(area: StudyArea) {
  const choices = new Map<string, Sample>()
  for (const series of Object.keys(seriesNames) as Series[]) {
    const frames = isBeetle(series) ? area[series] : [area.volume[series]]
    for (const { id, year } of frames) choices.set(id, { series, year })
  }
  return choices
}

const mortality = {
  limits: [0, 5, 10, 20, 40, 60],
  colours: ['#e2efdc', '#c1dcad', '#f9da81', '#f3ae59', '#e77843', '#bc4444', '#7b2840'],
}
const volume = {
  limits: [0, 25, 50, 100, 200, 300],
  colours: ['#e9efde', '#cfe5b4', '#96c9a2', '#5da99a', '#338078', '#165062', '#112e43'],
}

export function gridScale(series: Series) {
  const { limits, colours } = isBeetle(series) ? mortality : volume
  const items = colours.map((color, i) => ({
    color,
    label: i === 0 ? '0' : i === limits.length ? '> ' + limits[i - 1] : '> ' + limits[i - 1] + ' to ' + limits[i],
  }))
  return { limits, items }
}

// Each pair is a run length followed by an unscaled integer. Class 0 is
// missing, class 1 is a measured zero. Never compare raw VRI integers to m³/ha.
export function gridClasses(data: HistoryData['historical'], series: Series, grid: Grid) {
  const pixels = new Uint8Array(data.width * data.height)
  const factor = isBeetle(series) ? data.scale : data.volumeScale
  const { limits } = gridScale(series)
  let pos = 0
  for (let i = 0; i < grid.rle.length; i += 2) {
    const count = grid.rle[i]
    const raw = grid.rle[i + 1]
    if (!Number.isInteger(count) || count < 1 || pos + count > pixels.length || !Number.isFinite(raw)) return null
    if (raw !== data.nodata) {
      const bin = limits.findIndex((upper) => raw * factor <= upper)
      pixels.fill(1 + (bin < 0 ? limits.length : bin), pos, pos + count)
    }
    pos += count
  }
  return pos === pixels.length ? pixels : null
}

export function archiveUrl(entry: ArchiveEntry) {
  return (
    'https://object-arbutus.alliancecan.ca/a0d141b801c74d0a819c09b4bde9c3fb:fresh-hectaresbc-data/annex/' +
    encodeURIComponent(entry.key)
  )
}

export function matchEntries(entries: ArchiveEntry[], search: string, theme: string) {
  const terms = search.trim().toLowerCase().split(/\s+/)
  return entries.filter((row) => {
    if (theme && row.theme !== theme) return false
    const text = [row.title, row.id, row.path, row.theme].join(' ').toLowerCase()
    return terms.every((term) => text.includes(term))
  })
}
