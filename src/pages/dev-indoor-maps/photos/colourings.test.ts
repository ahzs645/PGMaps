import { describe, expect, it } from 'vitest'
import { colouringNames, coloursFor, onSides, overGround, toggled, unhidden, type Colouring } from './colourings'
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
const nameOf = (colouring: Colouring, one: LibraryPhoto) => {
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
    for (const colouring of Object.keys(colouringNames) as Colouring[]) {
      const { names, colours } = coloursFor(colouring)
      expect(Object.keys(colours).sort()).toEqual(Object.keys(names).sort())
    }
  })
})

describe('how the camera was held, and what it made', () => {
  const held = (camera: Partial<LibraryPhoto['camera']>, more: Partial<LibraryPhoto> = {}) => {
    const one = photo('a', 761)
    return { ...one, camera: { ...one.camera!, ...camera }, ...more }
  }
  const told = (colouring: Colouring, one: LibraryPhoto) => [
    nameOf(colouring, one),
    coloursFor(colouring, ground).say?.(one),
  ]
  it('names the closest of eight directions, whichever way round it was written', () => {
    expect(told('direction', held({ bearing: 359.8 }))).toEqual(['North', '0°'])
    expect(told('direction', held({ bearing: -45 }))).toEqual(['North-west', '315°'])
    expect(told('direction', held({ bearing: 100 }))).toEqual(['East', '100°'])
  })
  it('tells up from down, and how far it leans to either side', () => {
    expect(told('tilt', held({ pitch: -27 }))).toEqual(['Down, over 20°', '27° down'])
    expect(told('tilt', held({ pitch: 0.2 }))).toEqual(['Level, within 5°', 'level'])
    expect(told('tilt', held({ pitch: 12 }))).toEqual(['Up, 5 to 20°', '12° up'])
    expect(told('roll', held({ roll: -4.1 }))).toEqual(['3 to 6°', '4.1° roll'])
  })
  it('shows the lens and its shift', () => {
    expect(told('lens', held({ hfov: 66.4 }))).toEqual(['65 to 80°', '66° wide'])
    expect(told('shift', held({}))).toEqual(['None', 'no shift'])
    expect(told('shift', held({ shiftX: 0.03, shiftY: -0.04 }))).toEqual(['5 to 15%', '5.0% shift'])
  })
  it('keeps panoramas and photos without a place out of the angles', () => {
    for (const colouring of ['direction', 'tilt', 'roll', 'lens', 'shift'] as const) {
      expect(told(colouring, held({}, { pano: true }))).toEqual(['Panorama, all round', undefined])
      expect(told(colouring, held({}, { camera: undefined }))).toEqual(['No place yet', undefined])
    }
  })
  it('counts the pixels, of a photo without a place too', () => {
    expect(told('size', photo('a', 0, { width: 4032, height: 3024, camera: undefined }))).toEqual([
      '11 to 20 MP',
      '12 MP',
    ])
    expect(told('size', photo('a', 0, { width: 800, height: 600 }))).toEqual(['Under 1 MP', '0.5 MP'])
    expect(told('size', photo('a', 0))).toEqual(['Not known', undefined])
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
