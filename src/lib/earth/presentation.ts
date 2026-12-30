import { child, children, enabled, numeric, pairs, value, type Xml } from './xml'

export type Coordinate = [number, number]
export type Quad = [Coordinate, Coordinate, Coordinate, Coordinate]

function color(input: string, fallback: string) {
  if (!/^[\da-f]{8}$/i.test(input)) return fallback
  const [a, b, g, r] = input.match(/../g)!.map((v) => parseInt(v, 16))
  return `rgba(${r},${g},${b},${a / 255})`
}

export function symbolFor(mark: Xml, styles: Map<string, Xml>) {
  const styleList: Xml[] = []
  const seen = new Set<Xml>()
  function resolve(el?: Xml) {
    if (!el || seen.has(el) || seen.size >= 16) return
    seen.add(el)
    if (el.localName === 'Style') {
      styleList.push(el)
      return
    }
    if (el.localName === 'StyleMap') {
      const entries = children(el, 'Pair')
      resolve(entries.find((e) => value(e, 'key') === 'normal') ?? entries[0])
      return
    }
    resolve(styles.get(value(el, 'styleUrl')))
    resolve(child(el, 'StyleMap'))
    resolve(child(el, 'Style'))
  }
  resolve(mark)
  const read = (type: string, key: string) => {
    for (const style of styleList.slice().reverse()) {
      const el = child(style, type)
      const result = key === 'href' ? value(child(el, 'Icon'), 'href') : value(el, key)
      if (result) return result
    }
    return ''
  }
  const size = (type: string, key: string, base: number) =>
    Math.min(64, Math.max(0, Number(read(type, key) || base))) || 0
  return {
    line: color(read('LineStyle', 'color'), '#116eac'),
    width: size('LineStyle', 'width', 2),
    fill: enabled(read('PolyStyle', 'fill'))
      ? color(read('PolyStyle', 'color'), 'rgba(19,126,180,0.38)')
      : 'transparent',
    outline: enabled(read('PolyStyle', 'outline')),
    point: color(read('IconStyle', 'color'), '#dc702d'),
    scale: size('IconStyle', 'scale', 1),
    icon: read('IconStyle', 'href'),
    label: color(read('LabelStyle', 'color'), '#232d38'),
    labelScale: size('LabelStyle', 'scale', 1),
  }
}

export function groundCorners(el: Xml): Quad | undefined {
  const quad = child(el, 'LatLonQuad')
  if (quad) {
    const coordinates = pairs(value(quad, 'coordinates'))
    if (coordinates.length === 4) return [3, 2, 1, 0].map((i) => coordinates[i].slice(0, 2)) as Quad
    return
  }
  const box = child(el, 'LatLonBox')
  if (!box) return
  const w = numeric(box, 'west', NaN),
    s = numeric(box, 'south', NaN),
    n = numeric(box, 'north', NaN)
  let e = numeric(box, 'east', NaN)
  if (e < w) e += 360
  if (!(n > s && e > w && n <= 90 && s >= -90 && w >= -360 && e <= 540 && e - w <= 360)) return
  const angle = (numeric(box, 'rotation') * Math.PI) / 180
  const cx = (w + e) / 2,
    cy = (s + n) / 2
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  return [
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ].map(([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]) as Quad
}
export function overlayOpacity(el: Xml) {
  const code = value(el, 'color')
  return /^[\da-f]{8}$/i.test(code) ? parseInt(code.slice(0, 2), 16) / 255 : 1
}

function axis(el: Xml | undefined, key: string, origin: number) {
  const raw = Number(el?.getAttribute(key) ?? origin)
  const n = Number.isFinite(raw) ? raw : origin
  const unit = el?.getAttribute(key + 'units')
  return {
    size: n <= 0 ? 'auto' : unit === 'pixels' ? n + 'px' : n * 100 + '%',
    position: unit === 'pixels' ? n + 'px' : unit === 'insetPixels' ? `calc(100% - ${n}px)` : n * 100 + '%',
  }
}

export function screenStyle(el: Xml) {
  const screen = child(el, 'screenXY'),
    anchor = child(el, 'overlayXY'),
    size = child(el, 'size'),
    rotation = child(el, 'rotationXY')
  const x = axis(anchor, 'x', 0.5).position,
    y = axis(anchor, 'y', 0.5).position
  return {
    left: axis(screen, 'x', 0.5).position,
    bottom: axis(screen, 'y', 0.5).position,
    width: axis(size, 'x', -1).size,
    height: axis(size, 'y', -1).size,
    transform: `translate(calc(0px - ${x}), ${y}) rotate(${-numeric(el, 'rotation')}deg)`,
    transformOrigin: `${axis(rotation, 'x', 0.5).position} calc(100% - ${axis(rotation, 'y', 0.5).position})`,
    opacity: overlayOpacity(el),
  }
}

export function regionFor(el: Xml) {
  const region = child(el, 'Region'),
    box = child(region, 'LatLonAltBox'),
    lod = child(region, 'Lod')
  if (!box) return
  const west = numeric(box, 'west', -180),
    east = numeric(box, 'east', 180)
  return {
    west,
    east: east < west ? east + 360 : east,
    north: numeric(box, 'north', 90),
    south: numeric(box, 'south', -90),
    min: numeric(lod, 'minLodPixels'),
    max: numeric(lod, 'maxLodPixels', -1),
  }
}
export type Region = NonNullable<ReturnType<typeof regionFor>>
export function inRegion(
  box: Region,
  view: { west: number; east: number; north: number; south: number },
  project: (c: Coordinate) => { x: number; y: number },
) {
  const offset = 360 * Math.round((view.east + view.west - box.east - box.west) / 720)
  if (
    box.west + offset > view.east ||
    box.east + offset < view.west ||
    box.south > view.north ||
    box.north < view.south
  )
    return false
  const a = project([box.west + offset, box.north]),
    b = project([box.east + offset, box.north]),
    c = project([box.west + offset, box.south])
  const pixels = Math.sqrt(Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)))
  return pixels >= box.min && (box.max < 0 || pixels < box.max)
}

export function modelElements(parent: Xml): Xml[] {
  return children(parent).flatMap((el) =>
    el.localName === 'Model' ? [el] : el.localName === 'MultiGeometry' ? modelElements(el) : [],
  )
}

export function placement(el: Xml) {
  const location = child(el, 'Location'),
    rotation = child(el, 'Orientation'),
    scale = child(el, 'Scale')
  const center: Coordinate = [numeric(location, 'longitude'), numeric(location, 'latitude')]
  return {
    center,
    altitude: numeric(location, 'altitude'),
    mode: value(el, 'altitudeMode') || 'clampToGround',
    heading: numeric(rotation, 'heading'),
    tilt: numeric(rotation, 'tilt'),
    roll: numeric(rotation, 'roll'),
    scale: ['x', 'y', 'z'].map((key) => numeric(scale, key, 1)),
    href: value(child(el, 'Link'), 'href'),
    aliases: children(child(el, 'ResourceMap'), 'Alias').map((a) => ({
      source: value(a, 'sourceHref'),
      target: value(a, 'targetHref'),
    })),
  }
}
