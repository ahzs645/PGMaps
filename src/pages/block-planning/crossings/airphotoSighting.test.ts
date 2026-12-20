import { describe, expect, it } from 'vitest'
import type { ShownAirphoto } from '@/components/airphotos/AirphotoYears'
import { footprints } from '@/lib/airphotos/footprint'
import { frame } from '@/lib/airphotos/testFrames'
import { airphotoReference, airphotoSighting } from './airphotoSighting'

const f = frame({ id: 4242, tag: 'bc79189_125', date: '1979-07-12', year: 1979, scale: '1:15840', scaleNumber: 15840 })
const shown = (over: Partial<ShownAirphoto> = {}): ShownAirphoto => ({
  hit: { frame: f, footprint: footprints([f])[0], centrality: 0.1, widthM: 3621 },
  rotation: 90,
  rotationSource: 'chosen',
  pixelM: 2.8346,
  placed: null,
  ...over,
})

describe('a marked air photo as a crossing sighting', () => {
  it('names the frame, its day and pixel, and how the point was placed', () => {
    const s = airphotoSighting(shown(), 'absent')
    expect(s).toMatchObject({
      source: 'air-photo',
      date: '1979-07-12',
      state: 'absent',
      reference: 'bc79189_125 (AIRP_ID 4242)',
      resolutionM: 2.8,
    })
    expect(s.by).toBeUndefined()
    expect(s.note).toContain('1:15840')
    expect(s.note).toContain('turned by the reviewer')
    expect(airphotoReference(shown())).toBe(s.reference)
  })

  it('leaves the pixel out until the picture has loaded, and says when fly measured the turn', () => {
    const s = airphotoSighting(shown({ pixelM: null, rotationSource: 'digital' }), 'present')
    expect(s.resolutionM).toBeUndefined()
    expect(s.note).toContain('digital frames')
  })
})
