import { drawSvgOnPdf } from '@/lib/svgToPdf'
import type { jsPDF } from 'jspdf'
import { pdfFontProblem, type ExportBrand, type UploadedLogo } from './model'
import { fitLogoBox } from './presentation'

export type PdfBrandFonts = { body: string; heading: string; custom: boolean }
export function configurePdfBrand(pdf: jsPDF, selected?: ExportBrand): PdfBrandFonts {
  if (selected)
    pdf.setProperties({
      subject: selected.brand.profile.provenance.status,
      creator: 'PGMaps / Brandkit ' + selected.brand.profile.id,
    })
  if (!selected?.pdfFonts) return { body: 'helvetica', heading: 'helvetica', custom: false }
  const problem = pdfFontProblem(selected.brand)
  if (problem) throw Error(problem + ' Turn off PDF brand fonts in Branding to use standard fonts.')
  for (const role of ['body', 'heading'] as const) {
    const face = selected.brand.profile.typography[role]
    const font = selected.brand.fonts.find(
      (f) => f.family === face.family && f.weight === face.weight && f.style === face.style,
    )!
    const name = 'pgmaps-brand-' + role
    pdf.addFileToVFS(name + '.ttf', font.dataUrl.split(',')[1])
    pdf.addFont(name + '.ttf', name, 'normal')
  }
  return { body: 'pgmaps-brand-body', heading: 'pgmaps-brand-heading', custom: true }
}
export function setPdfBrandFont(pdf: jsPDF, fonts: PdfBrandFonts, heading = false) {
  pdf.setFont(heading ? fonts.heading : fonts.body, fonts.custom ? 'normal' : heading ? 'bold' : 'normal')
}

/** Preserve complete outlined artwork; PDF does not need to embed fonts to print the logo. */
export async function drawPdfBrandLogo(
  pdf: jsPDF,
  selected: ExportBrand | undefined,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  if (!selected) return
  const { profile } = selected.brand,
    logo = profile.logos.primary
  const ratio = logo.viewBox[2] / logo.viewBox[3]
  const space = profile.identity?.logo?.clearSpaceRatio ?? 0
  const artWidth = Math.min(width / (1 + 2 * space), height / (1 / ratio + 2 * space))
  const minimum = ((profile.identity?.minimumLogoWidthMm ?? 0) * 72) / 25.4 / pdf.internal.scaleFactor
  if (artWidth < minimum)
    throw Error('This logo needs more room for its minimum size. Use a larger sheet or turn export branding off.')
  const doc = new DOMParser().parseFromString(logo.svg, 'image/svg+xml')
  const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement
  await drawSvgOnPdf(pdf, svg, {
    x: x + artWidth * space,
    y: y + artWidth * space,
    width: artWidth,
    height: artWidth / ratio,
  })
}

/**
 * The printed logo (`printedLogo`): the user's own image fitted in the box, else the selected brand's artwork.
 * Returns whether a logo was drawn.
 */
export async function drawPdfPrintedLogo(
  pdf: jsPDF,
  selected: ExportBrand | undefined,
  uploaded: UploadedLogo | null | undefined,
  x: number,
  y: number,
  width: number,
  height: number,
): Promise<boolean> {
  if (uploaded) {
    const box = fitLogoBox(uploaded, x, y, width, height)
    pdf.addImage(uploaded.dataUrl, uploaded.format, box.x, box.y, box.width, box.height)
    return true
  }
  await drawPdfBrandLogo(pdf, selected, x, y, width, height)
  return !!selected
}

/**
 * Sets a writer that names jsPDF's standard Helvetica (`setFont('helvetica', style)`) in the brand's faces instead:
 * regular and italic text in the body face, bold in the heading face (each registered face has one style), as the
 * report look sets them. With the brand's PDF fonts off, nothing changes. Other faces a writer names are untouched.
 */
export function brandHelvetica(pdf: jsPDF, fonts: PdfBrandFonts) {
  if (!fonts.custom) return
  const set = pdf.setFont.bind(pdf)
  pdf.setFont = ((name: string, style?: string, weight?: string | number) =>
    name.toLowerCase() === 'helvetica'
      ? set(style?.toLowerCase().includes('bold') ? fonts.heading : fonts.body, 'normal')
      : set(name, style, weight)) as typeof pdf.setFont
  pdf.setFont('helvetica', 'normal')
}

/** A printed logo already drawn to PNG or JPEG (`printedLogoRaster`), for writers that draw without waiting. */
export type PdfLogo = { dataUrl: string; format: 'PNG' | 'JPEG'; width: number; height: number }

/**
 * Draws `logo` fitted in a `width` × `height` box whose top-right corner is (`right`, `top`), against the box's
 * right edge, so a page's title on the left keeps the rest of the line. Returns the drawn width (0 with no logo).
 */
export function drawPdfLogoRight(
  pdf: jsPDF,
  logo: PdfLogo | null | undefined,
  right: number,
  top: number,
  width: number,
  height: number,
): number {
  if (!logo || logo.width <= 0 || logo.height <= 0) return 0
  const box = fitLogoBox(logo, 0, top, width, height)
  pdf.addImage(logo.dataUrl, logo.format, right - box.width, box.y, box.width, box.height)
  return box.width
}
