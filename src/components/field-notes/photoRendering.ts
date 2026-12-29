import { photoLineOpacity } from '@/lib/fieldNotes/photoLines'
import type { PhotoEdits, PhotoSheet, PhotoSelection } from '@/lib/fieldNotes/photoSheet'
import { styleFor } from '@/lib/fieldNotes/photoStyles'

/** Draw area fragments from terrain hits first so a polygon cannot cover another layer's line. */
export function paintPhotoLayers(ctx: CanvasRenderingContext2D, sheet: PhotoSheet, edits: PhotoEdits) {
  const { layers, width, height } = sheet
  const styles = layers.map((_, layer) => {
    const base = styleFor(sheet, edits, { layer })
    const local = new Map<number, typeof base>()
    for (const s of edits.styles) {
      if (s.layer === layer && s.feature !== undefined)
        local.set(s.feature, { color: s.color ?? base.color, fill: s.fill ?? base.fill })
    }
    return (feature: number) => local.get(feature) ?? base
  })
  ctx.save()
  for (const [i, layer] of layers.entries()) {
    const { mask } = layer
    if (!mask || edits.hidden.includes(i)) continue
    for (const [y, l, r, owner] of mask.spans) {
      const style = styles[i](owner)
      if (!style.fill) continue
      ctx.globalAlpha = style.fill
      ctx.fillStyle = style.color
      // Snap adjacent scanlines to the same pixel boundary to avoid antialiased seams.
      const x0 = Math.round((l * width) / mask.width)
      const y0 = Math.round((y * height) / mask.height)
      ctx.fillRect(x0, y0, Math.round((r * width) / mask.width) - x0, Math.round(((y + 1) * height) / mask.height) - y0)
    }
  }
  for (const [i, layer] of layers.entries()) {
    if (edits.hidden.includes(i)) continue
    ctx.lineWidth = layer.width
    for (const [j, run] of layer.runs.entries()) {
      ctx.strokeStyle = styles[i](layer.owners?.[j] ?? j).color
      for (let k = 1; k < run.length; k++) {
        const a = run[k - 1],
          b = run[k]
        ctx.globalAlpha = photoLineOpacity((a[2] + b[2]) / 2)
        ctx.beginPath()
        ctx.moveTo(a[0], a[1])
        ctx.lineTo(b[0], b[1])
        ctx.stroke()
      }
    }
  }
  ctx.restore()
}

/** Selection is a temporary aid. It never enters the exported pixels. */
export function paintSelection(
  ctx: CanvasRenderingContext2D,
  sheet: PhotoSheet,
  edits: PhotoEdits,
  selection: PhotoSelection,
) {
  const layer = sheet.layers[selection.layer]
  const scale = sheet.width / Math.max(1, ctx.canvas.getBoundingClientRect().width)
  const color = styleFor(sheet, edits, selection).color
  ctx.save()
  ctx.beginPath()
  for (const [i, run] of layer.runs.entries()) {
    if ((layer.owners?.[i] ?? i) !== selection.feature) continue
    ctx.moveTo(run[0][0], run[0][1])
    for (let j = 1; j < run.length; j++) ctx.lineTo(run[j][0], run[j][1])
  }
  ctx.lineWidth = 4 * scale
  ctx.strokeStyle = '#122336'
  ctx.stroke()
  ctx.lineWidth = 2 * scale
  ctx.strokeStyle = color
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(selection.x, selection.y, 6 * scale, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  ctx.strokeStyle = 'white'
  ctx.stroke()
  ctx.restore()
}

export type PhotoOutput = 'view' | 'full' | 'overlay' | 'editable'
export type PhotoSave = (format: 'png' | 'json', build: () => Promise<Blob>) => Promise<string>

/** Only the visible crop, in working-photo pixels. Ignore scrollbars and letterboxing. */
export function photoCrop(
  frame: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  viewport: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  width: number,
  height: number,
) {
  const x = (u: number) => Math.round(Math.max(0, Math.min(width, (width * (u - frame.left)) / frame.width)))
  const y = (v: number) => Math.round(Math.max(0, Math.min(height, (height * (v - frame.top)) / frame.height)))
  const left = x(viewport.left),
    top = y(viewport.top)
  return { left, top, width: x(viewport.left + viewport.width) - left, height: y(viewport.top + viewport.height) - top }
}

export async function exportPhoto(
  sheet: PhotoSheet,
  edits: PhotoEdits,
  output: PhotoOutput,
  viewport: HTMLDivElement,
): Promise<Blob> {
  if (output === 'editable') {
    const blob = new Blob([JSON.stringify({ ...sheet, edits })], { type: 'application/json' })
    if (blob.size > 32 * 1024 * 1024) throw Error('This file exceeds 32 MB. Export a PNG instead.')
    return blob
  }
  const photo = viewport.querySelector('img'),
    svg = viewport.querySelector('svg')
  if (!photo?.naturalWidth || !svg) throw Error('Wait for the photo to load.')
  const { width, height } = sheet
  const box = photo.getBoundingClientRect()
  const { left, top } = viewport.getBoundingClientRect()
  const crop =
    output === 'view'
      ? photoCrop(box, { left, top, width: viewport.clientWidth, height: viewport.clientHeight }, width, height)
      : { left: 0, top: 0, width, height }
  const canvas = document.createElement('canvas')
  canvas.width = crop.width
  canvas.height = crop.height
  const ctx = canvas.getContext('2d')
  if (!ctx || !canvas.width || !canvas.height) throw Error('Cannot draw this photo.')
  ctx.translate(-crop.left, -crop.top)
  if (output !== 'overlay') ctx.drawImage(photo, 0, 0, width, height)
  paintPhotoLayers(ctx, sheet, edits)
  if (edits.ink.length) {
    // Use the actual markup renderer so text, area edges and arrowheads match both displays.
    const clone = svg.cloneNode(true) as SVGSVGElement
    clone.removeAttribute('style')
    clone.setAttribute('width', String(width))
    clone.setAttribute('height', String(height))
    // Non-scaling strokes use display pixels. Convert those to working-photo pixels for the PNG.
    for (const path of clone.querySelectorAll('[vector-effect="non-scaling-stroke"]')) {
      path.setAttribute('stroke-width', String((Number(path.getAttribute('stroke-width')) * width) / box.width))
    }
    const ink = new Image()
    ink.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone))
    await ink.decode()
    ctx.drawImage(ink, 0, 0, width, height)
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Could not encode the PNG.'))), 'image/png'),
  )
}
