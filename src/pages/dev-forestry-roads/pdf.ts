import type { Map as MapLibreMap } from 'maplibre-gl'
import { downloadBlob } from '@/lib/download'
import type { ExportBrand, UploadedLogo } from '@/branding/model'
import { configurePdfBrand, drawPdfPrintedLogo, setPdfBrandFont } from '@/branding/pdf'
import { drawLookCover, drawLookKicker, drawLookRunning, rgb, type PreparedLook } from '@/branding/reportLookPdf'
import { tableCell, tableDesign, type TableRule } from '@/branding/reportLook'

const text = (value: string) =>
  value.replace(/−/g, '-').replace(/[–—]/g, ' - ').replace(/→/g, ' to ').replace(/Σ/g, 'Sum ')
/** Text as the report and Map PDF print it in jsPDF's standard fonts. */
export const pdfPlainText = text

/** Keep explicit HTML line breaks without inserting spaces inside inline phrases or quantities. */
function tableCellText(cell: Element): string {
  const read = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.nodeValue ?? '').replace(/\s+/g, ' ')
    if (node.nodeType !== Node.ELEMENT_NODE) return ''
    const tag = (node as Element).tagName.toLowerCase()
    if (NON_CONTENT.test(tag)) return ''
    if (tag === 'br') return '\n'
    return [...node.childNodes].map(read).join('')
  }
  return text(
    read(cell)
      .split('\n')
      .map((line) => line.trim())
      .join('\n'),
  )
}

/** A table cell that reads as one quantity (money, a measure, a percentage) or an empty dash. */
const NUMERIC_CELL = /^\s*(?:[-+]?\$?\(?[\d,]+(?:\.\d+)?\)?\s*(?:%|m|m²|m³|km|ha)?|-)\s*$/
/** Elements whose text is never page content. */
const NON_CONTENT = /^(style|script|template|noscript)$/
/** A table row's text line and its padding, mm. 3 mm of padding on a 3.1 mm line made the station
 * schedule of a 3.5 km road 16 pages; 1.6 mm keeps rows apart and cuts every table by about a quarter. */
const TABLE_LINE_MM = 3.1
const TABLE_PAD_MM = 1.6
/** Space a heading needs below it before the next block starts, so it never ends a page alone. */
const HEADING_KEEP_MM = { h1: 40, h2: 40, h3: 28 } as const

const MAP_IMAGE_STAGE_TIMEOUT_MS = 10000

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Map PDF preparation cancelled.', 'AbortError')
}

/** Bound asynchronous export stages and consume late completion/rejection after cancellation. */
function withinExportBudget<T>(start: () => Promise<T>, signal: AbortSignal | undefined, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (success: boolean, value: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', aborted)
      if (success) resolve(value as T)
      else reject(value)
    }
    const aborted = () => finish(false, new DOMException('Map PDF preparation cancelled.', 'AbortError'))
    const timer = setTimeout(() => finish(false, Error(message)), MAP_IMAGE_STAGE_TIMEOUT_MS)
    if (signal?.aborted) {
      aborted()
      return
    }
    signal?.addEventListener('abort', aborted, { once: true })
    try {
      start().then(
        (value) => finish(true, value),
        (error: unknown) => finish(false, error),
      )
    } catch (error) {
      finish(false, error)
    }
  })
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * Redraws a marker label (a station label, the selected-station readout) as one SVG of its box and
 * text. html2canvas places text by its own font metrics, which set the station labels' text about
 * 5 px below their boxes, and it paints a label's translucent background over an SVG inside it. An
 * SVG holding both is drawn by the browser, so the label prints as the map shows it.
 */
function markerLabelAsSvg(element: HTMLElement) {
  const text = element.textContent ?? ''
  if (element.children.length || !text.trim()) return
  const document = element.ownerDocument
  const style = document.defaultView?.getComputedStyle(element)
  if (!style) return
  const { width, height } = element.getBoundingClientRect()
  if (width <= 0 || height <= 0) return
  const px = (value: string) => Number.parseFloat(value) || 0
  const node = (name: string, attributes: Record<string, string | number>) => {
    const created = document.createElementNS(SVG_NS, name)
    for (const [key, value] of Object.entries(attributes)) created.setAttribute(key, String(value))
    return created
  }
  const border = px(style.borderTopWidth)
  const svg = node('svg', { width, height, viewBox: `0 0 ${width} ${height}` })
  svg.style.display = 'block'
  svg.style.overflow = 'visible'
  const box = node('rect', {
    x: border / 2,
    y: border / 2,
    width: width - border,
    height: height - border,
    rx: px(style.borderTopLeftRadius),
    fill: style.backgroundColor,
    ...(border ? { stroke: style.borderTopColor, 'stroke-width': border } : {}),
  })
  const label = node('text', {
    x: px(style.paddingLeft) + px(style.borderLeftWidth),
    y: height / 2,
    'dominant-baseline': 'central',
    'font-family': style.fontFamily,
    'font-size': style.fontSize,
    'font-weight': style.fontWeight,
    fill: style.color,
  })
  label.textContent = text
  svg.append(box, label)
  // The SVG now draws the box: the element keeps its size and shadow, and nothing else.
  Object.assign(element.style, {
    boxSizing: 'border-box',
    width: `${width}px`,
    height: `${height}px`,
    padding: '0',
    border: '0',
    background: 'transparent',
  })
  element.replaceChildren(svg)
}

/**
 * The plan map with its HTML markers, as the map PDF prints it. WebGL is read once, inside render,
 * before its drawing buffer is discarded. `scale` is image pixels per CSS pixel (2 unless a framed
 * capture raised the plan's pixel ratio, `planCapture.ts`).
 */
export async function mapImage(map: MapLibreMap, signal?: AbortSignal, options: { scale?: number } = {}) {
  const scale = options.scale ?? 2
  let capture = () => {}
  let removed = () => {}
  const image = await withinExportBudget(
    () =>
      new Promise<string>((resolve, reject) => {
        capture = () => {
          try {
            resolve(map.getCanvas().toDataURL('image/png'))
          } catch (error) {
            reject(error)
          }
        }
        removed = () => reject(Error('The map closed before its image could be prepared.'))
        map.once('render', capture)
        map.once('remove', removed)
        map.triggerRepaint()
      }),
    signal,
    'The map did not finish rendering. Try the export again.',
  ).finally(() => {
    map.off('render', capture)
    map.off('remove', removed)
  })
  throwIfAborted(signal)
  const container = map.getContainer()
  const original = map.getCanvas()
  const bounds = container.getBoundingClientRect()
  const width = Math.ceil(bounds.width),
    height = Math.ceil(bounds.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  // Composition is immediately encoded. A CPU-backed canvas avoids another GPU readback.
  if (!canvas.getContext('2d', { willReadFrequently: true })) throw Error('This browser cannot create a map image.')
  const existingFrames = new Set(document.querySelectorAll<HTMLIFrameElement>('iframe.html2canvas-container'))
  const ownedFrames = new Set<HTMLIFrameElement>()
  let active = true
  try {
    await withinExportBudget(
      async () => {
        const { default: html2canvas } = await import('html2canvas')
        if (!active) throw new DOMException('Map PDF preparation cancelled.', 'AbortError')
        throwIfAborted(signal)
        const composition = html2canvas(container, {
          canvas,
          width,
          height,
          backgroundColor: '#ffffff',
          useCORS: true,
          scale,
          logging: false,
          imageTimeout: MAP_IMAGE_STAGE_TIMEOUT_MS,
          ignoreElements: (element) => {
            // DocumentCloner reads canvases before onclone. Skip the live map now;
            // the captured image is inserted below without changing overlay z-order.
            if (element === original) return true
            if (element.tagName === 'CANVAS' && !container.contains(element)) return true
            if (element.hasAttribute('data-map-export-ignore')) return true
            // The PDF prints every source's credit in its footer; the on-map attribution box, open or
            // folded, only covered the bottom of the plan.
            if (element.classList?.contains('maplibregl-ctrl-attrib')) return true
            // Buttons are map controls, except inside a marker: station labels and crossing marks
            // on the plan are buttons, and they are part of what the map shows.
            if (element.tagName === 'BUTTON' && !element.closest('.maplibregl-marker')) return true
            if (
              element.getAttribute('data-testid') === 'road-terrain-legend' &&
              !element.querySelector('[aria-expanded="true"]')
            )
              return true
            return !!element.querySelector(':scope > button[aria-label="Zoom in"]')
          },
          onclone: async (clonedDocument, clonedMap) => {
            if (!active) throw new DOMException('Map PDF preparation cancelled.', 'AbortError')
            throwIfAborted(signal)
            const frame = clonedDocument.defaultView?.frameElement
            if (frame) ownedFrames.add(frame as HTMLIFrameElement)
            // Hold the clone at the size on screen. Laid out again in html2canvas's frame, the map
            // grew about 26 px, which pushed everything placed from its bottom edge (the scale bar,
            // the attribution, an open legend) down and off the image.
            clonedMap.style.width = `${width}px`
            clonedMap.style.height = `${height}px`
            clonedMap.style.flex = 'none'
            for (const label of clonedMap.querySelectorAll<HTMLElement>('.maplibregl-marker *')) markerLabelAsSvg(label)
            const host = clonedMap.querySelector('.maplibregl-canvas-container')
            if (!host) throw Error('The map image could not be placed in the export.')
            const replacement = clonedDocument.createElement('img')
            replacement.className = original.className
            replacement.src = image
            replacement.style.cssText = original.style.cssText
            replacement.style.width = `${original.clientWidth}px`
            replacement.style.height = `${original.clientHeight}px`
            // MapLibre places its canvas first; markers follow and remain above it.
            host.prepend(replacement)
            await replacement.decode()
            if (!active) throw new DOMException('Map PDF preparation cancelled.', 'AbortError')
            throwIfAborted(signal)
          },
        })
        // html2canvas attaches its iframe synchronously before awaiting fonts/images.
        // Track it here as well so a timeout before onclone cannot leave a hidden clone.
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe.html2canvas-container'))
          if (!existingFrames.has(frame)) ownedFrames.add(frame)
        await composition
      },
      signal,
      'The map image could not be prepared in time. Try the export again.',
    )
    throwIfAborted(signal)
    return { image: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height }
  } finally {
    active = false
    for (const frame of ownedFrames) frame.remove()
    canvas.width = 0
    canvas.height = 0
  }
}

/**
 * How jsPDF re-compresses a drawing it is handed. With `compress: true` it otherwise picks 'SLOW'
 * (Paeth rows and deflate level 9), which took about 40 ms a cross-section and kept the page at 10
 * frames a second for the 2.7 s a report with 50 sections took. 'FAST' (Sub rows, level 1) took
 * about 15 ms a section and 60 ms for the profile, against 40 and 160 ms, and wrote files no larger
 * on these flat-backed line drawings (1,223 against 1,257 kB for 50 sections; 64 against 69 kB for
 * the profile). Pixels are lossless either way: only the deflate effort changes.
 */
const DRAWING_COMPRESSION = 'FAST'

async function svgImage(element: Element) {
  const svg = element.cloneNode(true) as Element
  const dimensions = (svg.getAttribute('viewBox') ?? '0 0 960 270').split(/\s+/).map(Number)
  const width = dimensions[2],
    height = dimensions[3]
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  // Rasterized through an <img>, an SVG gets no page CSS; without this its labels fall back to a serif face.
  if (!svg.getAttribute('font-family')) svg.setAttribute('font-family', 'Helvetica, Arial, sans-serif')
  svg.setAttribute('width', String(width * 2))
  svg.setAttribute('height', String(height * 2))
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width * 2
    canvas.height = height * 2
    // This offscreen canvas is read back immediately. Keep it CPU-backed so
    // report rasterization does not wait on the live map's WebGL render queue.
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0)
    return { image: canvas.toDataURL('image/png'), ratio: height / width }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The existing report is the content contract; write its text/tables as paginated PDF text. */
export async function exportReportPdf(
  html: string,
  filename: string,
  branding?: ExportBrand,
  logo?: UploadedLogo | null,
) {
  downloadBlob(await reportPdfBlob(html, branding, logo), filename)
}

/** The report PDF as a Blob, for the download above and the report package. */
export async function reportPdfBlob(
  html: string,
  branding?: ExportBrand,
  /** The user's own logo (`printedLogo`), printed in place of the brand's. */
  logo?: UploadedLogo | null,
  options: {
    /**
     * Open with the look's cover (true by default). A part of the report package sets false: the package's own cover
     * opens the file, so the part starts on its title, with the look's running head from its first page.
     */
    cover?: boolean
  } = {},
): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const cover = options.cover ?? true
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const fonts = configurePdfBrand(pdf, branding)
  const document = new DOMParser().parseFromString(html, 'text/html')
  // A brand's report look (its cover, running head and foot, section numbers and table colours), when chosen.
  const look: PreparedLook | null = branding?.reportLook
    ? {
        ...(await (await import('@/branding/reportLookRaster')).prepareReportLook(branding, { uploaded: logo })),
        fonts,
        register: undefined,
      }
    : null
  const K = 72 / 25.4
  const margin = 14,
    width = 182,
    bottom = look ? 276 : 280,
    top = look ? 24 : margin
  let y = margin
  /** Elements the cover printed, left out of the flow. */
  const onCover = new Set<Element>()
  let sectionNumber = 0
  const headTitle: string[] = []
  if (look)
    headTitle.push(
      text(document.querySelector('h1')?.textContent?.trim() ?? 'Report'),
      text(document.querySelector('.eyebrow')?.textContent?.split('·').pop()?.trim() ?? 'Report'),
    )
  if (look && cover) {
    const h1 = document.querySelector('h1')
    const eyebrow = document.querySelector('.eyebrow')
    const next = h1?.nextElementSibling
    const subtitle = next?.tagName.toLowerCase() === 'p' ? next : null
    const issue = document.querySelector('dl.issue')
    const [title, kicker] = headTitle as [string, string]
    for (const e of [h1, eyebrow, subtitle, issue]) if (e) onCover.add(e)
    y = drawLookCover(
      pdf,
      look,
      { pageW: 210, pageH: 297, k: K },
      {
        title,
        subtitle: subtitle?.textContent?.trim(),
        kicker,
      },
    )
    // The issue facts on a panel of paper, label beside value.
    const rows: [string, string][] = []
    let label = ''
    for (const item of issue?.children ?? []) {
      if (item.tagName.toLowerCase() === 'dt') label = text(item.textContent ?? '')
      else if (item.tagName.toLowerCase() === 'dd') rows.push([label, text(item.textContent ?? '')])
    }
    if (rows.length) {
      setPdfBrandFont(pdf, fonts)
      pdf.setFontSize(8)
      const valueW = width - 48
      const laid = rows.map(([l, v]) => ({ l, v: pdf.splitTextToSize(v, valueW) as string[] }))
      const h = laid.reduce((sum, r) => sum + r.v.length * 3.6 + 2.2, 0)
      y += 4
      pdf.setFillColor(255, 255, 255)
      pdf.rect(margin - 3, y - 3, width + 6, h + 6, 'F')
      for (const r of laid) {
        setPdfBrandFont(pdf, fonts, true)
        pdf.setTextColor(...rgb(look.look.colours.muted))
        pdf.text(r.l, margin, y + 3)
        setPdfBrandFont(pdf, fonts)
        pdf.setTextColor(...rgb(look.look.colours.ink))
        pdf.text(r.v, margin + 48, y + 3)
        y += r.v.length * 3.6 + 2.2
      }
    }
    pdf.addPage()
    y = top
  } else if (look) y = top
  else if (await drawPdfPrintedLogo(pdf, branding, logo, margin, y, 70, 28)) y += 32
  if (branding) {
    pdf.setProperties({
      subject: branding.brand.profile.provenance.status,
      creator: 'PGMaps / Brandkit ' + branding.brand.profile.id,
    })
  }
  const page = () => {
    pdf.addPage()
    y = top
  }
  const ensure = (height: number) => {
    if (y + height > bottom) page()
  }
  const paragraph = (value: string, size = 9, bold = false) => {
    setPdfBrandFont(pdf, fonts, bold)
    pdf.setFontSize(size)
    if (look) pdf.setTextColor(...rgb(bold ? look.look.colours.heading : look.look.colours.ink))
    else pdf.setTextColor(35)
    const lines: string[] = pdf.splitTextToSize(text(value.trim()), width)
    const lineHeight = size * 0.43
    for (const line of lines) {
      ensure(lineHeight)
      pdf.text(line, margin, y + lineHeight)
      y += lineHeight
    }
    y += 3
  }
  const table = (element: Element) => {
    const rowElements = [...element.querySelectorAll('tr')]
    const rows = rowElements.map((row) => [...row.querySelectorAll('th,td')].map(tableCellText))
    if (!rows.length) return
    // A body row of header cells only (a subtotal or total) prints bold and shaded across the table.
    const strong = rowElements.map(
      (row) => row.children.length > 0 && [...row.children].every((cell) => cell.tagName.toLowerCase() === 'th'),
    )
    const columns = Math.max(...rows.map((row) => row.length))
    // Right-align a column (and its heading) when its filled body cells are all quantities.
    const body = rows.slice(1)
    const numeric = Array.from({ length: columns }, (_, i) => {
      const cells = body.map((row) => row[i] ?? '').filter((cell) => cell.trim() && cell.trim() !== '-')
      return cells.length > 0 && cells.every((cell) => NUMERIC_CELL.test(cell))
    })
    // A wide table keeps its last column wide for notes; a last column of quantities takes an equal share.
    const notesColumn = columns >= 6 && !numeric[columns - 1]
    const widths = Array.from({ length: columns }, (_, i) =>
      notesColumn ? (i === columns - 1 ? width * 0.3 : (width * 0.7) / (columns - 1)) : width / columns,
    )
    // The brand's table design (its rules, fills, head and first column), when the report has a look with one.
    const design = look?.look.table ? tableDesign(look.look.table) : null
    const ink = look ? rgb(look.look.colours.ink) : null
    const stroke = (r: TableRule | undefined, x1: number, y1: number, x2: number, y2: number) => {
      if (!r) return
      pdf.setDrawColor(...rgb(r.colour))
      pdf.setLineWidth(r.pt / K)
      pdf.line(x1, y1, x2, y2)
    }
    /** A row: the head (`head`), a subtotal of header cells (`strong`) or a body row, `limit` of its lines from `offset`. */
    const draw = (
      row: string[],
      kind: 'head' | 'strong' | 'body',
      offset = 0,
      limit = Infinity,
      at: { lastRow: boolean; bodyIndex: number } = { lastRow: false, bodyIndex: -1 },
    ) => {
      const head = kind === 'head'
      const label = !!design && head && design.header.label
      const size = label ? 6.5 : 7
      const space = label ? (design!.tracking * size) / K : 0
      const first = design && !head && design.first
      const bold = (i: number) =>
        head ? (design ? design.header.bold : true) : kind === 'strong' || (!!first && i === 0 && first.bold)
      const inset = (i: number): [number, number] =>
        design?.flush ? [i === 0 ? 0 : 1.5, i === columns - 1 ? 0 : 1.5] : [1.5, 1.5]
      pdf.setFontSize(size)
      const cells: string[][] = row.map((cell, i) => {
        setPdfBrandFont(pdf, fonts, bold(i))
        const [l, r] = inset(i)
        const measure = (widths[i] - l - r) / (space ? 1 + space / ((size / K) * 0.55) : 1)
        return pdf.splitTextToSize(label ? cell.toUpperCase() : cell, measure).slice(offset, offset + limit)
      })
      const lines = Math.max(...cells.map((cell) => cell.length), 1)
      const height = lines * TABLE_LINE_MM + TABLE_PAD_MM
      let x = margin
      if (!design && head) {
        if (look) pdf.setFillColor(...rgb(look.look.colours.fill))
        else pdf.setFillColor(238, 242, 245)
        pdf.rect(margin, y, width, height, 'F')
      } else if (!design && kind === 'strong') {
        if (look) pdf.setFillColor(...rgb(look.look.colours.fill))
        else pdf.setFillColor(238, 242, 245)
        pdf.rect(margin, y, width, height, 'F')
      }
      for (let i = 0; i < columns; i++) {
        const edges = design
          ? tableCell(design, {
              header: head,
              firstRow: head,
              lastRow: at.lastRow,
              firstColumn: i === 0,
              lastColumn: i === columns - 1,
              bodyIndex: at.bodyIndex,
            })
          : null
        if (edges?.fill) {
          pdf.setFillColor(...rgb(edges.fill))
          pdf.rect(x, y, widths[i], height, 'F')
        }
        setPdfBrandFont(pdf, fonts, bold(i))
        pdf.setFontSize(size)
        const colour = design ? (head ? rgb(design.header.colour) : first && i === 0 ? rgb(first.colour) : ink!) : ink
        if (colour) pdf.setTextColor(...colour)
        else pdf.setTextColor(35)
        // The 7 pt baseline sits one line minus the descent below the row's top padding.
        const baseline = y + TABLE_PAD_MM / 2 + 2.4
        const [l, r] = inset(i)
        const options = space ? { charSpace: space } : {}
        if (numeric[i] && space) {
          // jsPDF's right alignment leaves the letter spacing out of the width, so tracked labels ran past the
          // column's edge: each line is placed from its tracked width instead.
          ;(cells[i] ?? ['']).forEach((line, n) => {
            const tracked = pdf.getTextWidth(line) + space * Math.max(0, line.length - 1)
            pdf.text(line, x + widths[i] - r - tracked, baseline + (n * pdf.getLineHeightFactor() * size) / K, options)
          })
        } else if (numeric[i]) pdf.text(cells[i] ?? [''], x + widths[i] - r, baseline, { align: 'right' })
        else pdf.text(cells[i] ?? [''], x + l, baseline, options)
        if (edges) {
          stroke(edges.top, x, y, x + widths[i], y)
          stroke(edges.bottom, x, y + height, x + widths[i], y + height)
          stroke(edges.left, x, y, x, y + height)
          stroke(edges.right, x + widths[i], y, x + widths[i], y + height)
        }
        x += widths[i]
      }
      if (!design) {
        if (look) pdf.setDrawColor(...rgb(look.look.colours.rule))
        else pdf.setDrawColor(210)
        pdf.line(margin, y + height, margin + width, y + height)
      }
      y += height
    }
    const heading = rows[0]
    ensure(18)
    draw(heading, 'head')
    for (const [index, row] of rows.slice(1).entries()) {
      setPdfBrandFont(pdf, fonts)
      pdf.setFontSize(7)
      const lines = Math.max(...row.map((cell, i) => pdf.splitTextToSize(cell, widths[i] - 3).length), 1)
      const height = lines * TABLE_LINE_MM + TABLE_PAD_MM
      if (y + height > bottom && height < bottom - margin - 20) {
        page()
        draw(heading, 'head')
      }
      for (let offset = 0; offset < lines; ) {
        let available = Math.floor((bottom - y - TABLE_PAD_MM) / TABLE_LINE_MM)
        if (available < 1) {
          page()
          draw(heading, 'head')
          available = Math.floor((bottom - y - TABLE_PAD_MM) / TABLE_LINE_MM)
        }
        const count = Math.min(available, lines - offset)
        draw(row, strong[index + 1] ? 'strong' : 'body', offset, count, {
          lastRow: index === rows.length - 2 && offset + count >= lines,
          bodyIndex: index,
        })
        offset += count
        if (offset < lines) {
          page()
          draw(heading, 'head')
        }
      }
    }
    y += 5
  }
  /** Figures already drawn to an image while placing the heading above them. */
  const figures = new Map<Element, Awaited<ReturnType<typeof svgImage>>>()
  const render = async (element: Element): Promise<void> => {
    if ((branding || logo) && element.hasAttribute('data-brand-header')) return
    // The brand's provenance line closes the HTML page; the PDF's foot names the brand on every page instead.
    if (branding && element.hasAttribute('data-brand-notice')) return
    if (onCover.has(element)) return
    const tag = element.tagName.toLowerCase()
    if (NON_CONTENT.test(tag)) return
    const inlineText = () =>
      [...element.childNodes]
        .map((node) => node.textContent?.trim())
        .filter(Boolean)
        .join(' ')
    if (/^h[123]$/.test(tag)) {
      // A heading over a figure takes the whole figure with it: a chart taller than the usual keep
      // space otherwise left its heading alone at the foot of the page.
      const next = element.nextElementSibling
      const figure = next?.tagName.toLowerCase() === 'svg' ? await svgImage(next) : null
      if (figure) figures.set(next!, figure)
      ensure(Math.max(HEADING_KEEP_MM[tag as keyof typeof HEADING_KEEP_MM], figure ? 12 + width * figure.ratio : 0))
      // A brand's look numbers each section over its heading ("01") and sets it larger.
      if (look && tag === 'h2' && look.look.page.kicker) {
        if (y > top + 1) y += 3
        drawLookKicker(pdf, look, ++sectionNumber, margin, y + 2.6, K, 2.6)
        y += 4
      }
      paragraph(element.textContent ?? '', tag === 'h1' ? 18 : look && tag === 'h2' ? 14 : 12, true)
    } else if (tag === 'p' || tag === 'li') paragraph((tag === 'li' ? '- ' : '') + inlineText())
    else if (tag === 'ul' || tag === 'ol') {
      // One paragraph per item. Read as one leaf block, a list ran its items together, and a numbered
      // list lost the numbers that rows elsewhere cite ("Notes 1, 2, 3").
      let n = 0
      for (const item of element.children)
        if (item.tagName.toLowerCase() === 'li')
          paragraph(`${tag === 'ol' ? `${++n}.` : '-'} ${item.textContent ?? ''}`)
    } else if (tag === 'dl') {
      let label = ''
      for (const item of element.children) {
        if (item.tagName.toLowerCase() === 'dt') label = item.textContent ?? ''
        else if (item.tagName.toLowerCase() === 'dd') paragraph(`${label}: ${item.textContent ?? ''}`)
      }
    } else if (tag === 'table') table(element)
    else if (tag === 'svg') {
      const image = figures.get(element) ?? (await svgImage(element)),
        height = width * image.ratio
      ensure(height + 4)
      pdf.addImage(image.image, 'PNG', margin, y, width, height, undefined, DRAWING_COMPRESSION)
      y += height + 4
    } else if (element.classList.contains('sections')) {
      const sections = [...element.querySelectorAll('svg')]
      for (let i = 0; i < sections.length; i += 2) {
        const images = await Promise.all(sections.slice(i, i + 2).map(svgImage))
        const w = (width - 6) / 2,
          height = Math.max(...images.map((image) => w * image.ratio))
        ensure(height + 5)
        // Two up at 88 mm, a section's 900 px (its 450-unit drawing at 2×) is about 260 dpi, the
        // full-width profile's density (1,920 px over 182 mm, about 268 dpi): keep both at 2×.
        images.forEach((image, j) =>
          pdf.addImage(image.image, 'PNG', margin + j * (w + 6), y, w, w * image.ratio, undefined, DRAWING_COMPRESSION),
        )
        y += height + 5
      }
    } else if (
      element.textContent?.trim() &&
      ![...element.children].some((child) => /^(div|section|figure|p|h[1-6]|table|svg|ul|ol|dl)$/i.test(child.tagName))
    )
      paragraph(inlineText())
    else for (const child of element.children) await render(child)
  }
  for (const child of document.body.children) await render(child)
  const count = pdf.getNumberOfPages()
  if (look) {
    // The cover carries no head; every other page the brand's head and foot, the planning status in its title. A
    // package part has no cover of its own: its pages are headed from the first.
    for (let n = cover ? 2 : 1; n <= count; n++) {
      pdf.setPage(n)
      drawLookRunning(
        pdf,
        look,
        { pageW: 210, pageH: 297, k: K },
        {
          title: `${headTitle[0]} · Preliminary planning`,
          n,
          total: count,
          margin: [top, margin, 297 - bottom, margin],
          head: true,
          number: true,
        },
      )
    }
    return pdf.output('blob')
  }
  for (let n = 1; n <= count; n++) {
    pdf.setPage(n)
    setPdfBrandFont(pdf, fonts)
    pdf.setFontSize(7)
    pdf.setTextColor(100)
    pdf.text(`${branding?.brand.profile.name ?? 'DDC Access'} | Preliminary planning | ${n} / ${count}`, margin, 290)
  }
  return pdf.output('blob')
}
