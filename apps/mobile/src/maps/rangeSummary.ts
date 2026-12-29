import { DecodeUTF8 } from 'fflate'
import { winterRangeSampler } from '@/maps/pgdata/warsWinterRangeCore'
import type { Place } from '@/lib/mapApps/places'

export function reportCoordinates(rows: Place[]) {
  const points: GeoJSON.Position[] = []
  for (const row of rows) if (row.geometry?.type === 'Point') points.push(row.geometry.coordinates)
  return points
}

/** The scraper writes a compact GeoJSON feature array. Parse one record at
 * a time; when a host changes the format the display file remains intact
 * and the summary is withheld rather than counting a partial extract. */
export function rangeSummary(rows: Place[]) {
  const sample = winterRangeSampler(reportCoordinates(rows))
  let pending = '',
    failed = false,
    started = false,
    count = 0,
    expected: number | undefined
  const read = (text: string) => {
    const feature = JSON.parse(text)
    if (feature.type !== 'Feature') throw Error('Unexpected winter range record.')
    count++
    sample.add(feature)
  }
  const decoder = new DecodeUTF8((text, final) => {
    if (failed) return
    try {
      pending += text
      if (!started) {
        const start = /"features"\s*:\s*\[/.exec(pending)
        if (!start) {
          if (pending.length > 65536) failed = true
          return
        }
        const header = JSON.parse(pending.slice(0, start.index) + '"features":[]}')
        if (header.type !== 'FeatureCollection') throw Error('Missing feature collection')
        expected = header.metadata?.featureCount
        pending = pending.slice(start.index + start[0].length)
        started = true
      }
      const marker = /,\s*(?=\{\s*"type"\s*:\s*"Feature"\s*,)/g
      let first = 0,
        match: RegExpExecArray | null
      while ((match = marker.exec(pending))) {
        read(pending.slice(first, match.index))
        first = marker.lastIndex
      }
      pending = pending.slice(first)
      if (final) {
        if (!/\]\s*\}\s*$/.test(pending)) throw Error('Incomplete collection')
        read(pending.replace(/\]\s*\}\s*$/, ''))
      } else if (pending.length > 4 * 1024 * 1024) failed = true
    } catch {
      failed = true
    }
  })
  return {
    push(bytes: Uint8Array) {
      if (!failed) decoder.push(bytes)
    },
    finish() {
      if (!failed) decoder.push(new Uint8Array(), true)
      return failed || !count || (expected !== undefined && expected !== count) ? null : sample.finish()
    },
  }
}
