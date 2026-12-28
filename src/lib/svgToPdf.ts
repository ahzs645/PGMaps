/**
 * SVG drawn into a PDF as vector graphics (svg2pdf.js over jsPDF): lines stay sharp at any zoom and
 * text stays selectable, where a picture placed in the PDF is pixels. One path for every page that
 * prints an SVG it already has: the road designer's plot book, the brand logo, the water-temperature
 * chart. Browser only: svg2pdf measures text through the DOM, so each SVG is laid out off screen
 * while it is drawn.
 */
import type { jsPDF } from 'jspdf'
import { pdfText } from '@/lib/mapSheet/renderPdf'

/**
 * Readies an SVG's text for jsPDF's standard fonts, WinAnsi Helvetica in two weights: every label
 * folded as the other PDFs fold theirs (`pdfText`), and a numeric weight made normal or bold, in
 * attributes and inline styles alike. svg2pdf finds no Helvetica at weight 600 and falls back to
 * Times for it. `family` also names the font, for an SVG that asks for one jsPDF does not have
 * (a page's web font, "sans-serif").
 */
export function prepareSvgTextForPdf(svg: SVGSVGElement, { family }: { family?: string } = {}) {
  const walker = svg.ownerDocument.createTreeWalker(svg, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode())
    if (node.nodeValue) node.nodeValue = pdfText(node.nodeValue)
  const weight = (value: string | null) => {
    const number = value === 'bold' ? 700 : Number(value)
    return Number.isFinite(number) && number > 0 ? (number >= 600 ? 'bold' : 'normal') : null
  }
  for (const element of [svg, ...svg.querySelectorAll<SVGElement>('*')]) {
    const attribute = weight(element.getAttribute('font-weight'))
    if (attribute) element.setAttribute('font-weight', attribute)
    const inline = weight(element.style?.getPropertyValue('font-weight') || null)
    if (inline) element.style.setProperty('font-weight', inline)
    if (family) {
      if (element.hasAttribute('font-family')) element.setAttribute('font-family', family)
      if (element.style?.getPropertyValue('font-family')) element.style.setProperty('font-family', family)
    }
  }
  if (family && !svg.getAttribute('font-family')) svg.setAttribute('font-family', family)
}

/**
 * Lets a nested `<svg>` be sized by its own attributes. A chart copied from a page keeps the page's
 * inline `width: 100%; height: 100%`; a browser sizes the element by its attributes, but svg2pdf takes
 * the style and draws the whole chart a fraction of its size in the corner.
 */
export function prepareNestedSvgsForPdf(svg: SVGSVGElement) {
  for (const nested of svg.querySelectorAll<SVGSVGElement>('svg')) {
    for (const property of ['width', 'height'] as const) {
      const attribute = nested.getAttribute(property)
      const styled = nested.style.getPropertyValue(property)
      if (!styled) continue
      nested.style.removeProperty(property)
      // A size only the style gave stays, in the attribute.
      if (!attribute && /^[\d.]+(px)?$/.test(styled)) nested.setAttribute(property, styled.replace('px', ''))
    }
  }
}

/** Draws `svg` into `pdf` at the box, as vectors. The SVG is laid out off screen while it is drawn. */
export async function drawSvgOnPdf(
  pdf: jsPDF,
  svg: SVGSVGElement,
  box: { x: number; y: number; width: number; height: number },
) {
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:0;height:0;overflow:hidden;visibility:hidden'
  host.append(svg)
  document.body.append(host)
  try {
    const { svg2pdf } = await import('svg2pdf.js')
    await svg2pdf(svg, pdf, box)
  } finally {
    host.remove()
  }
}

/** An SVG's markup as an element of this document, ready to draw. */
export function svgElement(markup: string): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml')
  if (parsed.querySelector('parsererror') || parsed.documentElement.nodeName !== 'svg')
    throw Error('The picture is not a readable SVG.')
  return document.importNode(parsed.documentElement, true) as unknown as SVGSVGElement
}

/**
 * A one-page PDF of an SVG at its own size (CSS pixels as PDF pixels), as vectors with its text in
 * Helvetica. For a chart or a diagram a page already draws as SVG.
 */
export async function svgToPdfBlob(svg: SVGSVGElement | string, size: { width: number; height: number }) {
  const element = typeof svg === 'string' ? svgElement(svg) : svg
  prepareNestedSvgsForPdf(element)
  prepareSvgTextForPdf(element, { family: 'helvetica' })
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({
    orientation: size.width > size.height ? 'landscape' : 'portrait',
    unit: 'px',
    format: [size.width, size.height],
    hotfixes: ['px_scaling'],
    compress: true,
  })
  await drawSvgOnPdf(pdf, element, { x: 0, y: 0, ...size })
  return pdf.output('blob')
}
