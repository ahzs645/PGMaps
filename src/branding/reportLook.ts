/**
 * A report look: how a brand dresses a long report (its cover, running head and foot, section headings and table
 * heads), read from the brand's own Brandkit templates so a report printed by PGMaps looks like the brand's other
 * documents. DOM-free: the importer derives it once from the pack's `brand.json` (`reportLookFromBrand`), it is
 * kept with the brand record (`parseReportLook`) and the PDF writers draw it (`reportLookPdf.ts`).
 *
 * Where it comes from, in order:
 * - **templates**: the brand's `report-cover` and `report-page` templates (else `proposal-cover-a4` and
 *   `letterhead-continuation`). Positions are kept as fractions of the template's page, so they fit any paper. The
 *   cover's artwork is the template's own shapes (its ground and paths), never its text or logo, which the report
 *   sets itself.
 * - **publication style**: a brand with `publications` but no report templates gets the cover its style names
 *   (`band` on the primary colour, `field` on the light colour, `sheet` on paper) and its running design.
 * - **colours**: any other brand: the light colour as the cover ground, the logo top left, ink headings.
 *
 * Tables follow the brand's document table design (`documentation.tables.style`, one of brandkit's eight: `grid`,
 * `ruled`, `ledger`, `panel`, `accent`, `sheet`, `banded`, `card`), else its publication style's, else `grid`, in the
 * colours brandkit's document profile gives them, so a table in a PGMaps report reads as one in the brand's own
 * documents (`tableDesign`, after brandkit's `src/export/table-styles.js`).
 *
 * Only geometry, colours and short labels are kept; nothing is fetched, and placeholder text ("[Contact details]")
 * never prints.
 */
import { list, object, oneOf, text } from '../lib/jsonGuards'
import { parseLogo, type BrandLogo, type BrandProfile } from './model'

export const REPORT_LOOK_SCHEMA = 'pgmaps/report-look/1'
export type LookFont = 'body' | 'heading' | 'label'
/** A line of text placed on the page: positions and size are fractions of the page's width (x, size) and height (y). */
export interface LookText {
  x: number
  y: number
  size: number
  colour: string
  font: LookFont
  caps: boolean
  /** Letter spacing, em. */
  tracking: number
  anchor: 'start' | 'end'
}
export interface LookBlockText extends LookText {
  /** Line spacing and wrap width, fractions of the page's width. */
  leading: number
  wrap: number
}
export interface LookRule {
  y: number
  colour: string
  /** Stroke width, fraction of the page's width. */
  width: number
}
/** Brandkit's table designs (`documentation.tables.style`). */
export const TABLE_STYLES = ['grid', 'ruled', 'ledger', 'panel', 'accent', 'sheet', 'banded', 'card'] as const
export type TableStyle = (typeof TABLE_STYLES)[number]
/** A brand's table design and the document colours it is drawn in (brandkit's document profile roles). */
export interface LookTable {
  style: TableStyle
  colours: {
    ink: string
    muted: string
    accent: string
    paper: string
    light: string
    line: string
    reverse: string
    /** A `grid` table's head row and its text (`tableHeader`, `tableHeaderText`). */
    header: string
    headerText: string
  }
  /** Letter spacing of the small-capital labels a design sets its head in, em. */
  tracking: number
}
export interface ReportLook {
  schema: typeof REPORT_LOOK_SCHEMA
  source: 'templates' | 'publication' | 'colours'
  cover: {
    ground: string
    /** The cover's shapes as a full-page SVG (the template's viewBox), no text and no logo. */
    art: BrandLogo | null
    logo: { x: number; y: number; width: number; variant: 'primary' | 'black' | 'reverse' } | null
    date: LookText | null
    /** The small line over the title ("REPORT"): the template's own word when it is not a placeholder. */
    kicker: (LookText & { text: string }) | null
    title: LookBlockText
    subtitle: LookBlockText | null
    /** A band of the accent colour across the foot (publication `band`), fraction of the page's height. */
    band: { colour: string; height: number } | null
  }
  page: {
    /** The brand's symbol (or, without one, the logo) at the head of each running page. */
    mark: { x: number; y: number; height: number } | null
    head: LookText | null
    number: LookText | null
    headRule: LookRule | null
    footRule: LookRule | null
    foot: (LookText & { text: string }) | null
    /** The section number over each section heading ("01"), when the brand's pages carry one. */
    kicker: LookText | null
    /** A coloured bar behind the running head (publication `bar`). */
    bar: { colour: string; text: string } | null
  }
  symbol: BrandLogo | null
  colours: {
    ink: string
    muted: string
    heading: string
    /** Table rules and hairlines. */
    rule: string
    /** Table heads and callouts. */
    fill: string
    accent: string
  }
  /** The brand's table design; a look stored before tables were read has none and keeps PGMaps' tables. */
  table?: LookTable
}

type Json = Record<string, unknown>
const HEX = /^#[\da-f]{6}$/i
const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const round = (v: number) => Math.round(v * 1e5) / 1e5
/** A bracketed placeholder ("[Report title]", "[MONTH YEAR]"). */
const placeholder = (value: unknown) => typeof value !== 'string' || /\[[^\]]*\]/.test(value) || !value.trim()
/** The words of a template line that are not placeholders: "[Contact details] · 1stform.ca" → "1stform.ca". */
export function fixedWords(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .split(/\s*[·|•]\s*/)
    .filter((part) => part.trim() && !/\[[^\]]*\]|\{[^}]*\}/.test(part))
    .join(' · ')
    .trim()
}

/** A palette key, a colour role or a hex colour as `#rrggbb`. */
export function brandColour(brand: Json, key: unknown, fallback: string): string {
  if (typeof key !== 'string') return fallback
  if (HEX.test(key)) return key.toUpperCase()
  if (/^#[\da-f]{3}$/i.test(key)) return ('#' + [...key.slice(1)].map((c) => c + c).join('')).toUpperCase()
  const colours = (brand.colours ?? {}) as Json
  const roles = (brand.roles ?? {}) as Json
  const direct = colours[key]
  if (typeof direct === 'string' && HEX.test(direct)) return direct.toUpperCase()
  const role = roles[key]
  if (typeof role === 'string') return brandColour({ colours }, role, fallback)
  return fallback
}

/** Which supplied logo a template's logo colour asks for: the primary artwork, the black or the reverse (white). */
export function logoVariant(colour: string, primary: string): 'primary' | 'black' | 'reverse' {
  if (colour.toUpperCase() === primary.toUpperCase()) return 'primary'
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5 ? 'black' : 'reverse'
}

const fontOf = (value: unknown): LookFont =>
  value === 'label' ? 'label' : value === 'display' || value === 'heading' || value === 'bold' ? 'heading' : 'body'

function textOf(brand: Json, e: Json, w: number, h: number, fallback: string): LookText {
  const size = num(e.size, 12)
  return {
    x: round(num(e.x) / w),
    y: round(num(e.y) / h),
    size: round(size / w),
    colour: brandColour(brand, e.colour, fallback),
    font: fontOf(e.font),
    caps: e.caps === true || (typeof e.text === 'string' && /[A-Z]/.test(e.text) && e.text === e.text.toUpperCase()),
    // Brandkit gives tracking in pixels at the element's size.
    tracking: round(num(e.tracking) / size),
    anchor: e.anchor === 'end' ? 'end' : 'start',
  }
}

function blockOf(brand: Json, e: Json, x: number, y: number, w: number, h: number, fallback: string): LookBlockText {
  const size = num(e.size, 12)
  return {
    ...textOf(brand, { ...e, x, y }, w, h, fallback),
    leading: round(num(e.leading, size * 1.2) / w),
    wrap: round(num(e.wrap, w - 2 * x) / w),
  }
}

/** The element with this id, in a flow or on its own, with the position it starts at. */
function findText(elements: Json[], pattern: RegExp): { e: Json; x: number; y: number } | null {
  for (const e of elements) {
    if (typeof e.id === 'string' && pattern.test(e.id) && (e.type === 'text' || e.type === 'paragraph'))
      return { e, x: num(e.x), y: num(e.y) }
    if (e.type === 'flow' && Array.isArray(e.items)) {
      // A flow sets each item a `gap` below the baseline of the one before (one line each, as placed here).
      let y = num(e.y)
      for (const [i, raw] of e.items.entries()) {
        const item = raw as Json
        if (i > 0) y += num(item.gap, num(item.leading, num(item.size, 12) * 1.2))
        if (typeof item.id === 'string' && pattern.test(item.id)) return { e: item, x: num(e.x), y }
      }
    }
  }
  return null
}

const attr = (value: string) => value.replace(/[^\w\s.,#-]/g, '')

/** The template's shapes (ground, paths, rectangles, circles, lines) as a full-page SVG; never its text or logo. */
export function templateArt(brand: Json, template: Json): BrandLogo | null {
  const w = num(template.width),
    h = num(template.height)
  if (!(w > 0 && h > 0)) return null
  const shapes: string[] = []
  const paint = (e: Json, key: 'fill' | 'stroke') =>
    e[key] === undefined || e[key] === 'none' ? 'none' : brandColour(brand, e[key], 'none')
  for (const raw of (template.elements as unknown[]) ?? []) {
    const e = raw as Json
    const opacity = typeof e.opacity === 'number' ? ` opacity="${round(e.opacity)}"` : ''
    const stroke =
      paint(e, 'stroke') === 'none'
        ? ''
        : ` stroke="${paint(e, 'stroke')}" stroke-width="${round(num(e.strokeWidth, 1))}"`
    if (e.type === 'background')
      shapes.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="${paint(e, 'fill')}"/>`)
    else if (e.type === 'path' && typeof e.d === 'string' && /^[\s\d.,+eE\-MmLlHhVvCcSsQqTtAaZz]+$/.test(e.d)) {
      // A rule drawn with only a stroke is the template's chrome (a header rule), which the report draws itself.
      if (paint(e, 'fill') === 'none') continue
      shapes.push(`<path d="${attr(e.d)}" fill="${paint(e, 'fill')}"${stroke}${opacity}/>`)
    } else if (e.type === 'rect')
      shapes.push(
        `<rect x="${round(num(e.x))}" y="${round(num(e.y))}" width="${round(num(e.width))}" height="${round(num(e.height))}" fill="${paint(e, 'fill')}"${stroke}${opacity}/>`,
      )
    else if (e.type === 'circle')
      shapes.push(
        `<circle cx="${round(num(e.cx ?? e.x))}" cy="${round(num(e.cy ?? e.y))}" r="${round(num(e.r))}" fill="${paint(e, 'fill')}"${stroke}${opacity}/>`,
      )
  }
  if (shapes.length < 2) return null
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${shapes.join('')}</svg>`
  try {
    return parseLogo({ svg, viewBox: [0, 0, w, h] })
  } catch {
    return null
  }
}

const templateById = (brand: Json, ids: readonly string[]): Json | null => {
  const templates = Array.isArray(brand.templates) ? (brand.templates as Json[]) : []
  for (const id of ids) {
    const found = templates.find((t) => t && t.id === id && Array.isArray(t.elements))
    if (found) return found
  }
  return null
}

const COVER_IDS = ['report-cover', 'proposal-cover-a4', 'proposal-cover', 'presentation-cover']
const PAGE_IDS = ['report-page', 'proposal-section-page', 'letterhead-continuation']

/** The look a brand's colours alone give: a light cover with the logo top left, ink headings and hairline tables. */
export function coloursLook(
  profile: Pick<BrandProfile, 'colours'>,
  options: { tagline?: string; symbol?: BrandLogo | null } = {},
): ReportLook {
  const c = profile.colours
  const label = (x: number, y: number, anchor: 'start' | 'end' = 'start'): LookText => ({
    x,
    y,
    size: 0.0139,
    colour: c.muted,
    font: 'label',
    caps: true,
    tracking: 0.08,
    anchor,
  })
  return {
    schema: REPORT_LOOK_SCHEMA,
    source: 'colours',
    cover: {
      ground: c.light,
      art: null,
      logo: { x: 0.078, y: 0.052, width: 0.19, variant: 'primary' },
      date: label(0.922, 0.087, 'end'),
      kicker: { ...label(0.078, 0.29), text: 'Report' },
      title: {
        ...label(0.078, 0.365),
        size: 0.06,
        colour: c.ink,
        font: 'heading',
        caps: false,
        tracking: -0.02,
        leading: 0.068,
        wrap: 0.8,
      },
      subtitle: {
        ...label(0.078, 0.41),
        size: 0.024,
        font: 'body',
        caps: false,
        tracking: 0,
        leading: 0.034,
        wrap: 0.72,
      },
      band: { colour: c.primary, height: 0.018 },
    },
    page: {
      mark: { x: 0.078, y: 0.037, height: 0.025 },
      head: { ...label(0.126, 0.055) },
      number: label(0.922, 0.055, 'end'),
      headRule: { y: 0.08, colour: c.rule, width: 0.0013 },
      footRule: { y: 0.946, colour: c.rule, width: 0.0013 },
      foot: options.tagline ? { ...label(0.078, 0.974), caps: false, text: options.tagline } : null,
      kicker: label(0.078, 0),
      bar: null,
    },
    symbol: options.symbol ?? null,
    colours: { ink: c.ink, muted: c.muted, heading: c.ink, rule: c.line, fill: c.light, accent: c.primary },
    table: lookTable({}, profile),
  }
}

/** Brandkit's document colour roles (`documentProfile`): the key a brand overrides, and the role it defaults to. */
const TABLE_ROLES = {
  ink: ['ink', 'ink'],
  muted: ['muted', 'muted'],
  accent: ['accent', 'primary'],
  paper: ['paper', 'paper'],
  light: ['light', 'light'],
  line: ['line', 'line'],
  reverse: ['reverse', 'reverse'],
  header: ['tableHeader', 'ink'],
  headerText: ['tableHeaderText', 'reverse'],
} as const

/** The table design a publication style implies when the brand names none (brandkit's `page.table`, else by look). */
function publicationTable(brand: Json): TableStyle | undefined {
  const pubs = brand.publications as Json | undefined
  if (!pubs || !Array.isArray(pubs.styles)) return undefined
  const styles = pubs.styles as Json[]
  const page = ((styles.find((s) => s.id === pubs.style) ?? styles[0])?.page ?? {}) as Json
  if (TABLE_STYLES.includes(page.table as TableStyle)) return page.table as TableStyle
  return ({ ruled: 'sheet', solid: 'banded', card: 'card' } as const)[String(page.look ?? 'ruled')] as TableStyle
}

/** A brand's table design: `documentation.tables.style`, else `fallback`, else `grid`, in its document colours. */
export function lookTable(input: unknown, profile: Pick<BrandProfile, 'colours'>, fallback?: TableStyle): LookTable {
  const brand = (input && typeof input === 'object' ? input : {}) as Json
  const doc = (brand.documentation ?? {}) as Json
  const over = (doc.colours ?? {}) as Json
  const roles = (brand.roles ?? {}) as Json
  const p = profile.colours as unknown as Record<string, string>
  const colours = Object.fromEntries(
    Object.entries(TABLE_ROLES).map(([key, [name, role]]) => {
      const fallbackColour = HEX.test(p[role] ?? '')
        ? p[role].toUpperCase()
        : role === 'reverse' || role === 'paper'
          ? '#FFFFFF'
          : '#000000'
      return [key, brandColour(brand, over[name] ?? roles[role] ?? role, fallbackColour)]
    }),
  ) as LookTable['colours']
  const asked = (doc.tables as Json | undefined)?.style
  const style = TABLE_STYLES.includes(asked as TableStyle) ? (asked as TableStyle) : (fallback ?? 'grid')
  const labels = ((brand.typography ?? {}) as Json).labels as Json | undefined
  return { style, colours, tracking: round(Math.min(0.3, Math.max(0.06, num(labels?.trackingEm)))) }
}

export interface TableRule {
  /** Points. */
  pt: number
  colour: string
}
interface TableText {
  colour: string
  /** Set as a label: small capitals, tracked. */
  label: boolean
  bold: boolean
}
/** How a table is drawn: who is ruled, filled and set in which style (brandkit's `tableLook`). */
export interface TableDesign {
  style: TableStyle
  header: TableText & { fill?: string; rule?: TableRule }
  body: { rule?: TableRule; band?: string; fill?: string }
  /** The first column of the body (and a form's label column); null keeps it as body text. */
  first: TableText | null
  frame: { top?: TableRule; bottom?: TableRule; outer?: TableRule; vertical?: TableRule }
  /** The first column's text on the text's left edge and the last column's on its right, as body text is. */
  flush: boolean
  /** A table on its own ground, its last row unruled. */
  ground?: string
  tracking: number
}

const luminance = (value: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** A table design drawn from a look's table (`lookTable`), as brandkit's Word and HTML exporters draw it. */
export function tableDesign(t: LookTable): TableDesign {
  const c = t.colours
  const r = (pt: number, colour: string): TableRule => ({ pt, colour })
  const label = (colour: string): TableText => ({ colour, label: true, bold: false })
  const strong: TableText = { colour: c.ink, label: false, bold: true }
  const base = { style: t.style, tracking: t.tracking, flush: false, frame: {}, first: strong }
  switch (t.style) {
    case 'ruled':
      return { ...base, header: { ...label(c.muted), rule: r(1, c.ink) }, body: { rule: r(0.5, c.line) }, flush: true }
    case 'ledger':
      return {
        ...base,
        header: { ...label(c.ink), rule: r(0.5, c.ink) },
        body: { rule: r(0.5, c.line) },
        first: label(c.muted),
        frame: { top: r(1.5, c.ink), bottom: r(1.5, c.ink) },
        flush: true,
      }
    case 'panel': {
      // A ground the eye can see on the page: the light role, or the line role where light is all but white.
      const ground = contrast(c.light, c.paper) >= 1.15 ? c.light : c.line
      return {
        ...base,
        header: { ...label(c.muted), fill: ground, rule: r(2, c.paper) },
        body: { fill: ground, rule: r(1.5, c.paper) },
        ground,
      }
    }
    case 'accent':
      return {
        ...base,
        header: { ...label(contrast(c.reverse, c.accent) >= 4.5 ? c.reverse : c.ink), fill: c.accent },
        body: { rule: r(0.5, c.line) },
        frame: { bottom: r(1, c.accent) },
      }
    case 'sheet':
      return {
        ...base,
        header: label(c.muted),
        body: { rule: r(0.75, c.line) },
        frame: { top: r(0.75, c.ink), bottom: r(0.75, c.ink) },
        flush: true,
      }
    case 'banded':
      return { ...base, header: { ...label(c.reverse), fill: c.accent }, body: { band: c.light } }
    case 'card':
      return {
        ...base,
        header: { ...label(c.muted), fill: c.reverse, rule: r(0.75, c.line) },
        body: { fill: c.reverse, rule: r(0.75, c.line) },
        frame: { outer: r(0.75, c.line) },
        ground: c.reverse,
      }
    default:
      return {
        ...base,
        header: { colour: c.headerText, label: false, bold: true, fill: c.header },
        body: { band: c.light, rule: r(0.5, c.line) },
        first: null,
        frame: { outer: r(0.5, c.line), vertical: r(0.5, c.line) },
      }
  }
}

export interface TableCellAt {
  header: boolean
  firstRow: boolean
  lastRow: boolean
  firstColumn: boolean
  lastColumn: boolean
  /** The body row's index (banding); ignored for a head row. */
  bodyIndex: number
}
/** A cell's fill and edges in a design (brandkit's `publicationCell`). */
export function tableCell(d: TableDesign, at: TableCellAt) {
  const f = d.frame
  return {
    fill: at.header ? d.header.fill : d.body.band && at.bodyIndex % 2 ? d.body.band : d.body.fill,
    top: at.firstRow ? (f.top ?? f.outer) : undefined,
    bottom: at.header
      ? (d.header.rule ?? d.body.rule)
      : at.lastRow
        ? (f.bottom ?? f.outer ?? (d.ground ? undefined : d.body.rule))
        : d.body.rule,
    left: at.firstColumn ? f.outer : f.vertical,
    right: at.lastColumn ? f.outer : undefined,
  }
}

/** A brand's `publications` style, in the words of brandkit's publication system (`docs/brand-schema.md`). */
function publicationLook(brand: Json, base: ReportLook, profile: Pick<BrandProfile, 'colours'>): ReportLook | null {
  const pubs = brand.publications as Json | undefined
  if (!pubs || !Array.isArray(pubs.styles)) return null
  const styles = pubs.styles as Json[]
  const style = styles.find((s) => s.id === pubs.style) ?? styles[0]
  if (!style) return null
  const c = profile.colours
  const cover = ((style.cover as Json | undefined)?.design ?? 'field') as string
  const running = ((style.page as Json | undefined)?.running ?? 'plain') as string
  const look = structuredClone(base)
  look.source = 'publication'
  if (cover === 'band') {
    look.cover.ground = c.primary
    look.cover.logo = look.cover.logo && { ...look.cover.logo, variant: 'reverse' }
    for (const t of [look.cover.title, look.cover.subtitle, look.cover.kicker, look.cover.date])
      if (t) t.colour = c.reverse
    look.cover.band = { colour: c.light, height: 0.03 }
  } else if (cover === 'sheet') {
    look.cover.ground = c.paper
    look.cover.band = null
  }
  if (running === 'bar') look.page.bar = { colour: c.primary, text: c.reverse }
  return look
}

export interface BrandArtwork {
  /** The brand's symbol as an outlined SVG in this colour, or null when the brand keeps its logo whole. */
  symbol?: (colour: string) => BrandLogo | null
}

/**
 * The look a source `brand.json` gives its reports (see the module comment). `profile` is the consumer profile made
 * from the same brand. Never throws: a template it cannot read gives the colours look.
 */
export function reportLookFromBrand(
  input: unknown,
  profile: Pick<BrandProfile, 'colours'>,
  artwork: BrandArtwork = {},
): ReportLook {
  const brand = (input && typeof input === 'object' ? input : {}) as Json
  const copy = (brand.copy ?? {}) as Json
  const tagline = typeof copy.tagline === 'string' ? copy.tagline.slice(0, 200) : undefined
  const symbolFor = (colour: string) => {
    try {
      return artwork.symbol?.(colour) ?? null
    } catch {
      return null
    }
  }
  const base = coloursLook(profile, { tagline, symbol: symbolFor(profile.colours.ink) })
  try {
    base.table = lookTable(brand, profile, publicationTable(brand))
  } catch {
    // The colours' grid stays.
  }
  const coverT = templateById(brand, COVER_IDS)
  const pageT = templateById(brand, PAGE_IDS)
  if (!coverT && !pageT) return publicationLook(brand, base, profile) ?? base
  const c = profile.colours
  const look = structuredClone(base)
  look.source = 'templates'
  try {
    if (coverT) {
      const w = num(coverT.width, 794),
        h = num(coverT.height, 1123)
      const elements = coverT.elements as Json[]
      const ground = elements.find((e) => e.type === 'background')
      look.cover.ground = brandColour(brand, ground?.fill, c.light)
      look.cover.art = templateArt(brand, coverT)
      look.cover.band = null
      const logo = elements.find((e) => e.type === 'logo')
      if (logo) {
        const colour = brandColour(brand, logo.colour, c.ink)
        const variant = logoVariant(colour, c.primary)
        look.cover.logo = {
          x: round(num(logo.x) / w),
          y: round(num(logo.y) / h),
          width: round(num(logo.width, 150) / w),
          variant,
        }
      } else look.cover.logo = null
      const date = findText(elements, /date/)
      look.cover.date = date ? textOf(brand, { ...date.e, x: date.x, y: date.y }, w, h, c.muted) : null
      const kicker = findText(elements, /type|kicker|kind/)
      look.cover.kicker = kicker
        ? {
            ...textOf(brand, { ...kicker.e, x: kicker.x, y: kicker.y }, w, h, c.muted),
            text: placeholder(kicker.e.text) ? 'Report' : String(kicker.e.text).slice(0, 60),
          }
        : null
      const title = findText(elements, /^(?!.*subtitle).*(?:title|project-name)$/)
      if (title) look.cover.title = blockOf(brand, title.e, title.x, title.y, w, h, c.ink)
      const subtitle = findText(elements, /subtitle|client|prepared/)
      look.cover.subtitle = subtitle ? blockOf(brand, subtitle.e, subtitle.x, subtitle.y, w, h, c.muted) : null
      if (title && look.cover.subtitle && look.cover.subtitle.y <= look.cover.title.y)
        look.cover.subtitle.y = look.cover.title.y + look.cover.title.leading * (w / h) * 1.6
    }
    if (pageT) {
      const w = num(pageT.width, 794),
        h = num(pageT.height, 1123)
      const elements = pageT.elements as Json[]
      const mark = elements.find((e) => e.type === 'symbol' || e.type === 'logo')
      look.page.mark = mark
        ? {
            x: round(num(mark.x) / w),
            y: round(num(mark.y) / h),
            height: round(num(mark.height, num(mark.width, 120) / 4) / h),
          }
        : null
      if (mark) look.symbol = symbolFor(brandColour(brand, mark.colour, c.ink)) ?? look.symbol
      const head = findText(elements, /title|recipient|running/)
      look.page.head = head ? textOf(brand, { ...head.e, x: head.x, y: head.y }, w, h, c.muted) : null
      if (look.page.head && head?.e.caps === true) look.page.head.caps = true
      const number = findText(elements, /page/)
      look.page.number = number ? textOf(brand, { ...number.e, x: number.x, y: number.y }, w, h, c.muted) : null
      // A text with no id that composes the page number ("{name} · Page {page-number}") is the running head.
      const composed = elements.find((e) => e.type === 'text' && typeof e.compose === 'string')
      if (!look.page.head && !look.page.number && composed) look.page.number = textOf(brand, composed, w, h, c.muted)
      const rules = elements
        .filter((e) => e.type === 'path' && typeof e.d === 'string' && /^M\s*[\d.]+\s+[\d.]+\s*H/.test(e.d))
        .map((e) => ({
          y: num(Number(/^M\s*[\d.]+\s+([\d.]+)/.exec(e.d as string)?.[1])) / h,
          colour: brandColour(brand, e.stroke, c.rule),
          width: round(num(e.strokeWidth, 1) / w),
        }))
        .sort((a, b) => a.y - b.y)
      look.page.headRule = rules.find((r) => r.y < 0.5) ?? null
      look.page.footRule = [...rules].reverse().find((r) => r.y >= 0.5) ?? null
      for (const r of [look.page.headRule, look.page.footRule]) if (r) r.y = round(r.y)
      const foot = findText(elements, /footer|contact/)
      const footText = fixedWords(foot?.e.text) || tagline || ''
      look.page.foot =
        foot && footText
          ? { ...textOf(brand, { ...foot.e, x: foot.x, y: foot.y }, w, h, c.muted), text: footText }
          : null
      const kicker = findText(elements, /kicker/)
      look.page.kicker = kicker ? textOf(brand, { ...kicker.e, x: kicker.x, y: 0 }, w, h, c.muted) : null
      const heading = findText(elements, /section-title|heading/)
      if (heading) look.colours.heading = brandColour(brand, heading.e.colour, c.ink)
    }
  } catch {
    return base
  }
  return look
}

// ---------------------------------------------------------------------------------------------------------------------
// Storage

const fraction = (v: unknown, label: string, min = -0.5, max = 1.5) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw Error(`${label} is out of range.`)
  return v
}
const colour = (v: unknown, label: string) => {
  const value = text(v, label, 7)
  if (!HEX.test(value)) throw Error(`${label} must be a six-digit hex colour.`)
  return value
}
function lookText(v: unknown, label: string): LookText {
  const t = object(v, label)
  return {
    x: fraction(t.x, label),
    y: fraction(t.y, label),
    size: fraction(t.size, label, 0, 0.3),
    colour: colour(t.colour, label),
    font: oneOf(t.font, label, ['body', 'heading', 'label'] as const),
    caps: t.caps === true,
    tracking: fraction(t.tracking, label, -0.5, 1),
    anchor: oneOf(t.anchor, label, ['start', 'end'] as const),
  }
}
const withText = (v: unknown, label: string) => ({
  ...lookText(v, label),
  text: text((v as Json).text, label, 200),
})
const block = (v: unknown, label: string): LookBlockText => ({
  ...lookText(v, label),
  leading: fraction((v as Json).leading, label, 0, 0.5),
  wrap: fraction((v as Json).wrap, label, 0.05, 1),
})
const rule = (v: unknown, label: string): LookRule => {
  const r = object(v, label)
  return { y: fraction(r.y, label), colour: colour(r.colour, label), width: fraction(r.width, label, 0, 0.05) }
}
const maybe = <T>(v: unknown, parse: (v: unknown) => T): T | null => (v === null || v === undefined ? null : parse(v))
const svg = (v: unknown) => {
  const s = object(v, 'look artwork')
  return parseLogo({ svg: s.svg, viewBox: list(s.viewBox, 'look viewBox', 4, 4) })
}

/** A stored look, checked as untrusted (it comes back from browser storage). */
export function parseReportLook(input: unknown): ReportLook {
  const l = object(input, 'report look')
  oneOf(l.schema, 'report look schema', [REPORT_LOOK_SCHEMA])
  const cover = object(l.cover, 'look cover'),
    page = object(l.page, 'look page'),
    colours = object(l.colours, 'look colours')
  return {
    schema: REPORT_LOOK_SCHEMA,
    source: oneOf(l.source, 'look source', ['templates', 'publication', 'colours'] as const),
    cover: {
      ground: colour(cover.ground, 'cover ground'),
      art: maybe(cover.art, svg),
      logo: maybe(cover.logo, (v) => {
        const g = object(v, 'cover logo')
        return {
          x: fraction(g.x, 'cover logo'),
          y: fraction(g.y, 'cover logo'),
          width: fraction(g.width, 'cover logo', 0.01, 1),
          variant: oneOf(g.variant, 'cover logo', ['primary', 'black', 'reverse'] as const),
        }
      }),
      date: maybe(cover.date, (v) => lookText(v, 'cover date')),
      kicker: maybe(cover.kicker, (v) => withText(v, 'cover kicker')),
      title: block(cover.title, 'cover title'),
      subtitle: maybe(cover.subtitle, (v) => block(v, 'cover subtitle')),
      band: maybe(cover.band, (v) => {
        const b = object(v, 'cover band')
        return { colour: colour(b.colour, 'cover band'), height: fraction(b.height, 'cover band', 0, 0.5) }
      }),
    },
    page: {
      mark: maybe(page.mark, (v) => {
        const m = object(v, 'page mark')
        return {
          x: fraction(m.x, 'page mark'),
          y: fraction(m.y, 'page mark'),
          height: fraction(m.height, 'page mark', 0.001, 0.2),
        }
      }),
      head: maybe(page.head, (v) => lookText(v, 'running head')),
      number: maybe(page.number, (v) => lookText(v, 'page number')),
      headRule: maybe(page.headRule, (v) => rule(v, 'head rule')),
      footRule: maybe(page.footRule, (v) => rule(v, 'foot rule')),
      foot: maybe(page.foot, (v) => withText(v, 'running foot')),
      kicker: maybe(page.kicker, (v) => lookText(v, 'section kicker')),
      bar: maybe(page.bar, (v) => {
        const b = object(v, 'running bar')
        return { colour: colour(b.colour, 'running bar'), text: colour(b.text, 'running bar') }
      }),
    },
    symbol: maybe(l.symbol, svg),
    colours: {
      ink: colour(colours.ink, 'look ink'),
      muted: colour(colours.muted, 'look muted'),
      heading: colour(colours.heading, 'look heading'),
      rule: colour(colours.rule, 'look rule'),
      fill: colour(colours.fill, 'look fill'),
      accent: colour(colours.accent, 'look accent'),
    },
    ...(l.table === undefined || l.table === null ? {} : { table: parseLookTable(l.table) }),
  }
}

function parseLookTable(v: unknown): LookTable {
  const t = object(v, 'look table')
  const c = object(t.colours, 'look table colours')
  return {
    style: oneOf(t.style, 'look table style', TABLE_STYLES),
    colours: Object.fromEntries(
      Object.keys(TABLE_ROLES).map((key) => [key, colour(c[key], `look table ${key}`)]),
    ) as LookTable['colours'],
    tracking: fraction(t.tracking, 'look table tracking', 0, 0.3),
  }
}

/**
 * The look an export brand prints its reports in: its template look, or its colours'; none with **Report look** off
 * (a brand given without the setting prints in its look, as `brandedHtml` dresses it).
 */
export function exportLook(
  selected: { brand: { look?: ReportLook; profile: Pick<BrandProfile, 'colours'> }; reportLook?: boolean } | undefined,
): ReportLook | null {
  return selected && selected.reportLook !== false ? (selected.brand.look ?? coloursLook(selected.brand.profile)) : null
}
