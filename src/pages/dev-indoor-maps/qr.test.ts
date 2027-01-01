import { describe, expect, it } from 'vitest'
import { alignments, checkBytes, eachDataModule, masks, qrCode, qrPath, QUIET } from './qr'

/** Reads a code back from its modules alone, as a phone does once it has found the corners. */
function read(code: boolean[][]) {
  const size = code.length
  const version = (size - 17) / 4
  const bitsAt = (cells: [number, number][]) => cells.reduce((n, [x, y], i) => n | (Number(code[y][x]) << i), 0)
  const beside = bitsAt([
    ...Array.from({ length: 6 }, (_, i): [number, number] => [8, i]),
    [8, 7],
    [8, 8],
    [7, 8],
    ...Array.from({ length: 6 }, (_, i): [number, number] => [5 - i, 8]),
  ])
  const split = bitsAt([
    ...Array.from({ length: 8 }, (_, i): [number, number] => [size - 1 - i, 8]),
    ...Array.from({ length: 7 }, (_, i): [number, number] => [8, size - 7 + i]),
  ])
  const format = beside ^ 0x5412
  const mask = (format >>> 10) & 7
  const marks = alignments(version)
  const fixed = code.map((row, y) =>
    row.map(
      (_, x) =>
        x === 6 ||
        y === 6 ||
        (x < 9 && y < 9) ||
        (x < 9 && y >= size - 8) ||
        (x >= size - 8 && y < 9) ||
        (version >= 7 && ((x < 6 && y >= size - 11) || (y < 6 && x >= size - 11))) ||
        marks.some((cx) =>
          marks.some(
            (cy) =>
              Math.abs(cx - x) <= 2 &&
              Math.abs(cy - y) <= 2 &&
              !(cx === 6 && (cy === 6 || cy === size - 7)) &&
              !(cy === 6 && cx === size - 7),
          ),
        ),
    ),
  )
  const bits: number[] = []
  eachDataModule(size, fixed, (x, y) => bits.push(Number(code[y][x] !== masks[mask](x, y))))
  const words = Array.from({ length: bits.length >>> 3 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2))
  return { version, level: format >>> 13, same: beside === split, mask, words }
}
/** Takes interleaved blocks apart, checks them and reads the text. */
function message(words: number[], version: number, count: number, checks: number) {
  const size = words.length - count * checks
  const blocks = Array.from({ length: count }, (): number[] => [])
  const short = Math.floor(size / count)
  words.slice(0, size).forEach((word, i) => {
    const row = Math.floor(i / count)
    blocks[row < short ? i % count : count - (size % count) + (i - short * count)].push(word)
  })
  blocks.forEach((block, i) =>
    expect(checkBytes(block, checks)).toEqual(
      Array.from({ length: checks }, (_, row) => words[size + row * count + i]),
    ),
  )
  const bits = blocks
    .flat()
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join('')
  const [mode, wide] = [bits.slice(0, 4), version < 10 ? 8 : 16]
  const length = parseInt(bits.slice(4, 4 + wide), 2)
  const bytes = Uint8Array.from({ length }, (_, i) => parseInt(bits.slice(4 + wide + i * 8, 12 + wide + i * 8), 2))
  return { mode, text: new TextDecoder().decode(bytes) }
}

describe('QR codes', () => {
  it('adds the published check bytes', () => {
    const hello = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]
    expect(checkBytes(hello, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23])
  })
  it('puts the alignment squares where the standard does', () => {
    expect([1, 2, 7, 14, 20].map(alignments)).toEqual([[], [6, 18], [6, 22, 38], [6, 26, 46, 66], [6, 34, 62, 90]])
  })
  it.each([
    ['https://a.ca/', 1, 1, 10],
    ['https://pgmaps.example/dev/indoor-maps?from=06-350', 4, 2, 18],
    ['https://pgmaps.example/?name=' + 'Théâtre '.repeat(9), 7, 4, 18],
    ['https://pgmaps.example/?q=' + 'x'.repeat(170), 10, 5, 26],
  ])('reads %s back', (text, version, blocks, checks) => {
    const found = read(qrCode(text))
    expect(found).toMatchObject({ version, level: 0, same: true })
    expect(message(found.words, version, blocks, checks)).toEqual({ mode: '0100', text })
  })
  it('refuses what does not fit', () => {
    expect(() => qrCode('x'.repeat(700))).toThrow(/too long/)
  })
  it('draws every dark module and nothing else', () => {
    const code = qrCode('https://a.ca/')
    const drawn = [...qrPath(code).matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)].flatMap(([, x, y, w]) =>
      Array.from({ length: Number(w) }, (_, i) => Number(x) + i - QUIET + ',' + (Number(y) - QUIET)),
    )
    expect(drawn).toEqual(code.flatMap((row, y) => row.flatMap((on, x) => (on ? [x + ',' + y] : []))))
  })
})
