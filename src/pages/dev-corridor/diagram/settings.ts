import {
  basicStyle,
  sectionKeys,
  type Layer,
  type Project,
  type SavedStyle,
  type Style,
  type StyleSection,
} from './model'
import type { Ink } from './palettes'

// Keep the area, date, weather readings, geometry, camera and embedded media with the project.
// The compiler requires each new visual setting to belong to one of the six sections.
const styleSection: Record<Exclude<keyof Style, 'ink' | 'show'>, StyleSection> = {
  preset: 'context',
  split: 'context',
  footprint: 'context',
  feather: 'context',
  solid: 'context',
  thickness: 'context',
  terrain: 'context',
  relief: 'context',
  elevation: 'context',
  height: 'context',
  foundation: 'context',
  opacity: 'context',
  treeHeight: 'context',
  treeOpacity: 'context',
  density: 'context',
  roadWidth: 'context',
  roadOpacity: 'context',
  waterOpacity: 'context',
  parkOpacity: 'context',
  basemap: 'context',
  mapOpacity: 'context',
  tileZoom: 'context',
  contourStep: 'context',
  gridStep: 'context',
  rings: 'context',
  ringDash: 'context',
  sunScale: 'sun',
  sunSize: 'sun',
  line: 'sun',
  compassLine: 'sun',
  dash: 'sun',
  months: 'sun',
  edges: 'display',
  shadow: 'display',
  groundShadows: 'display',
  faceShadows: 'display',
  quality: 'display',
  text: 'display',
  scale: 'symbols',
  hud: 'notes',
  hudCorner: 'notes',
  hudScale: 'notes',
  windScale: 'wind',
}
const inkSection: Partial<Record<Ink, StyleSection>> = {
  paper: 'display',
  text: 'display',
  wind: 'wind',
  breeze: 'wind',
  path: 'sun',
  sky: 'sun',
  sun: 'sun',
  hour: 'sun',
  compass: 'sun',
}
const layerSection: Partial<Record<Layer, StyleSection>> = {
  sun: 'sun',
  compass: 'sun',
  hours: 'sun',
  labels: 'sun',
  dome: 'sun',
  wind: 'wind',
  objects: 'symbols',
  axes: 'display',
}
function combine<T extends object>(
  current: T,
  next: T,
  keys: Partial<Record<keyof T, StyleSection>>,
  chosen: Set<StyleSection>,
) {
  const result = { ...current }
  for (const key of Object.keys(current) as (keyof T)[]) if (chosen.has(keys[key] ?? 'context')) result[key] = next[key]
  return result
}
export function mergeStyle(current: Style, next: Style, sections: StyleSection[]): Style {
  const chosen = new Set(sections)
  return {
    ...combine(current, next, styleSection, chosen),
    ink: combine(current.ink, next.ink, inkSection, chosen),
    show: combine(current.show, next.show, layerSection, chosen),
  }
}
export function styleEntry(p: Project, name: string, sections: StyleSection[] = sectionKeys): SavedStyle {
  return {
    name,
    format: 'pgmaps-style-v1',
    sections,
    units: sections.includes('display') ? p.units : undefined,
    style: mergeStyle(basicStyle(true), p.style, sections),
  }
}
export function applying(entry: SavedStyle, requested: StyleSection[]) {
  return requested.filter((key) => !entry.sections || entry.sections.includes(key))
}
export function applyStyle(p: Project, entry: SavedStyle, requested: StyleSection[] = sectionKeys): Project {
  const selected = applying(entry, requested)
  if (!selected.length) return p
  const style = mergeStyle(p.style, entry.style, selected)
  if (p.site.source === 'blank' && selected.includes('context')) {
    style.terrain = false
    style.show.contours = false
    style.basemap = 'none'
  }
  const units = selected.includes('display') && entry.units ? entry.units : p.units
  return { ...p, style, units }
}
