import type { UpAxis } from '@/lib/model3d/model'
import { monthDate } from '../sun'
import { applyPreset, type Project } from '../model'
import { preset } from '../palettes'

export const layouts = {
  frame: 'Current view',
  sequence: 'Shadow sequence',
  seasons: 'Seasonal comparison',
  composite: 'Combined shadows',
  analysis: 'Four-layer site analysis',
}
export type Layout = keyof typeof layouts
export const papers = {
  a4: [297, 210],
  a3: [420, 297],
  a2: [594, 420],
  letter: [279.4, 215.9],
  tabloid: [431.8, 279.4],
} as const
export type Paper = keyof typeof papers
export const aspects = {
  auto: 'Viewport',
  landscape: 'Landscape',
  portrait: 'Portrait',
  square: 'Square',
  wide: '16 × 9',
  vertical: '9 × 16',
  photo: '3 × 2',
}
export type Aspect = keyof typeof aspects
export const formats = {
  png: 'PNG',
  jpeg: 'JPEG',
  pdf: 'PDF',
  video: 'Video',
  glb: 'GLB',
  obj: 'OBJ + MTL',
  stl: 'STL',
  dxf: 'DXF',
}
export type Format = keyof typeof formats
export const modelLayers = {
  ground: 'Terrain & base',
  buildings: 'Buildings',
  trees: 'Trees',
  plan: 'Roads, parks & water',
  objects: 'Models & shapes',
  symbols: 'Symbols & drawings',
  sky: 'Sun paths, dome, compass & rings',
}
export type ModelLayer = keyof typeof modelLayers
export const isGeometry = (format: Format) => ['glb', 'obj', 'stl', 'dxf'].includes(format)
export const boardNames = ['Land use', 'Accessibility', 'Climate', 'Landscape & ecology']
export const boardSummary = [
  'Education, healthcare, civic and utility sites',
  'Road hierarchy and local connections',
  'Solar exposure and wind direction',
  'Tree canopy, parks and water',
]
export const washes = { map: 0.1, road: 0.1, water: 0.2, park: 0.2 }
export const seasonMonths = [5, 8, 11]
export interface Options {
  format: Format
  layout: Layout
  longSide: number
  aspect: Aspect
  quality: number
  notes: boolean
  paper: Paper
  months: number[]
  day: number
  times: number[]
  batch: boolean
  multiple: boolean
  theme: 'project' | 'light' | 'dark'
  wash: typeof washes
  smooth: boolean
  duration: number
  orbit: boolean
  cycle: boolean
  start: number
  end: number
  layers: Record<ModelLayer, boolean>
  printScale: number
  upAxis: UpAxis
}
export function defaults(p: Project, mode: 'export' | 'board' = 'export'): Options {
  const board = mode === 'board'
  return {
    format: board ? 'pdf' : 'png',
    layout: board ? 'sequence' : 'frame',
    longSide: board ? 3072 : 2048,
    aspect: board ? 'landscape' : 'auto',
    quality: 0.94,
    notes: p.style.hud,
    paper: board ? 'a3' : 'a4',
    months: [Number(p.clock.date.slice(5, 7)) - 1],
    day: Number(p.clock.date.slice(-2)),
    times: [540, 720, 900],
    batch: false,
    multiple: true,
    theme: 'project',
    wash: washes,
    smooth: true,
    duration: 12,
    orbit: true,
    cycle: false,
    start: 6,
    end: 18,
    layers: { ground: true, buildings: true, trees: true, plan: true, objects: true, symbols: true, sky: false },
    printScale: 0,
    upAxis: 'Y',
  }
}
export function dimensions(options: Options, viewport: { width: number; height: number }) {
  const { aspect, paper, longSide } = options
  const [w, h] = papers[paper]
  const ratio = {
    auto: viewport.width / Math.max(viewport.height, 1),
    landscape: w / h,
    portrait: h / w,
    square: 1,
    wide: 16 / 9,
    vertical: 9 / 16,
    photo: 3 / 2,
  }[aspect]
  const bounded = Math.max(0.3, Math.min(3.2, ratio))
  const width = Math.max(1, Math.round(longSide * Math.min(bounded, 1)))
  const height = Math.max(1, Math.round(longSide * Math.min(1 / bounded, 1)))
  const mm = 72 / 25.4
  return { width, height, pdfWidth: (ratio >= 1 ? w : h) * mm, pdfHeight: (ratio >= 1 ? h : w) * mm }
}
export type Sheet = { date: string; minute: number }
export function seasonFrames(p: Project, o: Options): Sheet[] {
  return seasonMonths.flatMap((month) =>
    o.times.map((minute) => ({ date: monthDate(p.clock.date, month, o.day), minute })),
  )
}
export function schedule(p: Project, o: Options): Sheet[] {
  if (o.layout === 'seasons') return [seasonFrames(p, o)[0]]
  if (!o.batch || isGeometry(o.format)) return [{ date: p.clock.date, minute: p.clock.minute }]
  const sheets: Sheet[] = []
  const times = o.layout === 'frame' && o.format !== 'video' ? o.times : [p.clock.minute]
  for (const month of [...o.months].sort((a, b) => a - b)) {
    const date = monthDate(p.clock.date, month, o.day)
    for (const minute of times) sheets.push({ date, minute })
  }
  return sheets
}
export function themed(p: Project, o: Options): Project {
  return o.theme === 'project' ? p : { ...p, style: applyPreset(p.style, preset(o.theme === 'dark' ? 1 : 7)) }
}
export function studyFrame(p: Project, o: Options, index: number): Project {
  const { style: s } = p
  const land = index === 0,
    road = index === 1,
    weather = index === 2,
    green = index === 3
  const show = {
    ...s.show,
    landUse: land,
    roads: true,
    buildings: true,
    water: true,
    parks: true,
    trees: green,
    sun: weather,
    wind: weather,
    primary: true,
    secondary: true,
    local: true,
    civic: true,
    utility: true,
    education: true,
    health: true,
    compass: true,
    labels: true,
    rings: road,
    grid: false,
    axes: false,
    mains: false,
    lights: false,
    zones: false,
    flood: false,
    contours: false,
  }
  const regularOpacity = weather ? 0.8 : road ? 0.22 : green ? 0.25 : 1
  return {
    ...p,
    style: {
      ...s,
      show,
      split: true,
      hud: false,
      opacity: regularOpacity,
      roadOpacity: road ? 1 : o.wash.road,
      waterOpacity: green ? 1 : o.wash.water,
      parkOpacity: green ? 1 : o.wash.park,
      mapOpacity: o.wash.map,
      shadow: weather ? s.shadow : 0.17,
      treeOpacity: 0.95,
    },
  }
}
export function boardGrid(count: number, portrait: boolean) {
  const columns =
    count === 1
      ? 1
      : count === 4
        ? 2
        : portrait
          ? count <= 3
            ? 1
            : count <= 8
              ? 2
              : 3
          : count <= 3
            ? count
            : count <= 9
              ? 3
              : 4
  return { columns, rows: Math.ceil(count / columns) }
}
