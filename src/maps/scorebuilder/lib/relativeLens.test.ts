import { describe, expect, it } from 'vitest'
import type { ScoreMetricWeightMap } from '../types'
import {
  profileDistance,
  relativeLensClass,
  relativeLensClasses,
  relativeLensFeatureState,
  relativeLensFillColor,
  type RelativeLensRegion,
} from './relativeLens'

type Profile = RelativeLensRegion['normalizedMetrics']

const weights = { a: 2, b: 1, c: 0 } as unknown as ScoreMetricWeightMap
const profile = (values: Record<string, number>) => values as unknown as Profile

const regions: RelativeLensRegion[] = Array.from({ length: 40 }, (_, index) => ({
  id: `r${index}`,
  score: index / 39,
  normalizedMetrics: profile({ a: index / 39, b: (index % 5) / 4, c: ((index * 7) % 11) / 10 }),
}))

describe('profileDistance', () => {
  it('is the weighted root-mean-square gap, ignoring unweighted metrics', () => {
    expect(profileDistance(profile({ a: 0, b: 0, c: 0 }), profile({ a: 0, b: 0, c: 1 }), weights)).toBe(0)
    expect(profileDistance(profile({ a: 0, b: 0 }), profile({ a: 1, b: 1 }), weights)).toBeCloseTo(1, 10)
    expect(profileDistance(profile({ a: 0, b: 0 }), profile({ a: 1, b: 0 }), weights)).toBeCloseTo(Math.sqrt(2 / 3), 10)
    expect(profileDistance(profile({ a: 0.4 }), profile({ a: 0.4, b: 0.9 }), weights)).toBe(0)
  })
})

describe('relativeLensClasses', () => {
  it('gives symmetric, ascending difference breaks and one label per colour', () => {
    const classes = relativeLensClasses('difference', regions, weights)
    expect(classes.breaks).toHaveLength(6)
    expect(classes.breaks.slice(0, 3).map((value) => -value)).toEqual(classes.breaks.slice(3).reverse())
    expect([...classes.breaks].sort((x, y) => x - y)).toEqual(classes.breaks)
    expect(classes.labels).toHaveLength(classes.colors.length)
  })

  it('gives ascending similarity breaks that do not depend on the hovered region', () => {
    const classes = relativeLensClasses('similarity', regions, weights)
    expect(classes.breaks).toHaveLength(5)
    for (let index = 1; index < classes.breaks.length; index += 1) {
      expect(classes.breaks[index]).toBeGreaterThan(classes.breaks[index - 1])
    }
    expect(relativeLensClasses('similarity', regions, weights)).toEqual(classes)
  })

  it('keeps breaks strictly ascending when every pair is equally far apart', () => {
    const flat = regions.map((region) => ({ ...region, score: 0.5, normalizedMetrics: profile({ a: 0.5, b: 0.5 }) }))
    const classes = relativeLensClasses('similarity', flat, weights)
    for (let index = 1; index < classes.breaks.length; index += 1) {
      expect(classes.breaks[index]).toBeGreaterThan(classes.breaks[index - 1])
    }
  })
})

describe('relativeLensFeatureState', () => {
  it('classes every region against the active one and marks the active one', () => {
    const classes = relativeLensClasses('difference', regions, weights)
    const state = relativeLensFeatureState('difference', regions, 'r20', weights, classes)
    expect(state.r20).toEqual({ relClass: -2 })
    expect(state.r0.relClass).toBe(0)
    expect(state.r39.relClass).toBe(classes.colors.length - 1)
    expect(state.r21.relClass).toBe(3)
    expect(Object.keys(state)).toHaveLength(regions.length)
  })

  it('is empty when off, when nothing is active or when the active region left the set', () => {
    const classes = relativeLensClasses('similarity', regions, weights)
    expect(relativeLensFeatureState('off', regions, 'r1', weights, classes)).toEqual({})
    expect(relativeLensFeatureState('similarity', regions, null, weights, classes)).toEqual({})
    expect(relativeLensFeatureState('similarity', regions, 'gone', weights, classes)).toEqual({})
  })

  it('puts the active region in the most-alike class of its own profile twins', () => {
    const twins = [...regions, { ...regions[7], id: 'twin' }]
    const classes = relativeLensClasses('similarity', twins, weights)
    const state = relativeLensFeatureState('similarity', twins, 'r7', weights, classes)
    expect(state.twin.relClass).toBe(0)
  })
})

describe('relativeLensClass and fill colour', () => {
  it('places values by the first break they do not exceed', () => {
    expect(relativeLensClass(-1, [0, 1])).toBe(0)
    expect(relativeLensClass(0.5, [0, 1])).toBe(1)
    expect(relativeLensClass(2, [0, 1])).toBe(2)
  })

  it('falls back to the given colour for regions without a class', () => {
    const classes = relativeLensClasses('difference', regions, weights)
    const expression = relativeLensFillColor(classes, '#abc')
    expect(expression[0]).toBe('match')
    expect(expression[expression.length - 1]).toBe('#abc')
    expect(expression).toContain(classes.colors[0])
  })
})
