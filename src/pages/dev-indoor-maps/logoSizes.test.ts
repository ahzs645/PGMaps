import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { carriedBox, moveBox, resizeBox, squareBox, stretchBox } from './logoCrop'
import {
  cropSvg,
  formatRecords,
  formatSources,
  pictureProblem,
  readRecords,
  sizeEnding,
  smallSizes,
  svgBox,
  symbolIn,
  type Box,
  type Ink,
} from './logoSizes'

const folder = new URL('./logos/', import.meta.url)
const files = readdirSync(folder).filter((name) => /\.(svg|webp|png)$/.test(name))
const text = (name: string) => readFileSync(new URL(name, folder), 'utf8')

describe('the project’s logos', () => {
  const names = new Set(files.map((name) => name.replace(/\.\w+$/, '')))
  it('has one picture for a size, of a kind that may go in', () => {
    expect(files).toHaveLength(names.size)
    for (const file of files) {
      const type = file.split('.').pop()!
      const data = readFileSync(new URL(file, folder)).toString(type === 'svg' ? 'utf8' : 'base64')
      expect(pictureProblem({ type, data }), file).toBeUndefined()
    }
  })
  it('has the whole of every small one, and where it came from', () => {
    const sources = JSON.parse(text('sources.json'))
    for (const name of names) {
      const whole = name.replace(/-(mark|map)$/, '')
      expect(names, name).toContain(whole)
      expect(sources, name).toHaveProperty([whole])
    }
    expect(formatSources(sources)).toBe(text('sources.json'))
  })
  it('says how a size is made only where there is a picture for it', () => {
    const records = readRecords(JSON.parse(text('sizes.json')))
    expect(formatRecords(records)).toBe(text('sizes.json'))
    for (const [name, record] of Object.entries(records)) {
      expect(names).toContain(name)
      for (const size of smallSizes)
        if (record[size]?.how !== undefined) expect(names, name).toContain(name + sizeEnding[size])
    }
  })
})

describe('what a picture may be', () => {
  const svg = (inside: string, root = 'viewBox="0 0 10 10"') => ({
    type: 'svg',
    data: `<svg xmlns="http://www.w3.org/2000/svg" ${root}>${inside}</svg>`,
  })
  it('takes a drawing', () => {
    expect(pictureProblem(svg('<path d="M0 0h9"/>'))).toBeUndefined()
    expect(pictureProblem(svg('<use href="#a"/><rect fill="url(#b)"/>', 'width="9" height="8px"'))).toBeUndefined()
  })
  it('refuses a program, another file and a picture of no size', () => {
    for (const inside of [
      '<script>1</script>',
      '<svg:script/>',
      '<rect onclick="a()"/>',
      '<rect\nonload = "a()"/>',
      '<foreignObject/>',
      '<a href="javascript:a()"/>',
      '<image href="https://example.com/a.png"/>',
      '<image xlink:href="data:image/svg+xml;base64,AAAA"/>',
      '<style>@import "a.css"</style>',
      '<rect fill="url(https://example.com/a)"/>',
      '<set attributeName="href" to="a"/>',
    ])
      expect(pictureProblem(svg(inside)), inside).toBeTruthy()
    expect(pictureProblem(svg('', 'width="100%"'))).toMatch(/how large/)
    expect(pictureProblem({ type: 'png', data: 'UklGRgAA' })).toMatch(/not a png/)
    expect(pictureProblem({ type: 'webp', data: 'UklGR' + 'A'.repeat(400_000) })).toMatch(/400 kB/)
    expect(pictureProblem({ type: 'gif', data: 'AAAA' })).toBeTruthy()
  })
})

describe('a part of a logo', () => {
  it('keeps the drawing and shows only the box', () => {
    const drawing = '<svg width="40" height="20" fill="red" preserveAspectRatio="none"><path d="M0 0"/></svg>'
    const cut = cropSvg(drawing, [1.234, 2, 10, 10])
    expect(cut).toBe('<svg viewBox="1.23 2 10 10" fill="red"><path d="M0 0"/></svg>')
    expect(svgBox(cut)).toEqual([1.23, 2, 10, 10])
  })
  const view: Box = [-10, -10, 120, 70]
  it('stays in view while it is moved and stretched', () => {
    expect(moveBox([0, 0, 40, 40], [500, -500], view)).toEqual([70, -10, 40, 40])
    expect(stretchBox([0, 0, 40, 40], 'se', [10, -10], false, view)).toEqual([0, 0, 50, 30])
    expect(stretchBox([0, 0, 40, 40], 'nw', [-500, 0], true, view)).toEqual([-10, -10, 50, 50])
    // It never turns inside out.
    expect(stretchBox([0, 0, 40, 40], 'nw', [90, 90], false, view)).toEqual([32.8, 32.8, 7.2, 7.2])
    expect(resizeBox([0, 0, 40, 20], 100, view)).toEqual([-10, -10, 120, 60])
    expect(squareBox([0, 0, 40, 20], view)).toEqual([0, -10, 40, 40])
  })
  it('is the same share of a new picture', () => {
    expect(carriedBox([25, 10, 50, 10], [0, 0, 100, 40], [5, 5, 200, 80])).toEqual([55, 25, 100, 20])
  })
})

describe('finding the symbol', () => {
  /** Boxes that are drawn in, on a sheet of 100 by 40. */
  const sheet = (...drawn: [x: number, y: number, width: number, height: number][]): Ink => {
    const ink = { width: 100, height: 40, drawn: new Uint8Array(4000) }
    for (const [x, y, w, h] of drawn) for (let j = y; j < y + h; j++) ink.drawn.fill(1, j * 100 + x, j * 100 + x + w)
    return ink
  }
  it('takes a symbol beside its words, with room only where nothing else is', () => {
    expect(symbolIn(sheet([5, 5, 30, 30], [45, 15, 50, 8]))).toEqual([0.04, 0.1, 0.32, 0.8])
  })
  it('leaves lines of words, and a logo that is one piece', () => {
    const words = symbolIn(sheet([0, 0, 40, 9], [0, 14, 40, 9], [0, 28, 40, 9], [60, 2, 34, 34]))
    expect(words![0]).toBeGreaterThan(0.5)
    expect(symbolIn(sheet([0, 0, 100, 40]))).toBeUndefined()
    expect(symbolIn(sheet())).toBeUndefined()
  })
})
