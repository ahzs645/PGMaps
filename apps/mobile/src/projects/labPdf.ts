import type { PDFFont } from 'pdf-lib'
import type { LabReport } from './labExport'

// Standard PDF fonts use WinAnsi. Keep accented names intact, and spell out
// mathematical symbols outside that encoding before measuring or rendering.
function pdfText(value: string) {
  return value
    .replace(/−/g, '-')
    .replace(/√/g, 'sqrt')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/²/g, '2')
    .replace(/[^\x20-\x7e\u00a0-\u00ff‘’“”–—…]/gu, (c) =>
      c
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7e]/gu, '?'),
    )
}

/** Reuse the web report model with a PDF writer that also runs offline on Hermes. */
export async function renderLabPdf(title: string, report: LabReport, png: Uint8Array) {
  const { PDFDocument, StandardFonts, PageSizes, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.setAuthor('PGMaps Field')
  const [body, bold, image] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedPng(png),
  ])
  const [width, height] = PageSizes.A4
  const margin = 40,
    content = width - margin * 2
  const ink = rgb(0.06, 0.09, 0.16),
    muted = rgb(0.28, 0.33, 0.41),
    accent = rgb(0.05, 0.38, 0.47)
  let page = doc.addPage(PageSizes.A4),
    y = height - margin
  function fresh() {
    page = doc.addPage(PageSizes.A4)
    y = height - margin
  }
  function at(text: string, x: number, size: number, font = body, color = ink) {
    page.drawText(text, { x, y: y - size, size, font, color })
  }
  function fit(text: string, w: number, size: number, font: PDFFont) {
    let lo = 0,
      hi = text.length
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (font.widthOfTextAtSize(text.slice(0, mid), size) <= w) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  function block(raw: string, size: number, font = body, color = ink) {
    for (const paragraph of raw.split('\n')) {
      let text = pdfText(paragraph)
      while (text.length) {
        if (y - margin < size * 1.35) fresh()
        let n = fit(text, content, size, font)
        if (n < text.length) n = Math.max(text.lastIndexOf(' ', n), 0) || n
        n = Math.max(n, 1)
        at(text.slice(0, n), margin, size, font, color)
        text = text.slice(n).trimStart()
        y -= size * 1.35
      }
    }
    y -= 6
  }
  block(title, 18, bold)
  block(report.stamp, 9, body, muted)
  block(report.description, 10)
  block('Methodology', 12, bold, accent)
  block(report.method, 10)
  block('Equation', 12, bold, accent)
  block(report.equation, 9)
  const maxHeight = height - margin * 2
  if (y - margin < 210) fresh()
  const factor = Math.min(content / image.width, Math.min(maxHeight, y - margin) / image.height)
  const w = image.width * factor,
    h = image.height * factor
  page.drawImage(image, { x: (width - w) / 2, y: y - h, width: w, height: h })
  fresh()
  block(report.rankingTitle, 16, bold)
  const drawRow = (cells: string[], header = false) => {
    let x = margin
    const font = header ? bold : body,
      size = 8
    for (let i = 0; i < cells.length; i++) {
      const value = pdfText(String(cells[i] ?? ''))
      const w = (report.columns[i].width * content) / 182
      const n = fit(value, w - 5, size, font)
      const text = n < value.length ? value.slice(0, fit(value, w - 13, size, font)) + '…' : value
      at(text, x, size, font, header ? accent : ink)
      x += w
    }
    y -= 13
    page.drawLine({
      start: { x: margin, y },
      end: { x: width - margin, y },
      thickness: header ? 1 : 0.35,
      color: header ? accent : rgb(0.84, 0.87, 0.91),
    })
    y -= 6
  }
  drawRow(
    report.columns.map((c) => c.label),
    true,
  )
  for (const row of report.rows) drawRow(report.columns.map((c) => c.value(row)))
  y -= 12
  block(report.footer, 8, body, muted)
  return doc.save()
}
