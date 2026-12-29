import type { StyleSpecification } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { lookChanges, lookStyle, reliefShading, SKI_LOOKS, skiLook, skiRelief, SUMMER_LOOKS } from './looks'
import { pictureLight } from './trailMap'
import { WINTER, winterStyle } from './winterStyle'

const base = {
  version: 8,
  sources: { carto: { type: 'vector', url: 'x' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#fafaf8' } },
    { id: 'landcover', type: 'fill', source: 'carto', 'source-layer': 'landcover' },
    { id: 'water', type: 'fill', source: 'carto', 'source-layer': 'water', paint: { 'fill-color': '#d4dadc' } },
    {
      id: 'roadname_minor',
      type: 'symbol',
      source: 'carto',
      'source-layer': 'transportation_name',
      paint: { 'text-color': '#838383', 'text-halo-color': '#fff' },
    },
  ],
} as unknown as StyleSpecification

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const v = parseInt(hex.slice(at, at + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

describe('the map’s looks', () => {
  it('opens on the winter map as it always was', () => {
    expect(skiLook(null).palette).toBe(WINTER)
    expect(skiLook('gone')).toBe(skiLook(null))
    expect(lookStyle(base, skiLook(null))).toEqual(winterStyle(base))
    expect(reliefShading(0.24, skiRelief(null))).toBe(0.24)
    expect(reliefShading(0.9, 'strong')).toBe(1)
  })
  it.each([
    ...SKI_LOOKS.map((look) => [look.label, look] as const),
    ...SUMMER_LOOKS.map((look) => [`${look.label}, in summer,`, look] as const),
  ])('%s can be read', (_, { palette }) => {
    expect(contrast(palette.place, palette.snow)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(palette.waterText, palette.snow)).toBeGreaterThanOrEqual(4)
    // The cut runs show as cuts: the woods and the snow are never close.
    expect(contrast(palette.forest, palette.snow)).toBeGreaterThan(1.3)
  })
  it('paints one look over another and back', () => {
    for (const to of [...SKI_LOOKS, ...SUMMER_LOOKS]) {
      const painted = structuredClone(lookStyle(base, SKI_LOOKS[0]))
      for (const { layer, property, value } of lookChanges(base, SKI_LOOKS[0], to)) {
        const paint = painted.layers.find(({ id }) => id === layer)!.paint as Record<string, unknown>
        if (value === undefined) delete paint[property]
        else paint[property] = value
      }
      expect(painted, to.label).toEqual(lookStyle(base, to))
      expect(lookChanges(base, to, to)).toEqual([])
    }
  })
  it('keeps the light over a change of season, and has one look for each light in summer', () => {
    expect(SUMMER_LOOKS.map(pictureLight)).toEqual(['day', 'sunset', 'night'])
    for (const { id } of SKI_LOOKS) {
      expect(pictureLight(skiLook(id, true)), id).toBe(pictureLight(skiLook(id)))
      expect(SUMMER_LOOKS).toContain(skiLook(id, true))
    }
    // The other season's own look is this one's first.
    expect(skiLook('summer')).toBe(skiLook(null))
    expect(skiLook(null, true).id).toBe('summer')
  })
  it('lights the road names on dark ground only', () => {
    const names = (id: string) => lookStyle(base, skiLook(id)).layers.at(-1)!.paint
    expect(names('winter')).toMatchObject({ 'text-color': '#838383' })
    expect(names('night')).toMatchObject({ 'text-color': skiLook('night').palette.place })
  })
})
