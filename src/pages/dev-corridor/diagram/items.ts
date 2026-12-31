import { randomId } from '@/lib/library/model'
import { dimensions } from '../resources/generation/turbine'
import type { XY } from '../city/sceneData'
import { MAX_ITEMS, type Item, type Kind, type Project } from './model'
import { editable } from './state/project'

export const itemNames: Record<Kind, string> = {
  pin: 'Location pin',
  arrow: 'Direction arrow',
  wind: 'Wind',
  compass: 'North arrow',
  sun: 'Sun',
  storm: 'Lightning',
  circle: 'Radius',
  tree: 'Tree',
  text: 'Text note',
  box: 'Box',
  cylinder: 'Cylinder',
  cone: 'Cone',
  sphere: 'Sphere',
  pyramid: 'Pyramid',
  tower: 'Transmission tower',
  truck: 'Haul truck',
  pickup: 'Pickup',
  drone: 'Drone',
  excavator: 'Excavator',
  turbine: 'Wind turbine',
  line: 'Line',
  area: 'Area',
  image: 'Image',
  model: '3D model',
}
export const symbolGroups: { name: string; kinds: Kind[] }[] = [
  { name: 'Symbols', kinds: ['pin', 'arrow', 'wind', 'compass', 'sun', 'storm', 'circle', 'tree', 'text'] },
  { name: 'Basic shapes', kinds: ['box', 'cylinder', 'cone', 'sphere', 'pyramid'] },
  { name: 'Corridor models', kinds: ['tower', 'turbine', 'pickup', 'drone', 'excavator', 'truck'] },
]
export const isSymbol = (kind: Kind) => symbolGroups[0].kinds.includes(kind) || kind === 'line' || kind === 'area'
export const isVehicle = (kind: Kind) => ['pickup', 'drone', 'excavator', 'truck'].includes(kind)
const minSize = 0.01
export const sizeLimit = (value: number) => Math.max(minSize, Math.min(5000, value))
export const positionLimit = (value: number) => Math.max(-10000, Math.min(10000, value))
export const turnLimit = (value: number) => ((value % 360) + 360) % 360
export const nextId = () => randomId(20)

/** A turbine selected on the energy map arrives at its reported hub height and rotor diameter. */
export function withTurbine(p: Project, size: string | null): Project {
  const pair = size?.split(',')
  if (pair?.length !== 2) return p
  const [hub, rotor] = pair.map(Number)
  const dims = dimensions({ hub, rotor })
  if (!dims || rotor < 1 || dims.top > 5000) return p
  const item = createItem(p, 'turbine', p.groups[0].id, 'site-turbine')
  return { ...p, items: [{ ...item, w: rotor, h: dims.top, d: 16.4, name: p.site.name, note: true }] }
}

export function createItem(p: Project, kind: Kind, group: string, id: string, at: XY = [0, 0]): Item {
  const { ink } = p.style
  const n = Math.max(3, p.radius * 0.085)
  const sizes: Partial<Record<Kind, [number, number, number]>> = {
    arrow: [n * 1.4, n / 12, n * 3],
    wind: [n * 1.6, n / 10, n * 3.5],
    pin: [n * 0.64, n * 1.3, n * 0.64],
    compass: [n, n / 10, n * 2],
    storm: [n, n / 10, n * 1.6],
    circle: [n * 2, n / 16, n * 2],
    sun: [n, n, n],
    tree: [8, 12, 8],
    tower: [26, 32, 8],
    turbine: [108, 144, 16.4],
    drone: [1.3, 0.47, 1.1],
    truck: [7.2, 6.4, 13],
    excavator: [4.2, 5.2, 10.4],
    pickup: [2.1, 2, 5.5],
    text: [n, Math.max(7, n * 0.5), n],
    image: [n * 2, 0.1, n * 2],
  }
  const [w, h, d] = sizes[kind] ?? [n, n, n]
  const colours: Partial<Record<Kind, string>> = {
    pin: ink.sun,
    sun: ink.hour,
    storm: ink.path,
    wind: ink.wind,
    compass: ink.compass,
    tree: ink.tree,
    text: ink.text,
    area: ink.wind,
  }
  const flat = ['line', 'area', 'image', 'circle', 'arrow', 'wind', 'compass', 'storm'].includes(kind)
  return {
    kind,
    group,
    id,
    x: at[0],
    z: at[1],
    y: flat ? 0.5 : 0,
    w,
    h,
    d,
    angle: 0,
    name: itemNames[kind],
    locked: true,
    colour: colours[kind] ?? (isSymbol(kind) ? ink.path : '#ffffff'),
    opacity: kind === 'area' ? 0.52 : 1,
    edge: !isSymbol(kind) && kind !== 'image' && kind !== 'model',
    fill: true,
    cast: !flat,
    receive: !flat,
    front: false,
    note: false,
    facing: true,
    dash: 0,
    gap: 2,
    motion: 'still',
    speed: 1,
    mask: 'none',
    invert: false,
    uv: 'default',
    size: 1,
    rotation: 0,
    dx: 0,
    dy: 0,
    blur: 0,
    spread: 0,
  }
}
export function drawnItem(p: Project, kind: 'line' | 'area', group: string, id: string, path: XY[]): Item {
  const xs = path.map((point) => point[0]),
    zs = path.map((point) => point[1])
  const w = Math.max(...xs) - Math.min(...xs),
    d = Math.max(...zs) - Math.min(...zs)
  const x = Math.min(...xs) + w / 2,
    z = Math.min(...zs) + d / 2
  return {
    ...createItem(p, kind, group, id, [x, z]),
    w: sizeLimit(w),
    d: sizeLimit(d),
    h: 0.3,
    points: path.map(([a, b]) => [a - x, b - z]),
  }
}
export function resize(item: Item, field: 'w' | 'h' | 'd', value: number) {
  const ratio = sizeLimit(value) / item[field]
  return item.locked ? scaleItem(item, ratio) : { ...item, [field]: sizeLimit(value) }
}
export const scaleItem = (i: Item, f: number) => ({
  ...i,
  w: sizeLimit(i.w * f),
  h: sizeLimit(i.h * f),
  d: sizeLimit(i.d * f),
})
export function copies(p: Project, ids: string[], offset: number, id: () => string = nextId) {
  return p.items
    .filter((i) => ids.includes(i.id) && editable(p, i))
    .slice(0, MAX_ITEMS - p.items.length)
    .map((i) => ({
      ...i,
      id: id(),
      x: positionLimit(i.x + offset),
      z: positionLimit(i.z + offset),
      name: (i.name + ' copy').slice(0, 100),
    }))
}
