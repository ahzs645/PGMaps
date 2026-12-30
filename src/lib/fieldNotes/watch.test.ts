import { describe, expect, it } from 'vitest'
import { itemsFromFile, itemsFromFit } from '../library/files'
import { normaliseContent } from '../library/model'
import { openMappingFile } from './interchange'
import { validGeometry } from './notebook'
import { fitTracks, isFitFile, watchNotes } from './watch'

const start = Date.parse('2026-06-01T07:00:00Z')

/** A little-endian FIT activity: one record a second with time, place and altitude. */
function fit(count: number, place = true) {
  const body: number[] = []
  const put = (value: number, bytes: number) => {
    for (let i = 0; i < bytes; i++) body.push((value >>> (8 * i)) & 255)
  }
  body.push(0x40, 0, 0)
  put(20, 2)
  body.push(4, 253, 4, 0x86, 0, 4, 0x85, 1, 4, 0x85, 2, 2, 0x84)
  const semi = (degrees: number) => Math.round((degrees / 180) * 2 ** 31)
  for (let i = 0; i < count; i++) {
    body.push(0)
    put(start / 1000 - 631065600 + i, 4)
    put(place ? semi(53.9 + i * 1e-5) : 0x7fffffff, 4)
    put(place ? semi(-122.75) : 0x7fffffff, 4)
    put((700 + (i % 50) + 500) * 5, 2)
  }
  const header = [12, 0x10, 0, 0, ...[0, 8, 16, 24].map((s) => (body.length >>> s) & 255), 0x2e, 0x46, 0x49, 0x54]
  return new Uint8Array([...header, ...body, 0, 0])
}

const tcx = `<?xml version="1.0"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Activities><Activity Sport="Biking"><Lap><Track>
    <Trackpoint><Time>2026-06-01T07:00:00Z</Time><Position><LatitudeDegrees>53.9</LatitudeDegrees><LongitudeDegrees>-122.7</LongitudeDegrees></Position><AltitudeMeters>600</AltitudeMeters></Trackpoint>
    <Trackpoint><Time>2026-06-01T07:01:00Z</Time><Position><LatitudeDegrees>53.91</LatitudeDegrees><LongitudeDegrees>-122.7</LongitudeDegrees></Position><AltitudeMeters>610</AltitudeMeters></Trackpoint>
  </Track></Lap></Activity></Activities>
</TrainingCenterDatabase>`

const ids = () => {
  let i = 0
  return () => 'n' + i++
}

describe('files from a watch', () => {
  it('knows a FIT file by its name or its signature', () => {
    expect(isFitFile('Morning.FIT', new Uint8Array())).toBe(true)
    expect(isFitFile('activity', fit(2))).toBe(true)
    expect(isFitFile('list.json', new Uint8Array(20))).toBe(false)
  })

  it('opens a FIT activity in the library as one track with heights', () => {
    const { items } = itemsFromFit('ride.fit', fit(10))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'track', title: 'Activity 2026-06-01', source: { name: 'ride.fit' } })
    const { geometry } = normaliseContent(items[0])!
    expect(geometry).toMatchObject({ type: 'LineString' })
    expect((geometry as { coordinates: number[][] }).coordinates[3][2]).toBe(703)
  })

  it('keeps times and heights in field notes, a long activity in parts that meet', () => {
    const notes = watchNotes(fitTracks(fit(6000)), ids(), 'x')
    expect(notes.map((n) => n.points.length)).toEqual([5000, 1001])
    expect(notes.every(validGeometry)).toBe(true)
    expect(notes[1].fixes![0]).toEqual(notes[0].fixes!.at(-1))
    expect(notes[0].fixes![1]).toEqual({ time: '2026-06-01T07:00:01.000Z', elevationM: 701 })
  })

  it('reads a TCX by its contents in both places', () => {
    const { items } = itemsFromFile('export.xml', tcx, { at: 'x' })
    expect(items[0]).toMatchObject({ kind: 'track', title: 'Ride 2026-06-01', tags: ['biking'] })
    const [note] = openMappingFile(tcx, ids(), '2026-06-02T00:00:00.000Z')
    expect(note).toMatchObject({ kind: 'track', at: '2026-06-01T07:00:00.000Z' })
    expect(note.fixes![1].elevationM).toBe(610)
  })

  it('says why an indoor activity has nothing to show', () => {
    expect(() => itemsFromFit('gym.fit', fit(5, false))).toThrow(/no GPS track/)
    expect(() => itemsFromFit('bad.fit', new Uint8Array(40))).toThrow(/FIT/)
  })
})
