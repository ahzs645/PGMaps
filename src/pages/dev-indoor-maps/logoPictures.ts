import { cropSvg, pictureProblem, roundBox, svgBox, symbolIn, type Box, type Picture } from './logoSizes'

// What the logo editor does with pictures in the browser. `logoSizes.ts` has the rules.

const urls = new WeakMap<Picture, string>()
/** A picture as an address. The same picture keeps the same one. */
export function pictureUrl(picture: Picture): string {
  let url = urls.get(picture)
  if (!url) {
    url =
      picture.type === 'svg'
        ? 'data:image/svg+xml,' + encodeURIComponent(picture.data)
        : `data:image/${picture.type};base64,${picture.data}`
    urls.set(picture, url)
  }
  return url
}

async function drawn(picture: Picture) {
  const image = new Image()
  image.src = pictureUrl(picture)
  await image.decode()
  return image
}
/** What a picture shows, in its own units. */
export async function pictureBox(picture: Picture): Promise<Box> {
  if (picture.type === 'svg') {
    const box = svgBox(picture.data)
    if (!box) throw Error('It does not say how large it is.')
    return box
  }
  const { naturalWidth, naturalHeight } = await drawn(picture)
  return [0, 0, naturalWidth, naturalHeight]
}

function sheet(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return { canvas, context: canvas.getContext('2d', { willReadFrequently: true })! }
}
/** Enough to tell a symbol from its words. */
const LOOK = 256
/** The area Automatic shows of a logo, or nothing for all of it. */
export async function findSymbol(picture: Picture): Promise<Box | undefined> {
  const [left, top, wide, high] = await pictureBox(picture)
  const scale = LOOK / Math.max(wide, high)
  const { canvas, context } = sheet(wide * scale, high * scale)
  const { width, height } = canvas
  context.fillStyle = 'white'
  context.fillRect(0, 0, width, height)
  context.drawImage(await drawn(picture), 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  const marked = Uint8Array.from({ length: width * height }, (_, i) =>
    Number(Math.min(data[4 * i], data[4 * i + 1], data[4 * i + 2]) < 235),
  )
  const found = symbolIn({ width, height, drawn: marked })
  return found && roundBox([left + found[0] * wide, top + found[1] * high, found[2] * wide, found[3] * high])
}

async function pack(canvas: HTMLCanvasElement): Promise<Picture> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.92))
  // A browser that cannot write WebP gives a PNG.
  if (!blob) throw Error('This browser could not save the picture.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { type: blob.type === 'image/webp' ? 'webp' : 'png', data: btoa(text) }
}
/** The longest side of a small size, sharp on a dense screen. */
const SMALL = 256
/** A picture of one area of another. An SVG stays a drawing. */
export async function cropPicture(picture: Picture, box: Box): Promise<Picture> {
  if (picture.type === 'svg') return { type: 'svg', data: cropSvg(picture.data, box) }
  const [x, y, width, height] = box
  const scale = Math.min(1, SMALL / Math.max(width, height))
  const { canvas, context } = sheet(width * scale, height * scale)
  context.imageSmoothingQuality = 'high'
  context.setTransform(scale, 0, 0, scale, -x * scale, -y * scale)
  context.drawImage(await drawn(picture), 0, 0)
  return pack(canvas)
}

/** The longest side a photo or a scan is kept at. */
const LARGE = 1024
export const PICTURE_FILES = '.svg,.png,.jpg,.jpeg,.webp,image/svg+xml,image/png,image/jpeg,image/webp'
/** A picture someone chose, ready to keep, and what they should know about it. One that cannot go in throws. */
export async function readPicture(file: File): Promise<{ picture: Picture; note?: string }> {
  const vector = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml'
  if (vector) {
    const { text, words, taken } = cleanSvg(await file.text())
    const picture: Picture = { type: 'svg', data: text }
    const problem = pictureProblem(picture)
    if (problem) throw Error(file.name + ': ' + problem)
    await drawn(picture).catch(() => {
      throw Error(file.name + ' could not be drawn.')
    })
    const note = [
      words &&
        'Its words are typed text, so they may look different on other computers. Save it with the text as outlines.',
      taken && 'A part of it that is not a drawing was left out.',
    ].filter(Boolean)
    return { picture, note: note.join(' ') || undefined }
  }
  const image = await createImageBitmap(file).catch(() => {
    throw Error(file.name + ' is not a picture this browser can open. Use SVG, PNG, JPEG or WebP.')
  })
  const scale = Math.min(1, LARGE / Math.max(image.width, image.height))
  const { canvas, context } = sheet(image.width * scale, image.height * scale)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const picture = await pack(canvas)
  const problem = pictureProblem(picture)
  if (problem) throw Error(file.name + ': ' + problem)
  return {
    picture,
    note:
      Math.max(canvas.width, canvas.height) < 200 ? 'It is small and may look blurred. An SVG stays sharp.' : undefined,
  }
}

/** An SVG without what a drawing program or a web page adds to it: programs, notes and links to other files. */
function cleanSvg(text: string) {
  const page = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = page.documentElement
  if (root.localName !== 'svg' || page.querySelector('parsererror')) return { text, words: false, taken: false }
  let taken = false
  for (const node of root.querySelectorAll('*')) {
    if (/^(script|foreignObject|iframe|object|embed|audio|video|handler|listener)$/.test(node.localName)) {
      node.remove()
      taken = true
    } else if (/^(animate\w*|set|metadata|namedview)$/.test(node.localName)) node.remove()
  }
  for (const node of [root, ...root.querySelectorAll('*')])
    for (const { name, value } of [...node.attributes]) {
      const other = /(^|:)href$|^src$/i.test(name) && !/^\s*(#|data:image\/(png|jpeg|webp);)/i.test(value)
      if (!/^on/i.test(name) && !other) continue
      node.removeAttribute(name)
      taken = true
    }
  // The root alone, so a declaration or a document type before it stays behind.
  const out = new XMLSerializer().serializeToString(root).replace(/<!--[\s\S]*?-->/g, '')
  return { text: out.trim() + '\n', words: !!root.querySelector('text'), taken }
}
