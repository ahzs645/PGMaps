/** An SVG drawing as the shapes of a sign, for one that was changed in a drawing program. Needs a browser. */
import { nestRings } from '@/lib/geo/nestRings'
import polygonClipping from 'polygon-clipping'
import { ribbon } from './ribbon'
import type { Colour, SignItem, Spot } from './signArt'
import { BOARDS } from './signFile'
import { straight } from './straight'

/** From one point of a curve to the next, in millimetres. */
const STEP = 0.5
const MOST = 20000
/** A line thinner than this is a cutting line or a hollow example, and a shape smaller than this is a dot of a pattern. */
const [THIN, DOT] = [1.2, 4]

const SHAPES = 'path, rect, circle, ellipse, polygon'

type Rings = [number, number][][]
/** A stroke as an outline of its own, with its fill where the two have one colour. */
function stroked(lines: readonly (readonly Spot[])[], wide: number, filled: readonly Rings[]): Rings[] {
  const strips = lines.flatMap((line) => ribbon(line, wide).map((strip): Rings => [strip]))
  const [first, ...rest] = [...filled, ...strips]
  return first ? polygonClipping.union(first, ...rest) : []
}

const hex = (colour: string) => {
  const parts = colour.match(/[\d.]+/g)?.map(Number)
  if (!parts || parts.length < 3 || parts[3] === 0) return undefined
  return ('#' +
    parts
      .slice(0, 3)
      .map((v) => Math.round(v).toString(16).padStart(2, '0'))
      .join('')) as Colour
}

/**
 * `corner` is the top left of the sign's own drawing in millimetres, for a file whose page starts at 0. `across` is how wide
 * the page is in millimetres, where the file does not say. `flat` is how far a point may lie off a straight side to be left
 * out, in millimetres.
 */
export function readSvgShapes(
  text: string,
  corner: readonly [number, number],
  { across, flat = 0.25 }: { across?: number; flat?: number } = {},
): SignItem[] {
  const file = new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('svg')
  if (!file) throw Error('This is not an SVG drawing.')
  file.querySelectorAll('script, foreignObject, image, use, a, animate, set').forEach((node) => node.remove())
  // Somebody else's file draws here and does nothing more.
  for (const node of [file, ...file.querySelectorAll('*')])
    for (const { name } of [...node.attributes]) if (/^on|href$/i.test(name)) node.removeAttribute(name)
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-9999px;top:0;width:0;height:0;overflow:hidden'
  const svg = document.importNode(file, true)
  host.append(svg)
  // A tree of its own, so that the file's styles reach nothing else.
  const holder = document.createElement('div')
  holder.attachShadow({ mode: 'open' }).append(host)
  document.body.append(holder)
  try {
    const view = svg.viewBox.baseVal
    const wide = svg.getAttribute('width')
    // Drawing programs count in points or pixels, and say how wide that is in millimetres.
    const page = across ?? (wide?.endsWith('mm') ? parseFloat(wide) : undefined)
    const scale = page && view?.width ? page / view.width : 1
    const shift = view && !view.x && !view.y ? corner : [0, 0]
    const own = svg.getCTM()?.inverse()
    const items: SignItem[] = []
    const shapes = [...svg.querySelectorAll<SVGGeometryElement>(SHAPES)]
    // Before any path is taken apart, which adds to them.
    const names = new Map(
      shapes.map((shape) => [shape, shape.querySelector('title')?.textContent ?? letterName(shape)]),
    )
    for (const shape of shapes) {
      if (shape.closest(`#${BOARDS}, defs, clipPath, mask, symbol`)) continue
      const style = getComputedStyle(shape)
      const fill = hex(style.fill)
      const put = shape.getCTM()
      const matrix = put && own ? own.multiply(put) : put
      /** Millimetres to one of its own units. */
      const unit = (matrix ? Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)) : 1) * scale
      const wide = parseFloat(style.strokeWidth) * unit
      const stroke = wide >= THIN ? hex(style.stroke) : undefined
      if (!fill && !stroke) continue
      const at = (p: DOMPoint): Spot => {
        const { x, y } = matrix ? p.matrixTransform(matrix) : p
        return [x * scale + shift[0], y * scale + shift[1]]
      }
      const lines = subpaths(shape).map((part) => {
        const long = part.getTotalLength()
        const steps = Math.min(MOST, Math.max(8, Math.ceil((long * unit) / STEP)))
        return straight(
          Array.from({ length: steps + 1 }, (_, i) => at(part.getPointAtLength((long * i) / steps))),
          flat,
        )
      })
      const reach = (k: 0 | 1) => {
        const all = lines.flat().map((spot) => spot[k])
        return Math.max(...all) - Math.min(...all)
      }
      if (Math.max(reach(0), reach(1)) < Math.max(DOT, (page ?? 0) / 100)) continue
      const closed = lines
        .filter((line) => line.length > 3 || (line.length > 2 && fill))
        .map((line) => (same(line[0], line.at(-1)!) ? line : [...line, line[0]]))
      const filled = fill ? (nestRings(closed) as Rings[]) : []
      const name = names.get(shape)
      const add = (polygons: readonly Rings[], colour: Colour) => {
        for (const [outline, ...holes] of polygons) {
          const metres = (ring: readonly (readonly number[])[]) =>
            ring.slice(0, -1).map(([x, y]): Spot => [Math.round(x * 10) / 10000, -Math.round(y * 10) / 10000])
          const points = metres(outline)
          if (points.length < 3) continue
          items.push({
            type: 'shape',
            ...(name && { name }),
            fill: colour,
            points,
            ...(holes.length && { holes: holes.map(metres).filter((hole) => hole.length > 2) }),
          })
        }
      }
      if (fill && stroke === fill) add(stroked(lines, wide, filled), fill)
      else {
        if (fill) add(filled, fill)
        if (stroke) add(stroked(lines, wide, []), stroke)
      }
    }
    if (!items.length) throw Error('This drawing has no filled shapes.')
    return items
  } finally {
    holder.remove()
  }
}
/** Which letter a shape is, where the drawing says what its group spells and has a shape for each. */
function letterName(shape: Element) {
  const group = shape.closest('[data-legend]')
  const legend = group?.getAttribute('data-legend')
  if (!group || !legend) return undefined
  const letters = [...legend].filter((letter) => letter.trim())
  const all = [...group.querySelectorAll(SHAPES)]
  return all.length === letters.length ? `${letters[all.indexOf(shape)]} of ${legend}` : legend
}
const same = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6
/** One element for each outline of a path, as the length of the whole runs on over the gaps between them. */
function subpaths(shape: SVGGeometryElement): SVGGeometryElement[] {
  const d = shape.getAttribute('d')
  if (shape.tagName !== 'path' || !d) return [shape]
  // A relative start counts from where the outline before it ended, so only absolute ones can stand alone.
  const parts = d.match(/M[^M]*/g)
  if (!parts || parts.length < 2 || /m/.test(d)) return [shape]
  return parts.map((part) => {
    const one = shape.cloneNode() as SVGPathElement
    one.setAttribute('d', part)
    shape.after(one)
    return one
  })
}
