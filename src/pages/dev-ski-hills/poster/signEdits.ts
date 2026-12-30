/** Print-only additions. The coordinates are pixels on one sign, never geographic features of the hill. */
import type { UploadedLogo } from '@/branding/model'
import { LIFT_COLOR, RATINGS, ratingColor, type Rating } from '../skiHill'
import { KEY_BORDER, SIGN_SIDE, TITLE_MARGIN } from './messages'
import { sketch, type Ink } from './paint'
import { Pen, type Box, type Point } from './pen'
import { signLabel, writeSketch } from './sheet'
import { PLACES, placeSymbol, serviceCallout, SERVICES, type PlaceKind, type Service } from './signSymbols'
import type { Poster } from './usePoster'

export const TRAILS = [
  ...RATINGS.map(({ id, label }) => ({ value: id, label })),
  { value: 'unrated', label: 'Not rated' },
  { value: 'proposed', label: 'Future development' },
] as const

export type TrailKind = Rating | 'proposed' | 'unrated'
export type SignMark =
  | { type: 'place'; kind: PlaceKind; label: string; at: Point }
  | { type: 'callout'; label: string; at: Point; centre: Point; services: Service[] }
  | { type: 'trail'; kind: TrailKind; label: string; path: Point[] }
export interface SignEdits {
  logo: UploadedLogo | null
  marks: SignMark[]
}

export function markName(mark: SignMark) {
  if (mark.type === 'trail' && mark.kind === 'proposed')
    return mark.label ? `Proposed · ${mark.label}` : 'Future development'
  if (mark.type === 'place') return mark.label || PLACES.find((item) => item.value === mark.kind)!.label
  return mark.label
}

function drawMark(pen: Pen, mark: SignMark) {
  const name = markName(mark)
  if (mark.type === 'callout') return serviceCallout(pen, name, mark.at, mark.centre, mark.services)
  if (mark.type === 'trail') {
    const proposal = mark.kind === 'proposed'
    const rating = mark.kind === 'unrated' || mark.kind === 'proposed' ? null : mark.kind
    const color = proposal ? LIFT_COLOR : ratingColor(rating)
    pen.stroke(mark.path, '#ffffff', 26)
    pen.stroke(mark.path, color, 5, proposal ? [16, 8] : [])
    writeSketch(pen, mark.path, name, color, rating)
    return
  }
  const [x, y] = mark.at
  const symbol = mark.kind !== 'label'
  if (symbol) placeSymbol(pen, mark.kind, x, y, 34)
  if (!mark.label) return
  signLabel(pen, name, x, y + (symbol ? 34 : 0), symbol ? 21 : 26, '#163b6b')
}

/** Extend the white key into its bottom margin. Keep the main drawing fixed while editing. */
function additionsKey(pen: Pen, marks: SignMark[], { x, y, w, h }: Box, sheet: Poster['sheet']) {
  const entries: { label: string; draw: (x: number, y: number) => void }[] = []
  for (const { value, label } of TRAILS) {
    if (!marks.some((m) => m.type === 'trail' && m.kind === value)) continue
    if (sheet.ops.some((op) => op.op === 'text' && op.text === label)) continue
    if (value === 'proposed') {
      entries.push({
        label: 'Proposed',
        draw: (x, y) =>
          pen.stroke(
            [
              [x - 13, y],
              [x + 13, y],
            ],
            LIFT_COLOR,
            4,
            [6, 4],
          ),
      })
    } else {
      entries.push({ label, draw: (x, y) => pen.badge(value === 'unrated' ? null : value, x, y, 18) })
    }
  }
  for (const { value, label } of SERVICES) {
    if (
      marks.some(
        (m) => (m.type === 'place' && m.kind === value) || (m.type === 'callout' && m.services.includes(value)),
      )
    )
      entries.push({ label, draw: (x, y) => placeSymbol(pen, value, x, y, 19) })
  }
  if (!entries.length) return
  // Up to 5 columns and 4 rows with the full set of facilities and extra ratings.
  const rows = Math.ceil(entries.length / 5)
  const cols = Math.ceil(entries.length / rows)
  const top = y + h
  const height = rows * 24 + 8
  const cell = Math.min(230, (w - 16) / cols)
  pen.layer('extra-key', 'Key to additions', () => {
    pen.rect({ x: x - 7, y: top - 1, w: w + 14, h: height + 8 }, KEY_BORDER)
    pen.rect({ x, y: top - 2, w, h: height + 2 }, '#ffffff')
    pen.stroke(
      [
        [x + 20, top - 2],
        [x + w - 20, top - 2],
      ],
      '#c8d4db',
      1.4,
    )
    entries.forEach(({ label, draw }, i) => {
      const left = x + (w - cols * cell) / 2 + (i % cols) * cell + 16
      const cy = top + 15 + Math.floor(i / cols) * 24
      draw(left, cy)
      pen.write(label, left + 16, cy, 17 * Math.min(1, (cell - 38) / pen.width(label, 17)), '#16202b')
    })
  })
}

/** Redraw the decorations on a clean painting. The screen, editor and export all use this same drawing. */
export async function drawEdits(ink: Ink, original: Poster, { logo, marks }: SignEdits) {
  const { sheet, signSpace } = original
  const pen = new Pen(ink, sheet.width / SIGN_SIDE)
  ink.drawImage(original.images[0], 0, 0)
  if (logo && signSpace) {
    const { title: box, background } = signSpace
    const image = new Image()
    image.src = logo.dataUrl
    await image.decode()
    const k = Math.min(box.w / logo.width, box.h / logo.height)
    const w = logo.width * k
    const h = logo.height * k
    const x = box.x + (box.w - w) / 2
    const y = box.y + (box.h - h) / 2
    ink.putImageData(background, box.x - TITLE_MARGIN, box.y - TITLE_MARGIN)
    pen.layer('title', 'Your logo', () => {
      ink.drawImage(image, x, y, w, h)
      pen.picture(logo.dataUrl, { x, y, w, h }, logo.width, logo.height, logo.format)
    })
  }
  if (marks.length) {
    pen.layer('additions', 'Personal additions', () => {
      for (const mark of marks) drawMark(pen, mark)
      pen.write(
        'Personal draft · Added details are unverified',
        SIGN_SIDE / 2,
        SIGN_SIDE - 184,
        20,
        '#153442',
        4,
        'center',
      )
    })
    if (signSpace) additionsKey(pen, marks, signSpace.key, sheet)
  }
  // The stock title is the last group. Drop it only if the reader has supplied their own artwork.
  const title = sheet.ops.findIndex((op) => op.op === 'group' && op.id === 'title')
  const base = logo && signSpace && title >= 0 ? sheet.ops.slice(0, title) : sheet.ops
  return { ...sheet, ops: [...base, ...pen.ops] }
}

export async function editSign(original: Poster, edits: SignEdits): Promise<Poster> {
  const ink = sketch(SIGN_SIDE, SIGN_SIDE)
  const sheet = await drawEdits(ink, original, edits)
  const images = [ink.canvas.transferToImageBitmap()]
  for (const copy of original.images.slice(1)) {
    images.push(await createImageBitmap(images[0], { resizeWidth: copy.width, resizeQuality: 'high' }))
  }
  return { ...original, images, sheet }
}
