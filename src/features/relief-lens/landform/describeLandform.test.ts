import { describe, expect, it } from 'vitest'
import type { LandformGround, LandformMeasurement, LandformResult } from '@pgmaps/geo-toolkit/terrain/landform'
import { areaText, axisOf, describeLandform, horizontalText, sideOf, verticalText } from './describeLandform'

const ground: LandformGround = {
  elevationMeters: 607.53,
  slopeDegrees: 0.4,
  aspectDegrees: null,
  cellSizeMeters: 1.41,
  verticalStepMeters: 0.0625,
  minimumReliefMeters: 0.125,
}
const heap: LandformMeasurement = {
  form: 'raised',
  heightMeters: 4.22,
  areaSquareMeters: 616,
  equivalentDiameterMeters: 28.01,
  lengthMeters: 31.2,
  widthMeters: 26.1,
  orientationDegrees: null,
  roundness: 0.81,
  edgeSlopeDegrees: 24.2,
  surround: null,
  step: null,
  openShare: 0,
  cutBy: null,
  center: [-122.79, 53.91],
  extremeElevationMeters: 608.4,
  outline: [],
}
const picture = {} as never
const found = (feature: Partial<LandformMeasurement> = {}, under: Partial<LandformGround> = {}): LandformResult => ({
  status: 'feature',
  feature: { ...heap, ...feature },
  ground: { ...ground, ...under },
  picture,
})
const figure = (result: LandformResult, key: string) =>
  describeLandform(result).figures.find((entry) => entry.key === key)

describe('describeLandform', () => {
  it('puts a round heap into words', () => {
    const text = describeLandform(found())
    expect(text.title).toBe('Raised ground')
    expect(text.summary).toBe(
      'Stands 4.2 m above the ground just outside it. Roughly circular, 28 m across. ' +
        'Its edges are steep (24°), on nearly level ground.',
    )
    expect(text.cautions).toEqual([])
    expect(text.figures.map(({ label, value }) => `${label}: ${value}`)).toEqual([
      'Height: 4.2 m',
      'Size: 31 × 26 m',
      'As a circle: 28 m',
      'Area: 620 m²',
      'Edge: 24°',
      'Elevation: 608 m',
      'Ground slope: 0°',
    ])
  })

  it('gives a long hollow its direction, bank and slope', () => {
    const text = describeLandform(
      found(
        {
          form: 'sunken',
          heightMeters: 1.26,
          lengthMeters: 84,
          widthMeters: 14,
          roundness: 0.16,
          orientationDegrees: 63,
          edgeSlopeDegrees: 12,
          surround: { kind: 'bank', heightMeters: 0.41, shareOfSides: 0.8 },
        },
        { slopeDegrees: 6.2, aspectDegrees: 171 },
      ),
    )
    expect(text.title).toBe('Sunken ground')
    expect(text.summary).toBe(
      'Lies 1.3 m below the ground just outside it. Long and narrow, 84 m long and 14 m wide, lying ENE–WSW. ' +
        'Its edges are moderately steep (12°), on ground sloping 6° down to the south. ' +
        'Higher ground runs round most of it, about 0.4 m up.',
    )
    expect(text.figures[0]).toEqual({ key: 'height', label: 'Depth', value: '1.3 m' })
    expect(text.figures.find((entry) => entry.key === 'direction')).toMatchObject({ value: 'ENE–WSW', note: '65°' })
  })

  it('does not call an outline with arms and bays round or oval', () => {
    // The hollow behind Tay Crescent, Prince George: 112 m by 97 m, but only three quarters of that oval.
    const hollow = { lengthMeters: 111.6, widthMeters: 97.2, areaSquareMeters: 6540, roundness: 0.68 }
    expect(describeLandform(found(hollow)).summary).toContain('Uneven in outline, 112 m long and 97 m wide.')
  })

  it('says when it is a step, runs off the ground read, or is near the limits of the data', () => {
    const text = describeLandform(
      found({
        heightMeters: 0.2,
        widthMeters: 5.6,
        cutBy: 'window',
        step: { heightMeters: 3.1, higherSideDegrees: 184 },
      }),
    )
    expect(text.title).toBe('A step in the ground')
    expect(text.summary).toContain('at least 0.2 m above')
    expect(figure(found({ cutBy: 'window' }), 'size')?.value).toBe('≥ 31 × 26 m')
    expect(text.cautions).toEqual([
      'The ground is about 3.1 m higher to the south, so this may be the edge of a step rather than a mound on its own.',
      'It runs past the ground that was read, so its size is the least it can be.',
      'It is close to the least this data can show (about 0.2 m).',
      'It is only about 4 cells wide.',
    ])
  })

  it('reports nothing found with what the data could have shown', () => {
    const text = describeLandform({ status: 'none', ground, picture })
    expect(text.title).toBe('Nothing stands out')
    expect(text.summary).toContain('Relief under about 0.2 m')
    expect(text.figures).toHaveLength(2)
    expect(describeLandform({ status: 'no-data' }).title).toBe('No heights here')
  })

  it('never says what the feature is', () => {
    const guesses =
      /barrow|mound of|burial|grave|pit house|house|quarry|mine|crater|ditch|dam\b|dyke|dike|platform|likely|probabl/i
    for (const form of ['raised', 'sunken'] as const)
      for (const surround of [null, { kind: 'bank', heightMeters: 1, shareOfSides: 1 } as const])
        for (const openShare of [0, 0.6])
          for (const lengthMeters of [31, 60, 300]) {
            const text = describeLandform(found({ form, surround, openShare, lengthMeters, orientationDegrees: 20 }))
            expect(`${text.title} ${text.summary} ${text.cautions.join(' ')}`).not.toMatch(guesses)
          }
  })
})

describe('rounding', () => {
  it('keeps heights to the source’s step', () => {
    expect(verticalText(4.26, 0.0625)).toBe('4.3 m')
    expect(verticalText(4.26, 0.25)).toBe('4.5 m')
    expect(verticalText(4.26, 1)).toBe('4 m')
    expect(verticalText(35.13, 0.0625)).toBe('35 m')
  })
  it('keeps lengths to about a cell', () => {
    expect(horizontalText(91.6, 1.41)).toBe('92 m')
    expect(horizontalText(91.6, 11)).toBe('90 m')
    expect(horizontalText(349, 1.41)).toBe('350 m')
    expect(horizontalText(874, 1.41)).toBe('870 m')
    expect(horizontalText(3, 11)).toBe('10 m')
  })
  it('gives areas two figures', () => {
    expect([616, 85, 4.2, 9960, 15_786, 158_000].map(areaText)).toEqual([
      '620 m²',
      '85 m²',
      '4 m²',
      '1.0 ha',
      '1.6 ha',
      '16 ha',
    ])
  })
  it('names sides and axes', () => {
    expect([0, 100, 359, -90].map(sideOf)).toEqual(['north', 'east', 'north', 'west'])
    expect([0, 63, 90, 135, 178].map(axisOf)).toEqual(['N–S', 'ENE–WSW', 'E–W', 'NW–SE', 'N–S'])
  })
})
