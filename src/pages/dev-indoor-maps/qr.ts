/**
 * QR codes for web addresses: bytes, error correction level M (a code still reads with 15% of it hidden),
 * versions 1 to 20. After ISO/IEC 18004. No DOM.
 */

/** Error correction bytes in each block, and how many blocks, by version from 1. */
const CHECK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26]
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16]

/** The clear edge a reader needs, in modules. */
export const QUIET = 4

function times(a: number, b: number) {
  let product = 0
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d)
    product ^= ((b >>> bit) & 1) * a
  }
  return product
}
/** The Reed–Solomon remainder that goes after a block. */
export function checkBytes(data: readonly number[], count: number): number[] {
  const divisor = Array<number>(count).fill(0)
  divisor[count - 1] = 1
  let root = 1
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < count; j++) divisor[j] = times(divisor[j], root) ^ (divisor[j + 1] ?? 0)
    root = times(root, 2)
  }
  const rest = Array<number>(count).fill(0)
  for (const byte of data) {
    const factor = byte ^ rest.shift()!
    rest.push(0)
    divisor.forEach((d, i) => (rest[i] ^= times(d, factor)))
  }
  return rest
}

/** Modules that hold data, before and after error correction is taken out. */
function room(version: number) {
  let modules = (16 * version + 128) * version + 64
  if (version >= 2) {
    const marks = Math.floor(version / 7) + 2
    modules -= (25 * marks - 10) * marks - 55
    if (version >= 7) modules -= 36
  }
  return Math.floor(modules / 8)
}
const dataRoom = (version: number) => room(version) - CHECK[version - 1] * BLOCKS[version - 1]

/** Where the small alignment squares are, along each axis. */
export function alignments(version: number): number[] {
  if (version === 1) return []
  const count = Math.floor(version / 7) + 2
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2
  return [6, ...Array.from({ length: count - 1 }, (_, i) => version * 4 + 10 - (count - 2 - i) * step)]
}

export const masks: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

/** The data with its length in front, padded, and split into blocks that are checked and then interleaved. */
function codewords(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = []
  const put = (value: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }
  put(4, 4)
  put(bytes.length, version < 10 ? 8 : 16)
  for (const byte of bytes) put(byte, 8)
  const size = dataRoom(version)
  put(0, Math.min(4, size * 8 - bits.length))
  while (bits.length % 8) bits.push(0)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))
  for (let pad = 0xec; data.length < size; pad ^= 0xec ^ 0x11) data.push(pad)

  const [count, checks] = [BLOCKS[version - 1], CHECK[version - 1]]
  // Where they do not divide evenly the last blocks have one byte more.
  const short = Math.floor(size / count)
  const longer = count - (size % count)
  const blocks = Array.from({ length: count }, (_, i) => {
    const at = i * short + Math.max(0, i - longer)
    return data.slice(at, at + short + (i >= longer ? 1 : 0))
  })
  const mixed = (lists: number[][]) =>
    Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat()
  return [...mixed(blocks), ...mixed(blocks.map((block) => checkBytes(block, checks)))]
}

/** Modules by row, true where dark. */
export function qrCode(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text)
  const version = CHECK.findIndex((_, i) => dataRoom(i + 1) * 8 >= 4 + (i + 1 < 10 ? 8 : 16) + bytes.length * 8) + 1
  if (!version) throw Error('This is too long for a QR code.')
  const size = version * 4 + 17
  const grid = (): boolean[][] => Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const dark = grid()
  const fixed = grid()
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return
    dark[y][x] = on
    fixed[y][x] = true
  }
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ])
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy))
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4)
      }
  const marks = alignments(version)
  const last = marks.length - 1
  marks.forEach((cx, i) =>
    marks.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    }),
  )
  function format(mask: number) {
    // Level M is 00 in the two bits before the mask.
    let rest = mask
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537)
    const bits = ((mask << 10) | rest) ^ 0x5412
    const bit = (i: number) => ((bits >>> i) & 1) === 1
    for (let i = 0; i <= 5; i++) set(8, i, bit(i))
    set(8, 7, bit(6))
    set(8, 8, bit(7))
    set(7, 8, bit(8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i))
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i))
    set(8, size - 8, true)
  }
  format(0)
  if (version >= 7) {
    let rest = version
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25)
    const bits = (version << 12) | rest
    for (let i = 0; i < 18; i++) {
      const [a, b] = [size - 11 + (i % 3), Math.floor(i / 3)]
      set(a, b, ((bits >>> i) & 1) === 1)
      set(b, a, ((bits >>> i) & 1) === 1)
    }
  }
  const words = codewords(bytes, version)
  eachDataModule(size, fixed, (x, y, i) => {
    dark[y][x] = i < words.length * 8 && ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1
  })
  const flip = (mask: number) => {
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) if (!fixed[y][x] && masks[mask](x, y)) dark[y][x] = !dark[y][x]
  }
  let best = 0
  let least = Infinity
  masks.forEach((_, mask) => {
    format(mask)
    flip(mask)
    const score = penalty(dark)
    if (score < least) [best, least] = [mask, score]
    flip(mask)
  })
  format(best)
  flip(best)
  return dark
}

/** The modules left for data, in the order they are filled: pairs of columns from the right, up and then down. */
export function eachDataModule(
  size: number,
  fixed: readonly (readonly boolean[])[],
  visit: (x: number, y: number, i: number) => void,
) {
  let i = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let step = 0; step < size; step++)
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - step : step
        if (!fixed[y][x]) visit(x, y, i++)
      }
  }
}

/** How hard a pattern is to read: long runs, solid squares, false corners, and too much of one shade. */
function penalty(dark: readonly (readonly boolean[])[]) {
  const size = dark.length
  let score = 0
  const corner = [true, false, true, true, true, false, true]
  for (const at of [(i: number, j: number) => dark[i][j], (i: number, j: number) => dark[j][i]])
    for (let i = 0; i < size; i++) {
      let run = 0
      for (let j = 0; j < size; j++) {
        run = j && at(i, j) === at(i, j - 1) ? run + 1 : 1
        if (run === 5) score += 3
        else if (run > 5) score++
        // Outside the code counts as light.
        if (corner.every((on, k) => j + k < size && at(i, j + k) === on)) {
          const light = (from: number) =>
            [0, 1, 2, 3].every((k) => from + k < 0 || from + k >= size || !at(i, from + k))
          if (light(j - 4) || light(j + 7)) score += 40
        }
      }
    }
  let count = 0
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (dark[y][x]) count++
      if (x && y && dark[y][x] === dark[y - 1][x] && dark[y][x] === dark[y][x - 1] && dark[y][x] === dark[y - 1][x - 1])
        score += 3
    }
  return score + 10 * Math.floor(Math.abs(count * 20 - size * size * 10) / (size * size))
}

/** The dark modules as one SVG path, each run of a row a rectangle. Its units are modules, the quiet edge included. */
export function qrPath(code: readonly (readonly boolean[])[]): string {
  return code
    .flatMap((row, y) => {
      const runs: string[] = []
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue
        const from = x
        while (row[x + 1]) x++
        runs.push(`M${from + QUIET} ${y + QUIET}h${x + 1 - from}v1h${from - x - 1}z`)
      }
      return runs
    })
    .join('')
}
