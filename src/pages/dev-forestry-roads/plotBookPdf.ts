/**
 * The plot book as a PDF: each sheet of `plotBookHtml` drawn as vector graphics on one page of the
 * book's paper, so text stays selectable and lines stay sharp at any zoom. Browser only: svg2pdf.js
 * lays the sheets out through the DOM.
 */

import { drawSvgOnPdf, prepareSvgTextForPdf } from '@/lib/svgToPdf'
import { REPORT_PAPERS, type ReportPaper } from './reportSettings'
import type { ExportBrand } from '@/branding/model'
import { configurePdfBrand } from '@/branding/pdf'

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Plot book PDF cancelled.', 'AbortError')
}

/** Readies a sheet for jsPDF's standard fonts; shared with every SVG drawn into a PDF (`svgToPdf.ts`). */
export const prepareSheetText = (svg: SVGSVGElement) => prepareSvgTextForPdf(svg)

export async function plotBookPdf(
  html: string,
  paper: ReportPaper,
  signal?: AbortSignal,
  branding?: ExportBrand,
): Promise<Blob> {
  const size = REPORT_PAPERS[paper]
  const sheets = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('section.sheet > svg')]
  if (!sheets.length) throw Error('The plot book has no sheets to print.')
  const { jsPDF } = await import('jspdf')
  throwIfAborted(signal)
  const pdf = new jsPDF({ unit: 'mm', format: [size.widthMm, size.heightMm], orientation: 'landscape', compress: true })
  const fonts = configurePdfBrand(pdf, branding)
  for (const [index, source] of sheets.entries()) {
    throwIfAborted(signal)
    const svg = document.importNode(source, true) as SVGSVGElement
    prepareSheetText(svg)
    if (branding)
      for (const text of svg.querySelectorAll('text')) {
        const heading = text.getAttribute('font-weight') === 'bold'
        text.setAttribute('font-family', heading ? fonts.heading : fonts.body)
        if (fonts.custom) text.setAttribute('font-weight', 'normal')
      }
    if (index) pdf.addPage([size.widthMm, size.heightMm], 'landscape')
    await drawSvgOnPdf(pdf, svg, { x: 0, y: 0, width: size.widthMm, height: size.heightMm })
    // Let a cancel and the page breathe between sheets of a long book.
    await new Promise((resolve) => setTimeout(resolve))
  }
  throwIfAborted(signal)
  return pdf.output('blob')
}
