import type { Map as MapLibreMap } from 'maplibre-gl'
import { captureMapImage } from '@/lib/mapImageCapture'
import { downloadBlob } from '@/lib/download'

/** Saves what a ski map shows as a PNG, falling snow included, with the hill's name and the map's credits under it. */
export async function savePicture(map: MapLibreMap, { name, fileName }: { name: string; fileName: string }) {
  const { canvas, cssWidth, attribution } = await captureMapImage(map)
  const snow = map.getContainer().parentElement?.querySelector<HTMLCanvasElement>('[data-testid="ski-snowfall"]')
  const ratio = canvas.width / cssWidth
  const size = Math.round(11 * ratio)
  const pad = Math.round(8 * ratio)
  const sheet = document.createElement('canvas')
  const ctx = sheet.getContext('2d')
  if (!ctx) throw new Error('This browser cannot make a picture.')
  const font = `${size}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
  const bold = `600 ${Math.round(size * 1.25)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
  ctx.font = font
  // The credits in full, over as many lines as they need.
  const lines: string[] = ['']
  for (const word of attribution.split(' ')) {
    const longer = `${lines[lines.length - 1]} ${word}`.trim()
    if (lines[lines.length - 1] && ctx.measureText(longer).width > canvas.width - 2 * pad) lines.push(word)
    else lines[lines.length - 1] = longer
  }
  const step = Math.round(size * 1.4)
  const title = Math.round(size * 1.9)
  sheet.width = canvas.width
  sheet.height = canvas.height + title + lines.length * step + Math.round(pad * 1.5)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, sheet.width, sheet.height)
  ctx.drawImage(canvas, 0, 0)
  if (snow) ctx.drawImage(snow, 0, 0, canvas.width, canvas.height)
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#1f2937'
  ctx.font = bold
  ctx.fillText(name, pad, canvas.height + pad)
  ctx.font = font
  ctx.fillStyle = '#4b5563'
  lines.forEach((line, i) => ctx.fillText(line, pad, canvas.height + pad + title + i * step))
  const blob = await new Promise<Blob | null>((resolve) => sheet.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('This browser cannot make a picture.')
  downloadBlob(blob, `${fileName}.png`)
}
