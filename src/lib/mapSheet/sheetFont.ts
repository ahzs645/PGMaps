/**
 * Text drawn from a font file as shapes, so a sheet shows a face exactly whatever the reader has
 * installed. jsPDF embeds TrueType outlines only, and most bought fonts are OpenType (CFF); as shapes
 * every kind of font file prints the same, and no copy of the font goes into the file. Reads TTF, OTF,
 * WOFF and each face of a TTC (macOS keeps Helvetica Neue in one). No DOM or network access.
 */
import { parse, type Font, type Glyph } from 'opentype.js'
import { fontFormat } from '@/lib/illustratedMap/fontFormat'
import type { CubicSegment, CurvePart, DrawOp, Point } from './drawOps'
import { SVG_MIDDLE_BASELINE_EM } from './renderSvg'

export interface SheetFont {
  /** As its name table has them. */
  postScriptName: string
  fullName: string
  /** 400 is regular, 700 bold. */
  weight: number
  condensed: boolean
  italic: boolean
  has: (text: string) => boolean
  /** Ems from the start of the text to its end, with the font's kerning. */
  width: (text: string) => number
  /** Each letter's outline in ems, y down, from the start of the baseline. */
  letters: (text: string) => CurvePart[][]
}

/** The faces in a font file: one, or all of a collection's. */
export function readSheetFonts(bytes: Uint8Array): SheetFont[] {
  const files = String.fromCharCode(...bytes.subarray(0, 4)) === 'ttcf' ? collection(bytes) : [bytes]
  return files.map((file) => {
    const format = fontFormat(file)
    if (format === 'woff2') throw Error('A WOFF2 file cannot be read. Choose the OTF, TTF or WOFF file.')
    if (!format) throw Error('This is not a font file.')
    try {
      return sheetFont(parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer))
    } catch {
      throw Error('This font file could not be read.')
    }
  })
}

/** Each face of a TTC as a file of its own: its table of contents before the whole collection. */
function collection(bytes: Uint8Array): Uint8Array[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return Array.from({ length: Math.min(view.getUint32(8), 64) }, (_, i) => {
    const start = view.getUint32(12 + 4 * i)
    const tables = view.getUint16(start + 4)
    const head = 12 + 16 * tables
    const file = new Uint8Array(head + bytes.length)
    file.set(bytes.subarray(start, start + head))
    file.set(bytes, head)
    const out = new DataView(file.buffer)
    for (let t = 0; t < tables; t++) out.setUint32(20 + 16 * t, view.getUint32(start + 20 + 16 * t) + head)
    return file
  })
}

/** opentype.js keeps names by platform; the Windows ones are the fullest. */
function nameOf(font: Font, key: string): string {
  const all = font.names as Record<string, Record<string, unknown> | undefined>
  for (const names of [all.windows, all.unicode, all.macintosh, all]) {
    const value = names?.[key] as Record<string, string> | undefined
    const name = value && (value.en ?? Object.values(value)[0])
    if (typeof name === 'string' && name) return name.trim()
  }
  return ''
}

function sheetFont(font: Font): SheetFont {
  const em = font.unitsPerEm
  const os2 = (font.tables.os2 ?? {}) as { usWeightClass?: number; usWidthClass?: number; fsSelection?: number }
  const post = (font.tables.post ?? {}) as { italicAngle?: number }
  const outlines = new Map<Glyph, CurvePart[]>()
  const outline = (glyph: Glyph) => {
    let parts = outlines.get(glyph)
    if (!parts) outlines.set(glyph, (parts = curves(glyph, em)))
    return parts
  }
  const set = (text: string) => {
    let x = 0
    let last: Glyph | undefined
    const placed = [...text].map((character) => {
      const glyph = font.charToGlyph(character)
      if (last) x += font.getKerningValue(last, glyph) / em
      const at = x
      x += (glyph.advanceWidth ?? 0) / em
      last = glyph
      return { glyph, at }
    })
    return { placed, width: x }
  }
  const fullName = nameOf(font, 'fullName') || nameOf(font, 'fontFamily')
  return {
    fullName,
    postScriptName: nameOf(font, 'postScriptName'),
    weight: os2.usWeightClass ?? 400,
    condensed: (os2.usWidthClass ?? 5) < 5,
    italic: !!post.italicAngle || !!((os2.fsSelection ?? 0) & 1),
    has: (text) => [...text].every((character) => character === ' ' || font.hasChar(character)),
    width: (text) => set(text).width,
    letters: (text) =>
      set(text).placed.flatMap(({ glyph, at }) => {
        const parts = outline(glyph)
        const along = ([x, y]: Point): Point => [x + at, y]
        return parts.length ? [parts.map((part) => moved(part, along))] : []
      }),
  }
}

const moved = ({ start, segments }: CurvePart, by: (point: Point) => Point): CurvePart => ({
  start: by(start),
  segments: segments.map(([a, b, c]): CubicSegment => [by(a), by(b), by(c)]),
})

function curves(glyph: Glyph, em: number): CurvePart[] {
  const parts: CurvePart[] = []
  const p = (x: number, y: number): Point => [x / em, -y / em]
  let at: Point = [0, 0]
  for (const c of glyph.path.commands) {
    if (c.type === 'Z') continue
    const end = p(c.x, c.y)
    const segments = parts.at(-1)?.segments
    if (c.type === 'M' || !segments) parts.push({ start: end, segments: [] })
    else if (c.type === 'C') segments.push([p(c.x1, c.y1), p(c.x2, c.y2), end])
    else if (c.type === 'Q') {
      const [mx, my] = p(c.x1, c.y1)
      const third = ([x, y]: Point): Point => [x + ((mx - x) * 2) / 3, y + ((my - y) * 2) / 3]
      segments.push([third(at), third(end), end])
    } else if (end[0] !== at[0] || end[1] !== at[1]) segments.push([at, end, end])
    at = end
  }
  return parts.filter(({ segments }) => segments.length)
}

/**
 * The text that has a face in `fonts` as shapes. The first font that has all of its letters draws it;
 * text that none has stays as it is. `searchable` keeps the words too, hidden, to find and copy in a PDF.
 */
export function outlineText(
  ops: readonly DrawOp[],
  fonts: readonly Readonly<Record<string, SheetFont | undefined>>[],
  { searchable = false } = {},
): DrawOp[] {
  return ops.flatMap((op): DrawOp[] => {
    if (op.op !== 'text' || !op.face || op.hidden) return [op]
    const { id } = op.face
    const font = fonts.map((set) => set[id]).find((candidate) => candidate?.has(op.text))
    if (!font) return [op]
    const a = ((op.angle ?? 0) * Math.PI) / 180
    const [cos, sin] = [Math.cos(a), Math.sin(a)]
    const back = op.align === 'center' ? 0.5 : op.align === 'right' ? 1 : 0
    const left = -back * font.width(op.text)
    const down = op.baseline === 'middle' ? SVG_MIDDLE_BASELINE_EM : 0
    const place = ([x, y]: Point): Point => {
      const [u, v] = [(x + left) * op.size, (y + down) * op.size]
      return [op.x + u * cos + v * sin, op.y - u * sin + v * cos]
    }
    // One shape a letter: letters set close may touch, and two in one shape would cut each other out.
    const letters = font.letters(op.text).map((parts) => parts.map((part) => moved(part, place)))
    const { halo } = op
    const shape = (parts: CurvePart[], more: Partial<Extract<DrawOp, { op: 'curves' }>>): DrawOp => ({
      op: 'curves',
      parts,
      closed: true,
      ...more,
    })
    return [
      ...(searchable ? [{ ...op, halo: undefined, hidden: true }] : []),
      ...(halo ? letters.map((parts) => shape(parts, { fill: halo.color, stroke: { ...halo, join: 'round' } })) : []),
      ...letters.map((parts) => shape(parts, { fill: op.color })),
    ]
  })
}
