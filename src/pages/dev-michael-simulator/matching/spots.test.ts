import { describe, expect, it } from 'vitest'
import { segmentMetres } from '@/lib/routeTools/geometry'
import { references, type XY } from '../core/observations'
import type { FrameLink } from './links'
import { byDistance, spotId, spotsFor, nearbyFrame, subjectPins, frameIndex } from './spots'

const pin = (key: string) => references.find((r) => r.key === key)!.point
const personal: FrameLink = {
  id: 'mark-a',
  title: 'Ridge',
  note: '',
  time: 1038.125,
  x: 48.25,
  y: 0,
  point: pin('ref-1038-playa'),
  use: 'area',
}

describe('Frames at a subject pin', () => {
  it('keeps each mark, joins repeated stops, and separates places in a montage', () => {
    const spots = spotsFor([])
    expect(spots).toHaveLength(73)
    expect(spots.filter((spot) => spot.graphicOnly)).toHaveLength(8)
    expect(spots.flatMap((s) => s.hits.map((h) => h.key)).sort()).toEqual(references.map((r) => r.key).sort())
    const frames = (key: string) => spots.find((s) => s.id === spotId(pin(key)))!.hits
    expect(frames('ref-2317-luxor').map((h) => h.time)).toEqual([2317, 2400])
    expect(frames('ref-289-minden').map((h) => h.key)).toContain('ref-355-rejoin')
    expect(frames('ref-1038-playa')).toHaveLength(1)
    expect(frames('ref-1038-playa')[0]).toMatchObject({
      kind: 'probable',
      label: 'Likely match',
      place: 'Sarcobatus Flat',
      x: 28,
      y: 15,
    })
  })

  it('keeps both mapped subjects from one shot and ranks them by great-circle distance', () => {
    const spots = spotsFor([], [1590])
    const cow = pin('ref-1590-cow'),
      pond = pin('ref-1590-bolt')
    const nearPond = byDistance(spots, pond)
    expect(nearPond.map(({ spot }) => spot.hits[0].key)).toEqual(['ref-1590-bolt', 'ref-1590-cow'])
    expect(nearPond.map(({ metres }) => metres)).toEqual([0, segmentMetres(pond, cow)])
    expect(spots[0].point).toEqual(cow)
  })

  it('hides missing frames without mistaking a partial ZIP for a lack of evidence', () => {
    const spots = spotsFor([personal], [300, 264, 300])
    expect(spots.map((s) => [s.hits.map((h) => h.time), s.graphicOnly])).toEqual([
      [[264], false],
      [[300], false],
    ])
    expect(spotsFor([personal], [])).toEqual([])
    const [camp] = spotsFor([{ ...personal, point: pin('ref-264-canyon') }], [264])
    expect(camp.graphicOnly).toBe(false)
  })

  it('keeps coincident marks and fractional times while distinguishing nearby pins with the same title', () => {
    const next: XY = [personal.point[0] + 1e-10, personal.point[1]]
    const spots = spotsFor(
      [
        { ...personal, id: 'mark-b', time: 1038.126, use: 'check' },
        personal,
        { ...personal, id: 'mark-c', use: 'control' },
        { ...personal, id: 'mark-d', point: next },
      ],
      [1038.125, 1038.126],
    )
    expect(spots.map((s) => s.id)).toEqual([spotId(personal.point), spotId(next)])
    expect(spots[0].hits.map((h) => [h.key, h.label, h.time])).toEqual([
      ['mark-a', 'Personal mark', 1038.125],
      ['mark-c', 'Fit point', 1038.125],
      ['mark-b', 'Check point', 1038.126],
    ])
    expect(spots[1].hits[0]).toMatchObject({
      key: 'mark-d',
      kind: 'personal',
      place: 'Ridge',
      point: next,
      x: 48.25,
      y: 0,
    })
  })
})

describe('Photo pins on the trip map', () => {
  it('links a spot to its closest visit and keeps simultaneous details distinct', () => {
    const index = frameIndex(spotsFor([personal]))
    const luxor = index.pins.get(spotId(pin('ref-2317-luxor')))!
    expect(nearbyFrame(luxor.hits, 2358.5)?.time).toBe(2317)
    expect(nearbyFrame(luxor.hits, 2399.9)?.time).toBe(2400)
    expect(nearbyFrame(index.hits, 1038, 'ref-1038-playa')?.title).toBe('Dry lake in the distance')
    expect(nearbyFrame(index.hits, 1038.1, 'ref-1038-playa')?.key).toBe(personal.id)
    expect(index.byKey.get(personal.id)?.time).toBe(personal.time)
    expect(nearbyFrame([], 0)).toBeUndefined()
  })

  it('replaces stop pins in place without exposing unavailable pictures or old marker indices', () => {
    const pack = frameIndex(spotsFor([personal], [1038.125, 2317, 2400]))
    const pins = subjectPins(pack.spots)
    expect(pack.hits).toHaveLength(3)
    expect(pins.features.map((p) => p.properties)).toEqual([
      { pin: spotId(personal.point), kind: 'personal' },
      { pin: spotId(pin('ref-2317-luxor')), kind: 'subject' },
    ])
    expect(pins.features.every((p) => pack.pins.has(p.properties!.pin))).toBe(true)
  })
})
