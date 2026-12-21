import { clamp, type Area, type Box } from './model'
import { smooth, zoomOpacity } from './surveyText'

// Birth levels are continuous, even though the source grid is hierarchical.
// Existing trees remain anchored while new ones grow between them.
export function vegetationScale(z: number) {
  const reference = clamp(z, 1.4, 1.44)
  const size = (reference / 1.44) * (z <= reference ? 1 : ((z / reference) ** -1.8 + 2.4 ** -4) ** -0.25)
  return { size, level: Math.max(0, Math.log2((2 * z) / size)) }
}

// Pre-filter the fine branches once. The source samples a texture with
// mipmaps. A direct 72-to-24 pixel canvas copy loses most of the fine ink.
export function prepareVegetation(woods: ImageBitmap) {
  const start = (20 * woods.width) / 16
  const sheet = new OffscreenCanvas(woods.width, woods.height - start)
  const brush = sheet.getContext('2d')!
  brush.globalAlpha = 0.68
  brush.filter = 'blur(1px)'
  brush.drawImage(woods, 0, -start)
  brush.filter = 'none'
  brush.globalCompositeOperation = 'lighter'
  brush.globalAlpha = 0.32
  brush.drawImage(woods, 0, -start)
  return sheet.transferToImageBitmap()
}

export function vegetation(
  c: OffscreenCanvasRenderingContext2D,
  area: Area,
  woods: ImageBitmap,
  crop: Box,
  z: number,
  opacity: number,
) {
  const points = area.samples
  if (!points) return
  const fade = zoomOpacity(area, z)
  if (fade < 0.003) return
  const pine = area.type === 'pines'
  const mixed = area.type === 'forest'
  const tree = pine || mixed
  const { size, level } = vegetationScale(z)
  const side = tree ? 72 : 66
  // Each mixed tree has four nine-bit choices. Index zero is a glade.
  const variant = 512 ** (size < 1.43 ? 0 : level <= 2 ? 1 : level <= 3 ? 2 : 3)
  const tile = woods.width / 16
  const row = tree ? 0 : woods.height - tile
  const visible: number[] = []
  // Six fields per mark, packed during preparation. Cull by birth first.
  for (let i = 0; i < points.length && points[i] < level * 1000; i += 6) {
    const x = points[i + 1] / 1000,
      y = points[i + 2] / 1000
    if (x >= crop[0] && x <= crop[2] && y >= crop[1] && y <= crop[3]) visible.push(i)
  }
  if (tree) visible.sort((a, b) => points[a + 2] - points[b + 2])
  for (const i of visible) {
    const mark = mixed ? (Math.floor(points[i + 3] / variant) % 512) - 1 : points[i + 3]
    if (mark < 0) continue
    const age = clamp((level - points[i] / 1000) / 0.3)
    const scale = size * age * (2 - age) * (0.55 + 0.45 * fade)
    const clearance = ((points[i + 5] / 100) * z) / ((pine ? 13 : mixed ? 8 : 11) * scale * 0.8)
    if (clearance <= 0.16) continue
    const span = ((((side / 3) * scale * points[i + 4]) / 1000) * Math.min(1, clearance)) / z
    c.globalAlpha = opacity * Math.min(1, 3 * age) * Math.min(1, 1.5 * fade) * smooth(0.16, 0.34, clearance)
    c.drawImage(
      woods,
      (mark % 16) * tile,
      row + Math.floor(mark / 16) * tile,
      side,
      side,
      points[i + 1] / 1000 - span / 2,
      points[i + 2] / 1000 - span / 2,
      span,
      span,
    )
  }
}
