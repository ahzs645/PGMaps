import { describe, expect, it } from 'vitest'
import {
  campusPalette,
  drawingAppearance,
  drawingColours,
  drawnColour,
  drawnRgb,
  indoorLegend,
  indoorMap,
  indoorViews,
} from './presentation'

// The CSS filter functions as Filter Effects Level 1 defines them, applied one after another to
// sRGB values and clamped between functions, as browsers draw `filter`. Written from the
// specification, not from `presentation.ts`, so the two must agree for the test to pass.
const luminance = [0.213, 0.715, 0.072]
function hueRotate(degrees: number) {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]
  return [
    [0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928],
    [0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283],
    [0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072],
  ]
}
function saturate(s: number) {
  return [0, 1, 2].map((row) => luminance.map((l, col) => (row === col ? l + (1 - l) * s : l - l * s)))
}
const multiply = (m: number[][], c: number[]) => m.map((row) => row.reduce((sum, v, i) => sum + v * c[i], 0))
const clamp = (c: number[]) => c.map((v) => Math.min(1, Math.max(0, v)))

function applyFilter(filter: string, rgb: number[]) {
  let c = rgb.map((v) => v / 255)
  for (const [, name, raw] of filter.matchAll(/([a-z-]+)\(([^)]*)\)/g)) {
    const amount = parseFloat(raw)
    if (name === 'invert') c = c.map((v) => amount + v * (1 - 2 * amount))
    else if (name === 'hue-rotate') c = multiply(hueRotate(amount), c)
    else if (name === 'saturate') c = multiply(saturate(amount), c)
    else if (name === 'brightness') c = c.map((v) => v * amount)
    else if (name === 'contrast') c = c.map((v) => (v - 0.5) * amount + 0.5)
    else throw Error('No reference for ' + name)
    c = clamp(c)
  }
  return c.map((v) => v * 255)
}

const hex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
const channels = (colour: string) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16))

describe('the dark appearance of the floor drawings', () => {
  const { filter } = drawingAppearance(true)
  const samples = [
    ...Object.values(drawingColours).flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v))),
    '#000000',
    '#ffffff',
    '#808080',
    '#ff0000',
    '#00ff00',
    '#0000ff',
    // A spread of other colours, so the whole filter is pinned and not only the palette.
    ...Array.from({ length: 64 }, (_, i) => hex([(i * 97) % 256, (i * 53 + 31) % 256, (i * 151 + 7) % 256])),
  ]

  it('computes exactly what the CSS filter draws', () => {
    expect(filter).toBeTruthy()
    for (const colour of samples) {
      const expected = applyFilter(filter!, channels(colour))
      drawnRgb(channels(colour), true).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 6))
      // Rounded to the nearest byte (a value at exactly .5 may go either way).
      channels(drawnColour(colour, true)).forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(0.5 + 1e-6))
    }
  })

  it('leaves light appearance alone', () => {
    expect(drawingAppearance(false)).toEqual({
      paper: drawingColours.paper,
      filter: undefined,
      surface: drawingColours.paper,
      dark: false,
    })
    for (const colour of samples) expect(drawnColour(colour, false)).toBe(colour)
  })

  it('names the surface the paper ends up as', () => {
    const dark = drawingAppearance(true)
    expect(dark.paper).toBe(drawingColours.paper)
    expect(dark.surface).toBe(hex(applyFilter(filter!, channels(dark.paper))))
    // Dark enough to sit beside the app's dark chrome, light enough not to read as a hole.
    const [r, g, b] = channels(dark.surface)
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeGreaterThan(15)
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeLessThan(50)
  })

  it('keeps pale room tints apart from each other once dark', () => {
    const rooms = Object.values(drawingColours.rooms).map((c) => channels(drawnColour(c, true)))
    for (let i = 0; i < rooms.length; i++)
      for (let j = i + 1; j < rooms.length; j++)
        expect(Math.hypot(...rooms[i].map((v, k) => v - rooms[j][k]))).toBeGreaterThan(6)
  })
})

describe('the shared names and legend', () => {
  it('offers the three views under one set of labels', () => {
    expect(indoorViews.map((v) => v.label)).toEqual(['Campus', '3D', 'Plan'])
    expect(indoorMap).toMatchObject({ id: 'unbc', title: 'UNBC campus', place: 'Prince George' })
  })

  it('keys the campus map from its palette and adds a route only while one is shown', () => {
    for (const dark of [false, true]) {
      const palette = campusPalette(dark)
      const plain = indoorLegend('campus', { dark, route: false })
      expect(plain.map((e) => e.id)).toEqual(['building', 'path', 'approach'])
      expect(plain.map((e) => e.colour)).toEqual([palette.building, palette.path, palette.path])
      const routed = indoorLegend('campus', { dark, route: true })
      expect(routed.map((e) => e.colour)).toContain(palette.route.current)
    }
  })

  it('draws the campus buildings in dark as the drawings are seen', () => {
    expect(campusPalette(true).building).toBe(drawnColour(campusPalette(false).building, true))
  })

  it('keys a floor drawing in the colours it is drawn in', () => {
    for (const view of ['3d', 'plan'] as const)
      for (const dark of [false, true]) {
        const campus = indoorLegend(view, { dark, route: false })
        expect(campus.find((e) => e.id === 'walkway')?.colour).toBe(drawnColour(drawingColours.walkway, dark))
        expect(campus.find((e) => e.id === 'room-lab')?.colour).toBe(drawnColour(drawingColours.rooms.lab, dark))
        expect(campus.some((e) => e.id === 'route')).toBe(false)
        expect(campus.some((e) => e.id === 'lockers')).toBe(false)
        const first = indoorLegend(view, { dark, route: false, lockers: true })
        expect(first.find((e) => e.id === 'lockers')?.colour).toBe(drawnColour(drawingColours.lockers, dark))
        const facility = indoorLegend(view, { dark, route: true, facility: true })
        expect(facility.map((e) => e.id)).toEqual(
          view === '3d' ? ['floor', 'stairs', 'doorway', 'route'] : ['floor', 'stairs', 'route'],
        )
        expect(facility.at(-1)?.colour).toBe(drawnColour(drawingColours.route, dark))
        for (const entries of [campus, facility]) expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length)
      }
  })
})
