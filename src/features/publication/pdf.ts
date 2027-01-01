import { toBase64 as base64 } from '@/lib/bytes'
import { jsPDF } from 'jspdf'
import { svg2pdf } from 'svg2pdf.js'
import regular from 'dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url'
import serif from 'dejavu-fonts-ttf/ttf/DejaVuSerif.ttf?url'
import bold from 'dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url'
import license from 'dejavu-fonts-ttf/LICENSE?raw'
import { xml } from './xml'

// These are local build assets. A PDF must retain its fonts on another computer.
async function fontData(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw Error('Unable to load the print fonts. Try SVG or a raster PDF.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  return base64(bytes)
}

/** Only pass PGMaps-generated SVG here. Imported template files are never interpreted as markup. */
export async function vectorPdf(svg: string, width: number, height: number, title: string, subject: string) {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  if (root.localName !== 'svg') throw Error('Unable to read the generated figure.')
  const pdf = new jsPDF({
    unit: 'mm',
    orientation: width > height ? 'landscape' : 'portrait',
    format: [width, height],
    compress: true,
    putOnlyUsedFonts: true,
  })
  pdf.setProperties({ title, subject, creator: 'PGMaps' })
  pdf.addMetadata(xml(license))
  const isSerif = root.getAttribute('font-family')?.startsWith('DejaVu Serif')
  const family = isSerif ? 'DejaVu Serif' : 'DejaVu Sans'
  const fonts = await Promise.all([fontData(isSerif ? serif : regular), isSerif ? undefined : fontData(bold)])
  for (const [i, style] of ['normal', 'bold'].entries()) {
    const fontBytes = fonts[i]
    if (!fontBytes) continue
    const filename = `${family.replace(' ', '')}-${style}.ttf`
    pdf.addFileToVFS(filename, fontBytes)
    pdf.addFont(filename, family, style)
    pdf.setFont(family, style)
    const font = pdf.getFont()
    const chars = new Set(
      Array.from(root.querySelectorAll(`text[font-weight="${i ? 700 : 400}"]`), (t) => t.textContent).join(''),
    )
    for (const char of chars) {
      // jsPDF's TrueType encoder works on UTF-16 code units. Reject unsupported
      // text rather than silently dropping labels from a publication.
      if (char.length !== 1 || !font.metadata?.characterToGlyph?.(char.charCodeAt(0)))
        throw Error(`The PDF font cannot display “${char}”. Use SVG, PNG or a raster PDF.`)
    }
  }
  // svg2pdf ignores paint-order. Lay down the halo before the dark label so
  // the white stroke cannot cover small text at journal print sizes.
  for (const label of root.querySelectorAll('text[paint-order="stroke"]')) {
    const halo = label.cloneNode(true) as Element
    halo.setAttribute('fill', 'none')
    // Unlike paths, jsPDF text outlines use the document unit. Resolve
    // viewBox and group scaling before passing the width to the encoder.
    const units = Number(root.getAttribute('viewBox')?.trim().split(/\s+/)[2])
    let weight = (Number(label.getAttribute('stroke-width')) * width) / units
    for (let parent = label.parentElement; parent && parent !== root; parent = parent.parentElement) {
      const transform = parent.getAttribute('transform')
      const factor = transform?.match(/scale\(\s*([\d.]+)/)
      if (factor) weight *= Number(factor[1])
    }
    if (weight > 0 && Number.isFinite(weight)) halo.setAttribute('stroke-width', String(weight))
    label.before(halo)
    label.removeAttribute('stroke')
  }
  await svg2pdf(root, pdf, { x: 0, y: 0, width, height })
  return pdf.output('blob')
}
