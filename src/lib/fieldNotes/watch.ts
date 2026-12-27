/**
 * Garmin FIT and TCX activities as field notes and library items (docs/library-and-sharing.md,
 * **Files from a watch**). The toolkit's parser reads them; this only decides what they become. A caller
 * that has only text (a TCX) passes that; a FIT file is bytes.
 */
import { parseFit, parseTcx, type Track } from '@pgmaps/geo-toolkit/calculations/tracks'
import { maxPoints, validLocation, type FieldNote } from './notebook'
import { splitLeg } from './track'

const SPORTS: Record<string, string> = {
  biking: 'Ride',
  cycling: 'Ride',
  running: 'Run',
  walking: 'Walk',
  hiking: 'Hike',
}

export function isFitFile(name: string, data: Uint8Array) {
  return /\.fit$/i.test(name) || (data.length > 12 && String.fromCharCode(...data.subarray(8, 12)) === '.FIT')
}
export const isTcxText = (text: string) => /<(?:[\w-]+:)?TrainingCenterDatabase\b/i.test(text.slice(0, 2000))

function named(tracks: Track[]): Track[] {
  const read = tracks
    .map((track) => ({ ...track, points: track.points.filter((p) => validLocation([p.lng, p.lat])) }))
    .filter((track) => track.points.length >= 2)
  if (!read.length) throw Error('This activity has no GPS track. An indoor activity has none.')
  return read
}
export const fitTracks = (data: Uint8Array) => named([parseFit(data)])
export const tcxTracks = (text: string) => named(parseTcx(text))

/** "Morning loop", or "Run 2026-06-01" for the usual activity without a name. */
export function watchTitle(track: Track) {
  if (track.name) return track.name.slice(0, 120)
  const sport = track.type ?? ''
  const label = SPORTS[sport] ?? (sport ? sport[0].toUpperCase() + sport.slice(1) : 'Activity')
  const time = track.points.find((p) => p.time !== undefined)?.time
  return time === undefined ? label : label + ' ' + new Date(time).toISOString().slice(0, 10)
}

/** Each activity as a GPS track with its times and heights, in parts of 5,000 fixes when it is long. */
export function watchNotes(tracks: readonly Track[], newId: () => string, at: string): FieldNote[] {
  return tracks.flatMap((track) => {
    const parts = splitLeg(track.points, maxPoints)
    return parts.map((points, i): FieldNote => {
      const fixes = points.map(({ time, ele }) => ({
        ...(time !== undefined ? { time: new Date(time).toISOString() } : {}),
        ...(ele !== undefined ? { elevationM: ele } : {}),
      }))
      return {
        id: newId(),
        at: fixes[0].time ?? at,
        kind: 'track',
        title: watchTitle(track) + (parts.length > 1 ? ' · ' + (i + 1) : ''),
        note: '',
        points: points.map((p) => [p.lng, p.lat]),
        ...(fixes.some((f) => f.time || f.elevationM !== undefined) ? { fixes } : {}),
      }
    })
  })
}
