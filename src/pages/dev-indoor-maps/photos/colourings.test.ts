import { describe, expect, it } from 'vitest'
import { coloursFor, onSides, overGround, toggled, unhidden } from './colourings'
import { BETWEEN, BY_HAND, BY_PHONE, type LibraryPhoto } from './library'

const ground = () => 760
const photo = (id: string, height: number, more: Partial<LibraryPhoto> = {}): LibraryPhoto => ({
  id,
  name: id + '.jpg',
  level: 'outdoors',
  check: 'good',
  camera: { lng: -122.8138, lat: 53.8925, altitudeMeters: height, bearing: 0, pitch: 0, roll: 0, hfov: 60 },
  ...more,
})
const nameOf = (colouring: 'sea' | 'ground', one: LibraryPhoto) => {
  const { names, of } = coloursFor(colouring, ground)
  return names[of(one)]
}

describe('how high the photos were taken', () => {
  it('has bands over the sea for photos anywhere', () => {
    expect(nameOf('sea', photo('a', 755.9))).toBe('Under 756 m')
    expect(nameOf('sea', photo('a', 756, { level: '1' }))).toBe('756 to 760 m')
    expect(nameOf('sea', photo('a', 818))).toBe('776 m and over')
    expect(nameOf('sea', photo('a', 0, { camera: undefined }))).toBe('No place yet')
  })
  it('measures outdoor ones from the ground', () => {
    expect(nameOf('ground', photo('a', 761.6))).toBe('1 to 2.5 m, standing')
    expect(nameOf('ground', photo('a', 815))).toBe('12 m and over')
    expect(nameOf('ground', photo('a', 761.6, { level: '2' }))).toBe('Indoors')
  })
  it('does not call a height measured that was only taken to be a standing person’s', () => {
    expect(overGround(photo('a', 761.6, { how: BY_PHONE, check: 'rough' }), ground)).toBeUndefined()
    expect(overGround(photo('a', 761.6, { how: BY_HAND, check: 'rough' }), ground)).toBeUndefined()
    expect(overGround(photo('a', 761.6, { how: BETWEEN, check: 'rough' }), ground)).toBeUndefined()
    expect(overGround(photo('a', 761.6))).toBeUndefined()
    expect(overGround(photo('a', 761.6), ground)).toBeCloseTo(1.6)
  })
  it('gives every value a colour', () => {
    for (const colouring of ['side', 'state', 'sea', 'ground'] as const) {
      const { names, colours } = coloursFor(colouring)
      expect(Object.keys(colours).sort()).toEqual(Object.keys(names).sort())
    }
  })
})

describe('what the legend hides', () => {
  const photos = [photo('low', 755), photo('high', 780), photo('in', 755, { level: '1' })]
  const ids = (list: readonly LibraryPhoto[]) => list.map(({ id }) => id)
  it('hides and shows one value again', () => {
    const hidden = toggled({}, 'side', 'indoors')
    expect(ids(unhidden(photos, hidden, 'side', coloursFor('side')))).toEqual(['low', 'high'])
    expect(unhidden(photos, toggled(hidden, 'side', 'indoors'), 'side', coloursFor('side'))).toHaveLength(3)
  })
  it('keeps indoors hidden while heights are shown, and forgets a band when they are not', () => {
    const hidden = toggled(toggled({}, 'side', 'indoors'), 'sea', '1')
    expect(ids(unhidden(photos, hidden, 'sea', coloursFor('sea')))).toEqual(['high'])
    expect(ids(unhidden(photos, hidden, 'state', coloursFor('state')))).toEqual(['low', 'high'])
    expect(ids(onSides(photos, hidden))).toEqual(['low', 'high'])
  })
})
