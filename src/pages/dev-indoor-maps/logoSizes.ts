/**
 * A logo's pictures at each size it is shown, and what may be in one. The page, the campus editor, the local server that
 * saves them and the tests all use it, so it imports nothing.
 *
 * `logos/<name>` is the whole logo, `-mark` the one for lists and `-map` the one for the map. Without its own, the map
 * takes the lists' and the lists the whole. `logos/sizes.json` says how each was made, for the editor to go on from.
 */

export const logoSizes = ['page', 'lists', 'map'] as const
export type LogoSize = (typeof logoSizes)[number]
export const sizeEnding: Record<LogoSize, string> = { page: '', lists: '-mark', map: '-map' }
/** Where a size without its own picture takes one from. */
export const sizeBefore: Record<LogoSize, LogoSize | undefined> = { page: undefined, lists: 'page', map: 'lists' }

export const pictureTypes = ['svg', 'webp', 'png'] as const
export type PictureType = (typeof pictureTypes)[number]
/** `data` is the text of an SVG, and base64 otherwise. */
export type Picture = { type: PictureType; data: string }

/** Left, top, width and height, in the whole logo's own units. */
export type Box = readonly [x: number, y: number, width: number, height: number]
/**
 * How a small size is made. `auto` finds the logo's symbol, `crop` is an area someone chose and `own` is another
 * picture. An `auto` without a box shows the whole logo.
 */
export type SizeMade = { how: 'auto'; box?: Box } | { how: 'crop'; box: Box } | { how: 'own' }
export type SmallSize = Exclude<LogoSize, 'page'>
export const smallSizes = ['lists', 'map'] as const satisfies readonly SmallSize[]
export type LogoRecord = Partial<Record<SmallSize, SizeMade>>
export type LogoRecords = Readonly<Record<string, LogoRecord>>

export const isLogoName = (name: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && !/-(mark|map)$/.test(name)

/** The largest a picture may be, in characters of its file or of its base64. */
export const PICTURE_LIMIT = 400_000

const isBox = (value: unknown): value is Box =>
  Array.isArray(value) && value.length === 4 && value.every(Number.isFinite) && value[2] > 0 && value[3] > 0

/** Reads `logos/sizes.json`. Anything it does not know is an error, as the editor would lose it. */
export function readRecords(value: unknown): LogoRecords {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('The logo sizes are not a list by name.')
  for (const [name, record] of Object.entries(value)) {
    if (!isLogoName(name)) throw Error(`"${name}" cannot be a logo's name.`)
    if (!record || typeof record !== 'object') throw Error(`The sizes of ${name} are missing.`)
    for (const [size, made] of Object.entries(record as object)) {
      const { how, box, ...rest } = (made ?? {}) as { how?: unknown; box?: unknown }
      const fits =
        how === 'own'
          ? box === undefined
          : how === 'crop'
            ? isBox(box)
            : how === 'auto' && (box === undefined || isBox(box))
      if (!(smallSizes as readonly string[]).includes(size) || !fits || Object.keys(rest).length)
        throw Error(`The size "${size}" of ${name} could not be read.`)
    }
  }
  return value as LogoRecords
}
const sorted = <T>(all: Readonly<Record<string, T>>) =>
  Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1)))
/** The file as it is saved: a logo a line, by name. */
export function formatRecords(records: LogoRecords): string {
  const lines = Object.entries(sorted(records))
    .filter(([, record]) => Object.keys(record).length)
    .map(([name, record]) => `  ${JSON.stringify(name)}: ${JSON.stringify(record)}`)
  return lines.length ? '{\n' + lines.join(',\n') + '\n}\n' : '{}\n'
}
export const formatSources = (sources: Readonly<Record<string, string>>) =>
  JSON.stringify(sorted(sources), null, 2) + '\n'

/**
 * Why an SVG may not go in, or nothing. It is only ever shown as a picture, where a browser runs nothing in it. The
 * file also has an address of its own on the site, where it would.
 */
export function svgProblem(text: string): string | undefined {
  if (!/<svg[\s>]/i.test(text)) return 'It is not an SVG picture.'
  if (/<!(DOCTYPE|ENTITY)|<\?xml-stylesheet/i.test(text)) return 'It has a part that is not a drawing.'
  if (/<\s*(\w+:)?(script|foreignObject|iframe|object|embed|audio|video|handler|listener|animate|set)\b/i.test(text))
    return 'It holds a program or a web page, not only a drawing.'
  if (/[\s"'/]on[a-z]+\s*=/i.test(text)) return 'It holds a program, not only a drawing.'
  if (/javascript:|@import|expression\(/i.test(text)) return 'It holds a program or loads another file.'
  // Its own parts, and pictures inside the file, are fine.
  for (const [, , address] of text.matchAll(/(?:href|src)\s*=\s*(["'])\s*(.*?)\1/gis))
    if (!/^(#|data:image\/(png|jpeg|webp);)/i.test(address))
      return 'It loads another file, which would be missing here.'
  for (const [, address] of text.matchAll(/url\(\s*["']?\s*([^)"'\s]*)/gi))
    if (!address.startsWith('#')) return 'It loads another file, which would be missing here.'
  if (!svgBox(text)) return 'It does not say how large it is.'
  return undefined
}

/** Why a picture may not go in, or nothing. */
export function pictureProblem(value: unknown): string | undefined {
  const { type, data } = (value ?? {}) as Partial<Picture>
  if (!type || !pictureTypes.includes(type) || typeof data !== 'string' || !data) return 'It is not a picture.'
  if (data.length > PICTURE_LIMIT) return `It is over ${PICTURE_LIMIT / 1000} kB.`
  if (type === 'svg') return svgProblem(data)
  // The first bytes say what a file really is.
  const starts = type === 'png' ? /^iVBORw0KGgo/ : /^UklGR/
  return starts.test(data) && /^[A-Za-z0-9+/]+={0,2}$/.test(data) ? undefined : 'It is not a ' + type + ' picture.'
}

const root = /<svg\b[^>]*>/i
const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, 's').exec(tag)?.[2] ?? undefined
/** What an SVG shows, in its own units. */
export function svgBox(text: string): Box | undefined {
  const tag = root.exec(text)?.[0]
  if (!tag) return undefined
  const view = attribute(tag, 'viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  if (view) return isBox(view) ? view : undefined
  // Without a view box, its size is in pixels. A share of the page is no size.
  const [width, height] = ['width', 'height'].map((name) =>
    Number(/^\s*([\d.]+)\s*(px)?\s*$/.exec(attribute(tag, name) ?? '')?.[1]),
  )
  return width > 0 && height > 0 ? [0, 0, width, height] : undefined
}
const number = (value: number) => Number(value.toFixed(2))
export const roundBox = (box: Box): Box => box.map(number) as unknown as Box

/** The same drawing, showing only `box`. */
export function cropSvg(text: string, box: Box): string {
  return text.replace(root, (tag) => {
    const bare = ['viewBox', 'width', 'height', 'preserveAspectRatio'].reduce(
      (now, name) => now.replace(new RegExp(`\\s${name}\\s*=\\s*(["']).*?\\1`, 's'), ''),
      tag,
    )
    return bare.replace(/^<svg/i, `<svg viewBox="${roundBox(box).join(' ')}"`)
  })
}

/** Where something is drawn, row by row. White counts as nothing, as logos are shown on white. */
export type Ink = { width: number; height: number; drawn: Uint8Array }
type Cells = { left: number; top: number; right: number; bottom: number }

function trimmed({ width, drawn }: Ink, { left, top, right, bottom }: Cells): Cells | undefined {
  const own = { left: right, top: bottom, right: left, bottom: top }
  for (let y = top; y < bottom; y++)
    for (let x = left; x < right; x++)
      if (drawn[y * width + x]) {
        own.left = Math.min(own.left, x)
        own.right = Math.max(own.right, x + 1)
        own.top = Math.min(own.top, y)
        own.bottom = Math.max(own.bottom, y + 1)
      }
  return own.right > own.left ? own : undefined
}
/** The pieces a logo falls into where nothing is drawn right across it. */
function pieces(ink: Ink, cells: Cells, across: boolean, gap: number): Cells[] {
  const [from, to] = across ? [cells.left, cells.right] : [cells.top, cells.bottom]
  const [low, high] = across ? [cells.top, cells.bottom] : [cells.left, cells.right]
  const full = (at: number) => {
    for (let n = low; n < high; n++) if (ink.drawn[across ? n * ink.width + at : at * ink.width + n]) return true
    return false
  }
  const found: Cells[] = []
  let start = -1
  let last = -1
  const close = () => {
    const own = across ? { ...cells, left: start, right: last + 1 } : { ...cells, top: start, bottom: last + 1 }
    const cut = trimmed(ink, own)
    if (cut) found.push(cut)
  }
  for (let at = from; at < to; at++) {
    if (!full(at)) continue
    if (start >= 0 && at - last > gap) {
      close()
      start = -1
    }
    if (start < 0) start = at
    last = at
  }
  if (start >= 0) close()
  return found
}

/**
 * The part of a logo to show where it is small, as shares of its width and height: its symbol without the words, as
 * the ones made by hand have it. Nothing when the whole logo does as well.
 *
 * Words are wide and low, or many small pieces; a symbol is about as wide as high and the largest thing of that shape.
 */
export function symbolIn(ink: Ink): Box | undefined {
  const { width, height } = ink
  const whole = trimmed(ink, { left: 0, top: 0, right: width, bottom: height })
  if (!whole) return undefined
  const size = ({ left, top, right, bottom }: Cells) => [right - left, bottom - top]
  const square = (cells: Cells) => {
    const [w, h] = size(cells)
    return Math.min(w, h) / Math.max(w, h)
  }
  // Lines of words one under another can be as wide as high.
  const words = (cells: Cells) => {
    const lines = pieces(ink, cells, false, 1)
    return lines.length > 1 && lines.every((line) => size(line)[1] < size(cells)[1] * 0.6)
  }
  // How large it can be drawn in a square, against the whole logo. Shape counts, so a word never wins over a symbol.
  const reach = (cells: Cells) =>
    square(cells) * Math.sqrt(Math.min(...size(cells)) / Math.max(...size(whole))) * (words(cells) ? 0.6 : 1)
  let best = whole
  const look = (cells: Cells, deep: number) => {
    const [w, h] = size(cells)
    for (const across of w >= h ? [true, false] : [false, true]) {
      // Letters stand closer than a symbol does to its words. Lines may be close to what is over them.
      const found = pieces(ink, cells, across, Math.max(1, Math.min(w, h) * (across ? 0.035 : 0.01)))
      // A symbol stands at an end. One between others is a letter or a word.
      for (const piece of new Set([found[0], found[found.length - 1]])) {
        if (
          piece.left === cells.left &&
          piece.right === cells.right &&
          piece.top === cells.top &&
          piece.bottom === cells.bottom
        )
          continue
        // A dot or a letter is no symbol of the whole.
        if (Math.max(...size(piece)) < Math.min(...size(whole)) * 0.45) continue
        if (reach(piece) > reach(best) * 1.08) best = piece
        if (deep) look(piece, deep - 1)
      }
    }
  }
  look(whole, 2)
  if (best === whole) return undefined
  // A little room round it, as far as nothing else is drawn there.
  const room = Math.round(Math.max(...size(best)) * 0.04)
  const free = (cells: Cells) => !trimmed(ink, cells)
  const { left, top, right, bottom } = best
  const grow = (strip: (n: number) => Cells) => {
    let n = 0
    while (n < room && free(strip(n + 1))) n++
    return n
  }
  const l = grow((n) => ({ left: Math.max(0, left - n), right: left, top, bottom }))
  const r = grow((n) => ({ left: right, right: Math.min(width, right + n), top, bottom }))
  const t = grow((n) => ({ left, right, top: Math.max(0, top - n), bottom: top }))
  const b = grow((n) => ({ left, right, top: bottom, bottom: Math.min(height, bottom + n) }))
  return [(left - l) / width, (top - t) / height, (right - left + l + r) / width, (bottom - top + t + b) / height]
}
