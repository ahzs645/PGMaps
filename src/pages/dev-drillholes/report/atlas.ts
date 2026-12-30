import { drawingLinks } from '@/lib/drillholes/sheetLinks'
import type { SheetArtwork } from '@/lib/drillholes/sheetArtwork'
import { drawSvgOnPdf, prepareSvgTextForPdf, svgElement } from '@/lib/svgToPdf'

/** Render one sheet at a time so a full set of detailed maps need not be in the DOM at once. */
export async function atlasPdf(count: number, render: (index: number) => SheetArtwork) {
  if (!count) throw Error('Choose a drawing for the atlas.')
  const { jsPDF } = await import('jspdf')
  const first = render(0)
  const orientation = (art: SheetArtwork) => (art.width > art.height ? 'landscape' : 'portrait')
  const pdf = new jsPDF({
    orientation: orientation(first),
    unit: 'px',
    format: [first.width, first.height],
    hotfixes: ['px_scaling'],
    compress: true,
  })
  for (let i = 0; i < count; i++) {
    const art = i ? render(i) : first
    if (i) pdf.addPage([art.width, art.height], orientation(art))
    const element = svgElement(art.svg)
    // WinAnsi lacks the prime signs traditionally used to name the far end of a section.
    for (const label of element.querySelectorAll('text')) {
      if (!label.children.length && label.textContent) {
        label.textContent = label.textContent.replace(/′/g, "'").replace(/″/g, '"')
      }
    }
    prepareSvgTextForPdf(element, { family: 'helvetica' })
    // svg2pdf always paints strokes over fills. Keep the halo behind the letters
    // to avoid blank collar and grade labels in the vector PDF.
    for (const label of element.querySelectorAll('text[paint-order="stroke"]')) {
      const halo = label.cloneNode(true) as SVGTextElement
      halo.setAttribute('fill', 'none')
      halo.setAttribute('aria-hidden', 'true')
      label.before(halo)
      label.removeAttribute('stroke')
      label.removeAttribute('stroke-width')
    }
    await drawSvgOnPdf(pdf, element, { x: 0, y: 0, width: art.width, height: art.height })
    for (const { x, y, w, h, url } of drawingLinks(art)) pdf.link(x, y, w, h, { url })
  }
  return pdf.output('blob')
}
