import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DrawOp } from './drawOps'
import { sheetSvg } from './renderSvg'
import { outlineText, readSheetFonts } from './sheetFont'

const file = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../pages/dev-indoor-maps/fonts/${name}.woff`, import.meta.url)))
const face = { id: 'bold', families: ['Own Bold', 'Arial'], weight: 700 }
const words: Extract<DrawOp, { op: 'text' }> = {
  op: 'text',
  x: 100,
  y: 50,
  text: 'Agora',
  size: 10,
  color: '#111111',
  face,
}

/** Every point of the shapes. */
const pointsOf = (ops: readonly DrawOp[]) =>
  ops.flatMap((op) =>
    op.op === 'curves' ? op.parts.flatMap(({ start, segments }) => [start, ...segments.flat()]) : [],
  )
const spanOf = (ops: readonly DrawOp[], axis: 0 | 1) => {
  const all = pointsOf(ops).map((p) => p[axis])
  return [Math.min(...all), Math.max(...all)]
}

/** A TTC: where each font starts, then the fonts with their tables' places counted from its own start. */
function collectionOf(fonts: Uint8Array[]): Uint8Array {
  let at = 12 + 4 * fonts.length
  const out = new Uint8Array(at + fonts.reduce((sum, font) => sum + font.length + 4, 0))
  const view = new DataView(out.buffer)
  out.set(new TextEncoder().encode('ttcf'))
  view.setUint32(4, 0x10000)
  view.setUint32(8, fonts.length)
  fonts.forEach((font, i) => {
    out.set(font, at)
    view.setUint32(12 + 4 * i, at)
    for (let t = 0; t < view.getUint16(at + 4); t++) {
      const place = at + 20 + 16 * t
      view.setUint32(place, view.getUint32(place) + at)
    }
    at += font.length + (-font.length & 3)
  })
  return out
}

describe('fonts for a sheet', () => {
  const [bold] = readSheetFonts(file('bold'))
  const [condensed] = readSheetFonts(file('condensed-bold'))

  it('says which face a file is', () => {
    expect(bold).toMatchObject({ fullName: 'Campus Sheet Bold', weight: 700, italic: false, condensed: false })
    expect(readSheetFonts(file('light-italic'))[0]).toMatchObject({ weight: 300, italic: true })
    expect(condensed.condensed).toBe(true)
    expect(condensed.width('Parking Lot')).toBeLessThan(bold.width('Parking Lot') * 0.9)
  })

  it('refuses what is not a font', () => {
    expect(() => readSheetFonts(new TextEncoder().encode('%PDF-1.7 and more'))).toThrow('This is not a font file.')
    expect(() => readSheetFonts(new Uint8Array(3))).toThrow('This is not a font file.')
    expect(() => readSheetFonts(file('bold').slice(0, 600))).toThrow('This font file could not be read.')
  })

  it('reads every face of a collection', () => {
    const fonts = ['Regular', 'BoldItalic'].map(
      (name) =>
        new Uint8Array(readFileSync(resolve(process.cwd(), `node_modules/document-kit/fonts/Arimo-${name}.ttf`))),
    )
    const faces = readSheetFonts(collectionOf(fonts))
    expect(faces.map(({ fullName }) => fullName)).toEqual(['Arimo Regular', 'Arimo Bold Italic'])
    expect(faces.map(({ weight, italic }) => [weight, italic])).toEqual([
      [400, false],
      [700, true],
    ])
  })

  it('places text by the widths of its own font', () => {
    const wide = bold.width('Agora') * 10
    const [left, right] = spanOf(outlineText([words], [{ bold }]), 0)
    expect(left).toBeCloseTo(100, 0)
    expect(right).toBeCloseTo(100 + wide, 0)
    const [, end] = spanOf(outlineText([{ ...words, align: 'right' }], [{ bold }]), 0)
    expect(end).toBeCloseTo(100, 0)
    // Turned a quarter: it runs up the page.
    const [top] = spanOf(outlineText([{ ...words, angle: 90 }], [{ bold }]), 1)
    expect(top).toBeCloseTo(50 - wide, 0)
  })

  it('takes the first font that has the letters, and leaves the rest as text', () => {
    const drawn = outlineText([words], [{ bold: condensed }, { bold }])
    const [, right] = spanOf(drawn, 0)
    expect(right).toBeCloseTo(100 + condensed.width('Agora') * 10, 0)
    const strange = { ...words, text: '漢字' }
    expect(outlineText([strange], [{ bold }])).toEqual([strange])
    const plain = { ...words, face: undefined }
    expect(outlineText([plain], [{ bold }])).toEqual([plain])
  })

  it('keeps the words to search for, and leaves them out of a picture', () => {
    const drawn = outlineText([words], [{ bold }], { searchable: true })
    expect(drawn[0]).toMatchObject({ op: 'text', text: 'Agora', hidden: true })
    expect(sheetSvg(drawn, 200, 100)).not.toContain('Agora')
    expect(sheetSvg([words], 200, 100)).toContain('Own Bold')
  })
})
