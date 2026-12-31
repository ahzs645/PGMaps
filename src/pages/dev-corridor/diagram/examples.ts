import { newProject, applyPreset, type Project, type Kind, type Item, type Pose } from './model'
import { createItem, symbolGroups, isSymbol, itemNames } from './items'
import { preset } from './palettes'

// Assemble the examples with the same tools as the editor. Each opens as an independent,
// editable project and includes its own camera bookmarks. Only the riverfront needs city data.
const camera = (tilt: number, azimuth: number, height: number, zoom: number, perspective = false): Pose => ({
  target: [0, height, 0],
  tilt,
  azimuth,
  zoom,
  perspective,
})
function group(p: Project, id: string, name: string) {
  p.groups.push({ id, name, visible: true, locked: false })
}
function add(p: Project, g: string, kind: Kind, name: string, x: number, z: number, options: Partial<Item> = {}) {
  const i = { ...createItem(p, kind, g, 'object-' + (p.items.length + 1), [x, z]), name, ...options }
  p.items.push(i)
  return i
}

function riverfront(): Project {
  const river = newProject(
    true,
    new URLSearchParams('centre=805,510&name=Fraser+riverfront&radius=1000&day=2026-06-21&minute=810'),
  )
  river.groups[0].name = 'Landmarks'
  river.style = applyPreset(river.style, preset(18))
  river.style.footprint = 'square'
  river.style.feather = 0.36
  river.style.solid = false
  river.style.height = 1.55
  river.style.sunScale = 0.5
  river.style.ringDash = 2
  river.style.rings = 2
  river.style.show.rings = false
  river.style.show.compass = false
  river.style.show.dome = false
  river.style.months[2].show = false
  river.style.months[11].show = false
  river.style.treeHeight = 1.28
  river.style.text = 1.1
  river.style.windScale = 0.85
  river.style.hud = false
  river.style.shadow = 0.43
  river.wind.primary = { enabled: true, speed: 4.5, bearing: 56 }
  river.wind.secondary = { enabled: true, speed: 2.7, bearing: 127 }
  const framed = (
    x: number,
    y: number,
    z: number,
    tilt: number,
    az: number,
    zoom: number,
    perspective = true,
  ): Pose => ({ target: [x, y, z], tilt, azimuth: az, zoom, perspective })
  river.views = [
    { name: 'Overview', pose: framed(-75, 36, 0, 47, -85, 1.35) },
    { name: 'Plan · north up', pose: camera(0, 0, 0, 0.88) },
    { name: 'District', pose: framed(-80, 25, -20, 44, -114, 1.48, false) },
    { name: 'Perspective', pose: framed(-185, 15, -115, 55, -67, 1.78) },
  ]
  river.camera = river.views[0].pose
  for (const [name, x, z, y, colour] of [
    ['City Hall', 41.36, 351.09, 18, '#c7433f'],
    ['Lheidli T’enneh Memorial Park', 725.8, 1117, 6, '#358561'],
    ['Court House', 293.7, -26.1, 53, '#b9474f'],
  ] as const) {
    add(river, 'default', 'pin', name, x - 805, z - 510, { w: 23, h: 47, d: 23, y, colour, note: true })
  }
  return river
}

function courtyard(): Project {
  const court = newProject(true, new URLSearchParams('blank=1&radius=140&day=2026-09-22&minute=960'))
  court.name = court.site.name = 'Courtyard concept'
  court.style.solid = true
  court.style.feather = 0
  court.style.thickness = 4
  court.style.ink.ground = '#f0eee5'
  court.style.ink.base = '#dedacd'
  court.style.ink.edge = '#657069'
  court.style.ink.ring = '#879797'
  court.style.show.wind = true
  court.style.rings = 3
  court.style.months[2].show = false
  court.style.months[5].show = true
  court.wind.primary = { enabled: true, speed: 3, bearing: 302 }
  court.wind.secondary = { enabled: true, speed: 1.9, bearing: 108 }
  court.groups[0].name = 'Pavilion'
  group(court, 'land', 'Landscape')
  group(court, 'legend', 'Annotations')
  court.views = [
    { name: 'Overview', pose: camera(54, 28, court.radius * 0.14, 1) },
    { name: 'Plan · north up', pose: camera(0, 0, 0, 0.82) },
    { name: 'South elevation', pose: camera(88, 0, court.radius * 0.15, 0.9) },
    { name: 'Perspective', pose: camera(59, 30, court.radius * 0.09, 1.35, true) },
  ]
  court.camera = court.views[0].pose
  const tile = (
    group: string,
    name: string,
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    y: number,
    colour: string,
    options: Partial<Item> = {},
  ) => add(court, group, 'box', name, x, z, { w, d, h, y, colour, locked: false, ...options })
  const turf = '#baccab',
    path = '#ded9cc',
    cladding = '#fffef6'
  tile('land', 'Garden', 0, 0, 154, 115, 0.15, 0, turf, { edge: false })
  tile('land', 'Courtyard', 0, 0, 86, 80, 0.16, 0.15, path, { edge: false })
  tile('land', 'Walk', 2, 68, 12, 66, 0.16, 0.15, path, { edge: false })
  tile('land', 'East path', 60, 23, 46, 6, 0.13, 0.15, path, { edge: false })
  tile('land', 'Reflecting pool', 51, -5, 15, 35, 0.11, 0.16, '#8bc3cb', { edge: true, note: true })
  for (const [name, x, z, w, d, h] of [
    ['Library', -4, -28, 79, 20, 13],
    ['Workshop', -33, 7, 21, 50, 9],
    ['Studio', 26, -3, 19, 30, 9],
  ] as const) {
    tile('default', name, x, z, w, d, h, 0.3, cladding)
    tile('default', name + ' · shadow line', x, z, w + 0.5, d + 0.5, 0.48, h + 0.3, '#7b756a', { edge: false })
    tile('default', name + ' · roof', x, z, w + 1, d + 1, 0.65, h + 0.78, '#f7f6ef')
    tile('default', name + ' · roof garden', x, z, w - 4, d - 4, 0.38, h + 1.43, '#cad9ba', { edge: false })
  }
  tile('default', 'Shelter', -1, -14, 43, 7, 0.6, 4.5, '#bb744e', { note: true })
  for (let x = -19; x < 20; x += 6.5) tile('default', 'Column', x, -11, 0.4, 0.4, 4.25, 0.3, '#a07b64', { edge: false })
  for (const [x, z, h] of [
    [-60, -41, 12],
    [-60, -27, 10],
    [-60, -12, 13],
    [-60, 5, 11],
    [-60, 22, 13],
    [-60, 39, 12],
    [65, -40, 14],
    [65, -23, 12],
    [65, -6, 13],
    [65, 10, 11],
    [65, 39, 13],
    [-38, 45, 12],
    [-23, 45, 12],
    [-9, 45, 11],
    [15, 45, 12],
    [31, 45, 12],
    [47, 45, 12],
    [-13, 17, 10],
    [9, 3, 11],
    [-9, 6, 8],
  ])
    add(court, 'land', 'tree', 'Tree', x, z, {
      w: 0.72 * h,
      d: 0.72 * h,
      h,
      y: 0.3,
      colour: h > 11 ? '#65956c' : '#83a973',
    })
  add(court, 'legend', 'pin', 'Entrance', 2, 34, { w: 5.4, d: 5.4, h: 10, y: 0.3, colour: '#d75621', note: true })
  add(court, 'legend', 'dashedArrow', 'Approach', 2, 68, { w: 6, d: 34, h: 0.45, y: 0.4, colour: '#a57242' })
  add(court, 'legend', 'viewCone', 'Sightline', 33, 21, {
    w: 23,
    d: 26,
    h: 0.25,
    y: 0.41,
    colour: '#467b81',
    angle: 29,
    note: true,
  })
  return court
}

function sheet(): Project {
  const showcase = newProject(false, new URLSearchParams('blank=1&radius=400'))
  showcase.site.name = showcase.name = 'Symbol sheet'
  showcase.style = applyPreset(showcase.style, preset(1))
  showcase.style.basemap = 'none'
  showcase.style.solid = false
  showcase.style.footprint = 'square'
  showcase.style.ink.ground = showcase.style.ink.paper
  showcase.style.edges = false
  showcase.style.show = { ...showcase.style.show, compass: false, sun: false, rings: false, dome: false, wind: false }
  showcase.style.hud = false
  showcase.groups = []
  showcase.camera = camera(16, 0, 0, 1.12)
  showcase.views = [
    { name: 'Overview', pose: showcase.camera },
    { name: 'Plan', pose: camera(0, 0, 0, 1.12) },
  ]
  const drawn = symbolGroups.flatMap((g, k) => {
    if (!g.kinds.some(isSymbol)) return []
    const groupId = 'symbols-' + k
    group(showcase, groupId, g.name)
    return g.kinds.map((kind) => ({ kind, groupId }))
  })
  for (const [k, { kind, groupId }] of drawn.entries()) {
    const x = ((k % 5) - 2) * 156,
      z = (Math.floor(k / 5) - 1.5) * 140
    const obj = add(showcase, groupId, kind, itemNames[kind], x, z, { caption: false })
    const f = 75 / Math.max(obj.w, obj.d, obj.h)
    obj.w *= f
    obj.d *= f
    obj.h *= f
    if (kind === 'text') {
      obj.name = 'North'
      obj.h = 24
    }
    add(showcase, groupId, 'text', itemNames[kind], x, z + 69, { h: 13, colour: '#cbd8e6', y: 0 })
  }
  return showcase
}

export const examples = [
  { id: 'riverfront', label: 'Fraser riverfront', build: riverfront },
  { id: 'courtyard', label: 'Courtyard concept', build: courtyard },
  { id: 'symbols', label: 'Symbol sheet', build: sheet },
] as const

export function requestedExample(params: URLSearchParams) {
  if (params.has('centre') || params.has('point') || params.get('blank') === '1') return
  return examples.find((example) => example.id === params.get('example'))
}
