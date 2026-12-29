import { it, expect } from 'vitest'
import { acceptsFix, description, surveyData, validSurvey, type Survey } from '../src/field/survey'
import { EMPTY_STATE, parseAppState } from '../src/storage/state'

it('saves lines, tracks and polygons as WGS84 features with metric measurements', () => {
  const polygon: Survey = {
    kind: 'polygon',
    points: [
      [0, 0],
      [0.001, 0],
      [0.001, 0.001],
      [0, 0.001],
    ],
    at: '2026-12-11',
  }
  const line: Survey = { ...polygon, points: polygon.points.slice(0, 2), kind: 'line' }
  const surveys: Survey[] = [line, polygon, { ...line, kind: 'track' }]
  expect(parseAppState(JSON.stringify({ ...EMPTY_STATE, surveys })).surveys).toEqual(surveys)
  const [a, b, c] = surveyData(surveys).features
  expect(a.properties?.metres).toBeCloseTo(111, 0)
  expect(b.properties?.squareMetres).toBeGreaterThan(12000)
  expect(b.geometry.type === 'Polygon' && b.geometry.coordinates[0].length).toBe(5)
  expect(c.properties?.kind).toBe('track')
  expect(validSurvey({ ...line, kind: 'polygon' })).toBe(false)
  expect(
    validSurvey({
      ...line,
      points: [
        [0, 0],
        [0, 0],
      ],
    }),
  ).toBe(false)
  expect(
    validSurvey({
      ...line,
      points: [
        [0, 0],
        [0, 91],
      ],
    }),
  ).toBe(false)
})
it('skips stale, inaccurate and near-duplicate fixes', () => {
  const fix = { lon: 0, lat: 0, accuracyM: 10, at: 1000 }
  expect(acceptsFix([], fix, 1001)).toBe(true)
  expect(acceptsFix([], fix, 17001)).toBe(false)
  expect(acceptsFix([], { ...fix, accuracyM: null }, 1001)).toBe(false)
  expect(acceptsFix([], { ...fix, accuracyM: 26 }, 1001)).toBe(false)
  expect(acceptsFix([[0.00001, 0]], fix, 1001)).toBe(false)
  expect(acceptsFix([[0.001, 0]], fix, 1001)).toBe(true)
})

it('keeps the preview area but only draws and measures the closing edge once finished', () => {
  const draft: Survey = {
    kind: 'polygon',
    points: [
      [0, 0],
      [0.001, 0],
    ],
    at: '2026-12-11',
  }
  expect(description(draft, 'drawing')).toBe('Path 111 m')
  const [segment] = surveyData([], draft).features
  expect(segment.geometry).toEqual({ type: 'LineString', coordinates: draft.points })
  expect(segment.properties?.metres).toBeCloseTo(111, 0)
  expect(segment.properties).not.toHaveProperty('squareMetres')
  draft.points.push([0.001, 0.001])
  const [fill, outline] = surveyData([], draft).features
  expect(fill.geometry.type).toBe('Polygon')
  expect(outline.geometry).toEqual({ type: 'LineString', coordinates: draft.points })
  expect(outline.properties?.metres).toBeCloseTo(222, 0)
  expect(description(draft, 'drawing')).toBe('0.6 ha · Path 222 m')
  const saved = surveyData([draft]).features
  expect(saved).toHaveLength(1)
  expect(saved[0].geometry).toEqual(fill.geometry)
  expect(saved[0].properties?.squareMetres).toEqual(fill.properties?.squareMetres)
  expect(saved[0].properties?.metres).toBeCloseTo(380, 0)
  expect(description(draft)).toBe('0.6 ha · Perimeter 380 m')
})
