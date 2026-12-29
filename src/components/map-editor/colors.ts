import { hsvToHex, hexToHsv } from './color-picker'
import { deriveThemeColors, MAP_THEMES } from './theme-presets'
import { LegacyStoryColors, ThemeCatalog, PaletteRecipes, Materials, Patterns } from './catalog'
import { type Theme, type Studio, themeSchema, texture } from './document'

export const themes = [
  ...ThemeCatalog,
  ...MAP_THEMES.map(({ id, label, colors }) => ({
    key: 'legacy-' + id,
    name: label,
    colors,
    category: 'Original',
    hidden: [] as string[],
    pattern: [] as string[],
    edge: '',
    material: '',
    terrain: false,
  })),
]
const clamp = (n: number) => Math.min(1, Math.max(0, n))
export function contrast(hex: string) {
  const { v, s } = hexToHsv(hex)
  return v * (1 - 0.6 * s) > 0.58 ? '#172537' : '#ffffff'
}
export function remix(color: string, t: Pick<Theme, 'hue' | 'vibrance' | 'tone'>) {
  if (!t.hue && !t.tone && !t.vibrance) return color
  const { h, s, v } = hexToHsv(color)
  return hsvToHex((h + t.hue + 360) % 360, clamp(s + t.vibrance / 100), clamp(v + t.tone / 100)) + color.slice(7)
}
const getName = (key: string, set: Record<string, string[]>) =>
  Object.values(set)
    .flat()
    .find((n) => n.toLowerCase().replace(/ /g, '-') === key)
const roles: Record<string, string> = {
  paths: 'Road.Path',
  streets: 'Road.Secondary',
  wood: 'Natural.Wood',
  grass: 'Natural.Grass',
  water: 'Natural.Water',
  land: 'Natural.Land',
}
export function preset(key: string, adjust = { hue: 0, tone: 0, vibrance: 0 }) {
  const entry = themes.find((t) => t.key === key)
  if (!entry) return themeSchema.parse({})
  const { colors, hidden, material, pattern, edge } = entry
  const c = deriveThemeColors(colors)
  const [articleBackground, textPrimary, textSecondary, textDefault] =
    entry.category === 'Original'
      ? LegacyStoryColors[entry.name as keyof typeof LegacyStoryColors]
      : [c.backgroundColor, contrast(c.backgroundColor), c.primaryColor, contrast(c.backgroundColor)]
  const layers: Theme['layers'] = {}
  for (const k of hidden) if (roles[k]) layers[roles[k]] = { visible: false }
  if (colors.length === 7)
    ['Education', 'Sports', 'Hospital'].forEach((k, i) => {
      layers['Land use.' + k] = { color: colors[4 + i] }
    })
  if (material)
    layers['Natural.Land'] = {
      surface: texture.parse({ material: getName(material, Materials) ?? 'Charcoal paper', intensity: 22 }),
    }
  for (const value of pattern) {
    const [role, name] = value.split(' · ')
    const k = roles[role]
    const surface = layers[k]?.surface
    layers[k] = {
      ...layers[k],
      surface: texture.parse({
        ...surface,
        pattern: getName(name, Patterns) ?? (name === 'plus-grid' ? 'Plus matrix' : 'Fine grid'),
        intensity: 25,
      }),
    }
  }
  if (edge) layers['Road.Primary'] = { outline: c.primaryColor }
  const values = {
    ...c,
    markerFill: c.primaryColor,
    markerInset: c.backgroundColor,
    labelColor: textPrimary,
    labelHaloColor: c.backgroundColor,
    countryBoundaryColor: c.boundaryColor,
    otherBoundaryColor: c.boundaryColor,
    articleBackground,
    textPrimary,
    textDefault,
    textSecondary,
  }
  return themeSchema.parse({
    ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, remix(v, adjust)])),
    layers,
    ...adjust,
    preset: key,
    showWater: !hidden.includes('water'),
    hillshade: entry.terrain ? 22 : 0,
  })
}
export type Family = keyof typeof PaletteRecipes
// Keep recipes relative to the active theme, even when a base is monochrome.
export function palettes(family: Family, t: Theme) {
  const h = hexToHsv(t.primaryColor).h || hexToHsv(t.waterColor).h
  const offset = { Theme: h, Warm: 6, Cool: 173, Multi: h + 27 }[family]
  const spreads = {
    Theme: [5, 27, 145, 74, 180, 52],
    Warm: [7, 12, 10, 16, 8, 14],
    Cool: [12, 9, 21, 14, 8, 17],
    Multi: [73, 41, 133, 94, 57, 139],
  }[family]
  return PaletteRecipes[family].map((key, i) => {
    const colors = Array.from({ length: 6 }, (_, j) => {
      const hue = (offset + i * 7 + j * spreads[i] + (family === 'Theme' && i === 4 ? j * 14 : 0)) % 360
      return hsvToHex(
        hue,
        clamp([0.46, 0.34, 0.57, 0.69, 0.8, 0.92][i] + 0.04 * ((j % 3) - 1)),
        0.48 + ((i * 0.067 + j * 0.107) % 0.46),
      )
    })
    return { key, colors }
  })
}
export function recolor(s: Studio, colors: string[]): Studio {
  const pick = (i: number) => colors[i % colors.length]
  return {
    ...s,
    markers: s.markers.map((m, i) => ({ ...m, color1: pick(i), color2: contrast(pick(i)) })),
    paths: s.paths.map((p, i) => ({ ...p, fillColors: p.fillColors.map((_, j) => pick(i + j + 2)) })),
    areas: s.areas.map((a, i) => ({ ...a, fill: pick(i + 3), stroke: pick(i + 1) })),
  }
}
