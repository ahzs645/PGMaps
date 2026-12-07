/**
 * A report look (`reportLook.ts`) as document-kit takes it, for a Word file: its colours as the theme's (headings,
 * captions, notes, running heads, the theme's own table look), and its document table design (`tableDesign`) laid over
 * a table the writer built, cell by cell, as the PDF draws it (`tableCell`). DOM-free; only document-kit's types.
 *
 * A table is restyled after it is built (`designedTable`), so a writer keeps its own columns, spans, sizes and
 * contents and draws PGMaps' tables when no look is given. A matrix keeps its class tints, marked cells and colour
 * strips, and takes the design's head, rules and labels, as in the PDF and the HTML (`reportLookCss.ts`).
 */
import type { Border, CellInput, RichText, TableBlock, TableCell, TableRow, TextStyle, ThemeInput } from 'document-kit'
import type { ExportBrand } from './model'
import { tableCell, tableDesign, type ReportLook, type TableDesign, type TableRule } from './reportLook'

/** The look a Word file is written in, with its design worked out once. */
export interface WordLook {
  look: ReportLook
  /** The look's table design; null keeps the writer's own tables. */
  design: TableDesign | null
}

export function wordLook(look: ReportLook | null | undefined): WordLook | null {
  return look ? { look, design: look.table ? tableDesign(look.table) : null } : null
}

/** A CSS colour (`#1A2B3C`) as Word takes it (`1a2b3c`). */
export const wordColour = (colour: string) => colour.replace(/^#/, '').toLowerCase()

const NONE: Border = { style: 'none' }
export const wordRule = (r: TableRule | undefined): Border =>
  r ? { style: 'single', width: r.pt, color: wordColour(r.colour) } : NONE

/** Small capitals are set no larger than this, as the PDF sets them (`LABEL_PT`). */
const LABEL_PT = 8

/**
 * The theme's colours in the look's: headings in its heading colour, captions, notes and running heads muted, and the
 * theme's own table look (a table the writer leaves to the theme) in the design's head and rules. Sizes, faces and
 * spacing stay the writer's: this goes over its theme (`overTheme`).
 */
export function wordTheme(w: WordLook, base: ThemeInput): ThemeInput {
  const c = w.look.colours
  const muted = wordColour(c.muted)
  const headings = (base.headings ?? []).map((h) => ({ ...h, color: wordColour(c.heading) }))
  const d = w.design
  return {
    ...base,
    title: { ...base.title, color: wordColour(c.heading) },
    subtitle: { ...base.subtitle, color: muted },
    headings,
    caption: { ...base.caption, color: muted },
    note: { ...base.note, color: muted },
    small: { ...base.small, color: muted },
    header: { ...base.header, color: muted },
    footer: { ...base.footer, color: muted },
    link: { ...base.link, color: wordColour(c.accent) },
    table: {
      ...base.table,
      ...(d
        ? {
            headerFill: d.header.fill ? wordColour(d.header.fill) : '',
            headerText: {
              ...base.table?.headerText,
              color: wordColour(d.header.colour),
              bold: d.header.bold,
              allCaps: d.header.label,
            },
            labelFill: d.first || !d.body.band ? '' : wordColour(d.body.band),
            outerBorder: wordRule(d.frame.outer),
            innerBorder: wordRule(d.body.rule),
          }
        : {}),
    },
  }
}

/** A run's or runs' own weight and colour taken off, so a cell's design sets them; italics, links and ticks stay. */
function plainRuns(content: RichText | null | undefined): RichText | null | undefined {
  if (content == null || typeof content === 'string') return content
  const one = (inline: unknown) => {
    if (!inline || typeof inline !== 'object' || (inline as { type?: string }).type !== 'text') return inline
    const rest = { ...(inline as { bold?: boolean; color?: string }) }
    delete rest.bold
    delete rest.color
    return rest
  }
  return (Array.isArray(content) ? content.map(one) : one(content)) as RichText
}

const asCell = (cell: CellInput): TableCell =>
  cell !== null && typeof cell === 'object' && !Array.isArray(cell) && !('type' in cell)
    ? (cell as TableCell)
    : { content: cell as RichText | null }

export interface DesignedTableOptions {
  /** The first column is a label column (a data table's first column, a matrix's row labels). */
  firstColumn?: boolean
  /** Fills that are the writer's own neutral head and label fills, replaced by the design's; any other stays. */
  neutral?: ReadonlySet<string>
  /** A fill that marks a label cell (a fields table's label column). */
  labelFill?: string
  /** A matrix: keep its tints, strips and marked cells. */
  matrix?: boolean
}

/** A table the writer built, in the look's table design (see the module comment). */
export function designedTable(table: TableBlock, w: WordLook | null, options: DesignedTableOptions = {}): TableBlock {
  const d = w?.design
  if (!d) return table
  const ink = wordColour(w.look.colours.ink)
  const neutral = options.neutral ?? new Set<string>()
  const n =
    table.columnWidths?.length ??
    Math.max(...table.rows.map((r) => r.cells.reduce<number>((s, c) => s + (asCell(c).colSpan ?? 1), 0)))
  const size = table.size ?? 9
  // `characterSpacing` (kit 14aae20 and later) tracks a label; an older kit leaves it out.
  const labelText = (spec: {
    colour: string
    label: boolean
    bold: boolean
  }): TextStyle & { characterSpacing?: number } =>
    spec.label
      ? {
          allCaps: true,
          bold: spec.bold,
          color: wordColour(spec.colour),
          size: Math.min(size, LABEL_PT),
          // Tracked as the brand's labels, as the PDF and the HTML track them.
          characterSpacing: Math.round(d.tracking * Math.min(size, LABEL_PT) * 100) / 100,
        }
      : { bold: spec.bold, color: wordColour(spec.colour) }
  let bodyIndex = 0
  const rows = table.rows.map((row, ri): TableRow => {
    const header = row.role === 'header'
    let col = 0
    const cells = row.cells.map((input): TableCell => {
      const cell = asCell(input)
      const span = Math.max(1, cell.colSpan ?? 1)
      const at = {
        header,
        firstRow: ri === 0,
        lastRow: ri === table.rows.length - 1,
        firstColumn: col === 0,
        lastColumn: col + span >= n,
        bodyIndex,
      }
      const first = col === 0
      col += span
      const e = tableCell(d, at)
      const own = cell.shading && !neutral.has(cell.shading.toLowerCase()) && options.matrix ? cell.shading : undefined
      // As the PDF sets them: a design's first-column style over the first column and the labels, or else a fields
      // table's labels bold in ink (`grid` keeps them on its light band) and a data table's first column as it is.
      const labelled = !header && !!options.labelFill && cell.shading === options.labelFill
      const label = labelled || (!header && !!d.first && !!options.firstColumn && first)
      const fill = own ?? (labelled && !d.first && d.body.band ? d.body.band : e.fill)
      const borders = {
        top: wordRule(e.top),
        bottom: wordRule(e.bottom),
        left: wordRule(e.left),
        right: wordRule(e.right),
        // A matrix's colour strips and the outline round a marked cell stay over the design's rules.
        ...(options.matrix ? cell.borders : {}),
      }
      const text: TextStyle | undefined = header
        ? labelText(d.header)
        : label
          ? d.first
            ? labelText(d.first)
            : { bold: true, color: ink }
          : cell.text
      const restyled = (header || label) && !own
      const flush = d.flush ? { ...(at.firstColumn ? { left: 0 } : {}), ...(at.lastColumn ? { right: 0 } : {}) } : {}
      const rest: TableCell = { ...cell }
      delete (rest as { shading?: string }).shading
      return {
        ...rest,
        ...(fill ? { shading: wordColour(fill) } : {}),
        borders,
        ...(text ? { text: { ...cell.text, ...text } } : {}),
        ...(restyled ? { content: plainRuns(cell.content) } : {}),
        ...(Object.keys(flush).length ? { padding: { ...cell.padding, ...flush } } : {}),
      }
    })
    if (!header) bodyIndex++
    return { ...row, cells }
  })
  return {
    ...table,
    rows,
    borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
  }
}

/**
 * A whole kit document in the look: its theme's colours and every table of its sections (a table's own fills kept
 * only where they are not the theme's) in the look's table design. For a document a recipe or a writer built without
 * the look in mind, such as the route card's report.
 */
export function brandedDocument<D extends { theme?: ThemeInput; sections: readonly { body: readonly unknown[] }[] }>(
  document: D,
  look: ReportLook | null,
): D {
  const w = wordLook(look)
  if (!w) return document
  const table = (block: unknown) =>
    block && typeof block === 'object' && (block as { type?: string }).type === 'table'
      ? designedTable(block as TableBlock, w)
      : block
  return {
    ...document,
    theme: wordTheme(w, document.theme ?? {}),
    sections: document.sections.map((section) => ({ ...section, body: section.body.map(table) })),
  }
}

/**
 * A face to embed, as document-kit's `NamedFont` (kit 14aae20 and later: `writeDocx`'s `embedFonts`, the layout's
 * `namedFonts`); stated here so this module also builds against a kit without it.
 */
export interface NamedFont {
  family: string
  bytes: Uint8Array | ArrayBuffer
  weight?: number
  style?: 'normal' | 'italic'
}

/** `writeDocx`'s options to embed the faces (`embedFonts`); typed loosely, as an older kit's options do not name it. */
export const embedding = (fonts: WordFonts | null | undefined): object => (fonts ? { embedFonts: fonts.faces } : {})

/** Whether a document-kit `docx` module embeds fonts (`fontEmbeddingReport` came with `embedFonts`). */
export const embedsFonts = (docx: object) => 'fontEmbeddingReport' in docx

/** The brand's faces for a Word file: the families its body and headings are set in, and the faces to embed. */
export interface WordFonts {
  body: string
  heading: string
  /** Embedded in the file (`writeDocx`'s `embedFonts`), so Word and the kit's layout draw them where installed or not. */
  faces: NamedFont[]
}

const bytesOf = (dataUrl: string) =>
  Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))

/** The export brand's faces for a Word file, with **Use brand fonts in PDF and Word** on; none otherwise. */
export function wordFonts(selected: ExportBrand | undefined): WordFonts | null {
  if (!selected?.pdfFonts) return null
  const t = selected.brand.profile.typography
  const families = new Set([t.body.family, t.heading.family])
  const faces = selected.brand.fonts
    .filter((f) => families.has(f.family))
    .map(
      (f): NamedFont => ({
        family: f.family,
        bytes: bytesOf(f.dataUrl),
        weight: f.weight,
        style: f.style === 'normal' ? 'normal' : 'italic',
      }),
    )
  return faces.length ? { body: t.body.family, heading: t.heading.family, faces } : null
}

/** A theme in the brand's faces: its body (and so its tables, notes and running heads) and its title and headings. */
export function fontTheme(base: ThemeInput, fonts: WordFonts | null): ThemeInput {
  if (!fonts) return base
  return {
    ...base,
    body: { ...base.body, font: fonts.body },
    title: { ...base.title, font: fonts.heading },
    headings: (base.headings ?? []).map((h) => ({ ...h, font: fonts.heading })),
  }
}
