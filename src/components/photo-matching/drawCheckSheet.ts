/** The check sheet as one picture: photo and scene with matching numbers, the camera's facts, and credits. */
import type { sheetMarks, SheetRow } from '@/lib/photoMatching/checkSheet'

export type CheckSheet = {
  title: string
  size: { width: number; height: number }
  photo: CanvasImageSource
  /** The scene from the camera; null when it could not be drawn. */
  scene: CanvasImageSource | null
  marks: ReturnType<typeof sheetMarks>
  rows: readonly SheetRow[]
  credits: string
}

const PANEL = 900
const PAD = 28
const INK = '#1c2430'
const SOFT = '#5b6675'

/** A picture by its address, ready to draw. */
export async function loadPicture(src: string): Promise<HTMLImageElement> {
  const picture = new Image()
  picture.src = src
  await picture.decode()
  return picture
}

/** A line of text broken to a width. */
export function wrapWords(text: string, width: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1]
    if (last !== undefined && measure(`${last} ${word}`) <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines
}

export async function drawCheckSheet(sheet: CheckSheet): Promise<Blob> {
  const shape = sheet.size.width / sheet.size.height
  // Wide photos one over the other, tall ones side by side.
  const beside = shape < 1.2
  const w = beside ? PANEL * 0.7 : PANEL
  const h = w / shape
  const width = PAD * 2 + (beside ? w * 2 + PAD : w)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw Error('This browser could not draw the sheet.')
  const font = (px: number, bold = false) => `${bold ? '600 ' : ''}${px}px system-ui, sans-serif`
  const label = 190
  context.font = font(17)
  const measure = (text: string) => context.measureText(text).width
  const rows = sheet.rows.map((row) => ({ ...row, lines: wrapWords(row.value, width - PAD * 2 - label, measure) }))
  const credits = wrapWords(sheet.credits, width - PAD * 2, measure)
  const pictures = beside ? h + 26 : (h + 26) * 2 + 14
  const text = rows.reduce((sum, row) => sum + row.lines.length * 24 + 6, 0)
  canvas.width = Math.round(width)
  canvas.height = Math.round(PAD + 38 + pictures + 18 + text + 14 + credits.length * 22 + PAD)
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.textBaseline = 'top'
  context.fillStyle = INK
  context.font = font(24, true)
  context.fillText(sheet.title, PAD, PAD, width - PAD * 2)
  const panel = (picture: CanvasImageSource | null, name: string, x: number, y: number, which: 'photo' | 'scene') => {
    context.fillStyle = SOFT
    context.font = font(16)
    context.fillText(name, x, y)
    context.fillStyle = '#e8ebef'
    context.fillRect(x, y + 24, w, h)
    if (picture) context.drawImage(picture, x, y + 24, w, h)
    for (const mark of sheet.marks) {
      const at = mark[which]
      if (!at) continue
      const cx = x + (at.x / sheet.size.width) * w,
        cy = y + 24 + (at.y / sheet.size.height) * h
      context.beginPath()
      context.arc(cx, cy, 12, 0, Math.PI * 2)
      context.fillStyle = mark.on ? '#1d4ed8' : '#ffffff'
      context.fill()
      context.setLineDash(mark.on ? [] : [4, 3])
      context.lineWidth = 2
      context.strokeStyle = mark.on ? '#ffffff' : INK
      context.stroke()
      context.setLineDash([])
      context.fillStyle = mark.on ? '#ffffff' : INK
      context.font = font(14, true)
      context.textAlign = 'center'
      context.fillText(String(mark.n), cx, cy - 7)
      context.textAlign = 'left'
    }
  }
  const top = PAD + 38
  panel(sheet.photo, 'Photo', PAD, top, 'photo')
  panel(
    sheet.scene,
    sheet.scene ? 'Model from the same camera' : 'Model not drawn',
    beside ? PAD * 2 + w : PAD,
    beside ? top : top + h + 40,
    'scene',
  )
  let y = top + pictures + 18
  for (const row of rows) {
    context.font = font(17)
    context.fillStyle = SOFT
    context.fillText(row.label, PAD, y)
    context.fillStyle = INK
    for (const line of row.lines) {
      context.fillText(line, PAD + label, y)
      y += 24
    }
    y += 6
  }
  y += 14
  context.fillStyle = SOFT
  context.font = font(15)
  for (const line of credits) {
    context.fillText(line, PAD, y)
    y += 22
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('This browser could not save the sheet.'))),
      'image/png',
    ),
  )
}
