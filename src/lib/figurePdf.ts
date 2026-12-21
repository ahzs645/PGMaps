import { printPages, vectorPdf, type WritePdf } from '../../vendor/graph-kit/src/print'
import type { PortableFigure } from './reportFigure'
import { drawSvgOnPdf, prepareSvgTextForPdf, svgElement } from './svgToPdf'

/** Only validated GraphKit artwork reaches the PDF engine. */
export async function figurePdf(source: PortableFigure) {
  return writeFigurePages(printPages(source))
}

export const writeFigurePages: WritePdf = async (pages) => {
  const { jsPDF } = await import('jspdf')
  const orientation = (wide: boolean) => (wide ? ('landscape' as const) : ('portrait' as const))
  return vectorPdf(
    pages,
    (wide) => new jsPDF({ orientation: orientation(wide), format: 'letter', unit: 'pt', compress: true }),
    (doc, wide) => doc.addPage('letter', orientation(wide)),
    async (doc, svg, box) => {
      const element = svgElement(svg)
      prepareSvgTextForPdf(element, { family: 'helvetica' })
      await drawSvgOnPdf(doc, element, box)
    },
    (doc) => doc.output('blob'),
  )
}
