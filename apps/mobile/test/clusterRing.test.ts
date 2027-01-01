import { it, expect } from 'vitest'
import { toByteArray } from 'base64-js'
import { decode } from 'fast-png'
import { createExpression } from '@maplibre/maplibre-gl-style-spec'
import { ringLayers, ringShapes, RING_STEPS } from '../src/maps/clusterRing'

const shapes = new Map<string, ReturnType<typeof decode>>()
/** Whether a shape covers the middle of its band at a share of a turn from twelve o'clock. */
function covers(name: string, turn: number) {
  if (!shapes.has(name)) shapes.set(name, decode(toByteArray(ringShapes()[name].source.uri.split(',')[1])))
  const { width, data } = shapes.get(name)!
  const at = (offset: number) => Math.floor(width / 2 + offset)
  const x = at(Math.sin(turn * Math.PI * 2) * 32)
  const y = at(-Math.cos(turn * Math.PI * 2) * 32)
  return data[(y * width + x) * 4 + 3] >= 191
}
function evaluate(expression: unknown, properties: Record<string, number>) {
  const parsed = createExpression(expression, 'layers[0].layout.icon-image')
  if (parsed.result === 'error') throw new Error(parsed.value.map((e) => e.message).join())
  return parsed.value.evaluate({ zoom: 10 }, { type: 'Point', properties })
}
/** The colour on top at a share of a turn, as the map would stack the layers. */
function colourAt(prefix: string, colors: string[], counts: number[], turn: number) {
  const properties = Object.fromEntries(counts.map((n, i) => [prefix + i, n]))
  return ringLayers(prefix, colors)
    .filter((ring) => evaluate(ring.filter, properties))
    .map((ring) => ({ color: ring.color, image: String(evaluate(ring.image, properties)) }))
    .filter(({ image }) => covers(image, turn))
    .at(-1)?.color
}

const colors = ['#00ff00', '#ff0000', '#0000ff']

it('draws proportional clockwise wedges from twelve o’clock', () => {
  const at = (turn: number) => colourAt('category', colors, [0, 1, 3], turn)
  expect([0.05, 0.2, 0.3, 0.6, 0.95].map(at)).toEqual(['#ff0000', '#ff0000', '#0000ff', '#0000ff', '#0000ff'])
  expect(colourAt('record', colors, [5, 0, 0], 0.7)).toBe('#00ff00')
  expect(colourAt('record', colors.slice(0, 1), [5], 0.7)).toBe('#00ff00')
  // Nothing counted draws nothing, rather than a full ring.
  expect(colourAt('category', colors, [0, 0, 0], 0.5)).toBeUndefined()
})

it('needs no picture the map does not already have, down to the smallest share', () => {
  const names = new Set(Object.keys(ringShapes()))
  expect(names.size).toBe(RING_STEPS)
  for (const counts of [
    [1, 0, 9999],
    [9999, 1, 0],
    [1, 1, 1],
    [7, 333, 2],
  ]) {
    const properties = Object.fromEntries(counts.map((n, i) => ['violations' + i, n]))
    for (const ring of ringLayers('violations', colors)) {
      if (evaluate(ring.filter, properties)) expect(names).toContain(evaluate(ring.image, properties))
    }
  }
  expect(colourAt('violations', colors, [1, 0, 9999], 0.01)).toBe('#00ff00')
})

it('leaves the centre and the corners clear for the count', () => {
  const { width, data } = decode(toByteArray(ringShapes()['ring-' + RING_STEPS].source.uri.split(',')[1]))
  const alpha = (x: number, y: number) => data[(y * width + x) * 4 + 3]
  expect(alpha(width / 2, width / 2)).toBe(0)
  expect(alpha(0, 0)).toBe(0)
})
