import { rasterizeChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { rasterizeSvg } from '@/lib/reportFigure'
/** Capture before a file picker opens. Only a toolkit chart from this designer is passed here. */
export function snapshot(svg: SVGSVGElement | null) {
  if (!svg) return
  const image = svg.cloneNode(true) as SVGSVGElement
  const { width, height } = svg.viewBox.baseVal
  image.removeAttribute('style')
  image.setAttribute('width', String(width))
  image.setAttribute('height', String(height))
  image.querySelectorAll('title').forEach((el) => el.remove())
  for (const el of [image, ...image.querySelectorAll('*')]) {
    for (const attr of ['fill', 'stroke'])
      if (el.getAttribute(attr) === 'currentColor') el.setAttribute(attr, '#193940')
    for (const attr of ['class', 'tabindex', 'aria-label', 'role']) el.removeAttribute(attr)
  }
  return { svg: new XMLSerializer().serializeToString(image), width, height }
}
export async function picture(copy: ReturnType<typeof snapshot>, pdf = false) {
  if (!copy) return
  // The PDF layout consumes the SVG. Keep a small proportional Word fallback
  // for the intermediate document without rasterizing the full export at 2x.
  if (pdf) {
    const target = Math.max(1, Math.round(Math.min(512, (500 * copy.width) / copy.height)))
    return { ...copy, bytes: await rasterizeSvg(copy.svg, target), format: 'png' as const }
  }
  const png = await rasterizeChart({ ...copy, blob: new Blob([copy.svg], { type: 'image/svg+xml' }) }, 'image/png')
  return { ...copy, bytes: new Uint8Array(await png.arrayBuffer()), format: 'png' as const }
}
