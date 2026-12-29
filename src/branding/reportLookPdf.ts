/**
 * A report look (`reportLook.ts`) drawn into a jsPDF document: the cover, and the running head and foot of every
 * other page. DOM-free: the artwork and logo arrive as rasters (`prepareReportLook` makes them in the browser), and the
 * brand's faces are the ones `configurePdfBrand` registered, or Helvetica.
 *
 * Every function takes the page in the document's own unit and `k`, points per unit (1 for a document in points,
 * 72 / 25.4 for one in millimetres), so the VIA report (points) and the road designer's report (millimetres) share it.
 */
import type { jsPDF } from 'jspdf'
import type { LookFont, LookText, ReportLook } from './reportLook'

export interface LookRaster {
  dataUrl: string
  format: 'PNG' | 'JPEG'
  width: number
  height: number
}
export interface PreparedLook {
  look: ReportLook
  /** The cover's artwork, the logo for the cover and the mark for running pages, as rasters. */
  art: LookRaster | null
  logo: LookRaster | null
  mark: LookRaster | null
  /** The faces `configurePdfBrand` registered (`custom`), else Helvetica. */
  fonts: { body: string; heading: string; custom: boolean }
  /** What the cover prints top right ("DECEMBER 2026"). */
  date?: string
  /** Registers the brand's faces on a document and returns them (`configurePdfBrand`). */
  register?: (pdf: jsPDF) => PreparedLook['fonts']
}

/** The look bound to one document: its faces registered there. */
export const lookOn = (pdf: jsPDF, p: PreparedLook): PreparedLook => ({
  ...p,
  fonts: p.register ? p.register(pdf) : p.fonts,
  register: undefined,
})

export type RGB = [number, number, number]
export const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB

/** Sets the look's face for a role: the brand's own when registered, else Helvetica (bold for headings). */
export function setLookFont(pdf: jsPDF, p: PreparedLook, font: LookFont, bold = false) {
  const heading = font === 'heading' || bold
  if (p.fonts.custom) pdf.setFont(heading ? p.fonts.heading : p.fonts.body, 'normal')
  else pdf.setFont('helvetica', heading ? 'bold' : 'normal')
}

interface Page {
  pageW: number
  pageH: number
  /** Points per unit. */
  k: number
}

/** One line of text in a look's style; `size` and `x` are already in the document's units. Returns its width. */
export function lookLine(
  pdf: jsPDF,
  p: PreparedLook,
  t: Pick<LookText, 'font' | 'caps' | 'tracking' | 'colour'>,
  value: string,
  x: number,
  y: number,
  sizeUnits: number,
  k: number,
  align: 'left' | 'right' = 'left',
): number {
  const text = t.caps ? value.toUpperCase() : value
  setLookFont(pdf, p, t.font)
  pdf.setFontSize(sizeUnits * k)
  pdf.setTextColor(...rgb(t.colour))
  const charSpace = t.tracking * sizeUnits
  const width = pdf.getTextWidth(text) + Math.max(0, text.length - 1) * charSpace
  pdf.text(text, align === 'right' ? x - width : x, y, charSpace ? { charSpace } : undefined)
  return width
}

const lines = (pdf: jsPDF, value: string, width: number): string[] => pdf.splitTextToSize(value, width) as string[]

function image(pdf: jsPDF, raster: LookRaster, x: number, y: number, w: number, h: number) {
  pdf.addImage(raster.dataUrl, raster.format, x, y, w, h, undefined, 'FAST')
}

export interface CoverText {
  title: string
  subtitle?: string
  /** Replaces the look's own kicker ("REPORT"). */
  kicker?: string
}

/**
 * The cover: the ground, the brand's artwork (to the page's width, standing on its foot), the logo, the date, the
 * kicker, the title and subtitle. Returns the y (document units) below the subtitle, for what the cover adds.
 */
export function drawLookCover(pdf: jsPDF, p: PreparedLook, page: Page, words: CoverText): number {
  const { pageW: W, pageH: H, k } = page
  const { cover } = p.look
  pdf.setFillColor(...rgb(cover.ground))
  pdf.rect(0, 0, W, H, 'F')
  if (p.art) {
    const h = (W * p.art.height) / p.art.width
    image(pdf, p.art, 0, H - h, W, h)
  }
  if (cover.band) {
    pdf.setFillColor(...rgb(cover.band.colour))
    pdf.rect(0, H - cover.band.height * H, W, cover.band.height * H, 'F')
  }
  if (cover.logo && p.logo) {
    const w = cover.logo.width * W
    image(pdf, p.logo, cover.logo.x * W, cover.logo.y * H, w, (w * p.logo.height) / p.logo.width)
  }
  if (cover.date && p.date) {
    const t = cover.date
    lookLine(pdf, p, t, p.date, t.x * W, t.y * H, t.size * W, k, t.anchor === 'end' ? 'right' : 'left')
  }
  const kicker = words.kicker ?? cover.kicker?.text
  if (cover.kicker && kicker) {
    const t = cover.kicker
    lookLine(pdf, p, t, kicker, t.x * W, t.y * H, t.size * W, k)
  }
  const t = cover.title
  setLookFont(pdf, p, t.font)
  pdf.setFontSize(t.size * W * k)
  // A long title steps down until it fits three lines.
  let size = t.size * W
  let titleLines = lines(pdf, words.title, t.wrap * W)
  while (titleLines.length > 3 && size > t.size * W * 0.55) {
    size *= 0.9
    pdf.setFontSize(size * k)
    titleLines = lines(pdf, words.title, t.wrap * W)
  }
  const leading = (t.leading * W * size) / (t.size * W)
  let y = t.y * H
  titleLines.forEach((line, i) => lookLine(pdf, p, t, line, t.x * W, y + i * leading, size, k))
  y += (titleLines.length - 1) * leading
  const s = cover.subtitle
  if (s && words.subtitle) {
    y += s.y * H - t.y * H
    setLookFont(pdf, p, s.font)
    pdf.setFontSize(s.size * W * k)
    const subLines = lines(pdf, words.subtitle, s.wrap * W).slice(0, 4)
    subLines.forEach((line, i) => lookLine(pdf, p, s, line, s.x * W, y + i * s.leading * W, s.size * W, k))
    y += (subLines.length - 1) * s.leading * W
  }
  return y + (s?.leading ?? t.leading) * W
}

export interface RunningText {
  /** The running head: the report's title. */
  title: string
  n: number
  total: number
  /** The page's margins in document units: top, right, bottom, left. */
  margin: [number, number, number, number]
  head: boolean
  number: boolean
}

/**
 * A running page's head and foot in the look, inside the page's own margins: the mark and the title at the left of
 * the head, the page number at the right, a rule under them; a rule over the foot and the brand's line (its contact
 * or tagline) under it. Positions follow the brand's report page, scaled down to fit a margin narrower than its own.
 */
export function drawLookRunning(pdf: jsPDF, p: PreparedLook, page: Page, words: RunningText) {
  const { pageW: W, pageH: H, k } = page
  const [top, right, bottom, left] = words.margin
  const lp = p.look.page
  // The look's page is a portrait page: on a landscape page its sizes follow the shorter side.
  const S = Math.min(W, H)
  const ref = Math.max(W, H)
  if (words.head && top > 0) {
    const ruleY = (lp.headRule?.y ?? 0.08) * ref
    const f = Math.min(1, (top * 0.82) / ruleY)
    if (lp.bar) {
      pdf.setFillColor(...rgb(lp.bar.colour))
      pdf.rect(0, 0, W, top * 0.78, 'F')
    }
    const ink = lp.bar ? lp.bar.text : null
    let x = left
    const baseY = (lp.head?.y ?? lp.number?.y ?? 0.055) * ref * f
    if (lp.mark && p.mark) {
      const h = lp.mark.height * ref * f
      const w = (h * p.mark.width) / p.mark.height
      image(pdf, p.mark, left, lp.mark.y * ref * f, w, h)
      x = left + Math.max(w + 6 / k, ((lp.head?.x ?? lp.mark.x) - lp.mark.x) * S)
    }
    const numberText = `${words.n} / ${words.total}`
    let numberW = 0
    if (words.number && lp.number) {
      const t = ink ? { ...lp.number, colour: ink } : lp.number
      numberW = lookLine(pdf, p, t, numberText, W - right, baseY, lp.number.size * S, k, 'right')
    }
    if (lp.head) {
      const t = ink ? { ...lp.head, colour: ink } : lp.head
      const size = lp.head.size * S
      setLookFont(pdf, p, t.font)
      pdf.setFontSize(size * k)
      let text = t.caps ? words.title.toUpperCase() : words.title
      const room = W - right - numberW - 12 / k - x
      const width = (s: string) => pdf.getTextWidth(s) + Math.max(0, s.length - 1) * t.tracking * size
      while (text.length > 4 && width(text) > room) text = `${text.slice(0, -4).trimEnd()}...`
      lookLine(pdf, p, { ...t, caps: false }, text, x, baseY, size, k)
    }
    if (lp.headRule && !lp.bar) {
      pdf.setDrawColor(...rgb(lp.headRule.colour))
      pdf.setLineWidth(Math.max(0.5 / k, lp.headRule.width * S))
      pdf.line(left, ruleY * f, W - right, ruleY * f)
    }
  } else if (words.number && lp.number) {
    // A page without a head (a figure or sheet page) still numbers its foot.
    lookLine(
      pdf,
      p,
      lp.number,
      `${words.n} / ${words.total}`,
      W - right,
      H - bottom / 2,
      lp.number.size * S,
      k,
      'right',
    )
  }
  if (words.head && bottom > 0) {
    const ruleFromFoot = (1 - (lp.footRule?.y ?? 0.946)) * ref
    const g = Math.min(1, (bottom * 0.9) / ruleFromFoot)
    if (lp.footRule) {
      pdf.setDrawColor(...rgb(lp.footRule.colour))
      pdf.setLineWidth(Math.max(0.5 / k, lp.footRule.width * S))
      pdf.line(left, H - ruleFromFoot * g, W - right, H - ruleFromFoot * g)
    }
    if (lp.foot) lookLine(pdf, p, lp.foot, lp.foot.text, left, H - (1 - lp.foot.y) * ref * g, lp.foot.size * S, k)
  }
}

/** The section number the look prints over a section heading ("01"), or null when its pages carry none. */
export function drawLookKicker(
  pdf: jsPDF,
  p: PreparedLook,
  n: number,
  x: number,
  y: number,
  k: number,
  sizeUnits: number,
) {
  const t = p.look.page.kicker
  if (!t) return
  lookLine(pdf, p, t, String(n).padStart(2, '0'), x, y, sizeUnits, k)
}
