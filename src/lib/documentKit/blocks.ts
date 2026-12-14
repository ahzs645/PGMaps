/**
 * What PGMaps' plain reports share as document-kit documents (`docs/document-kit.md`): one theme and the block model
 * written out as plain data, so a report states only its content. The legal review's summary and the bylaw screen's
 * parcel report are built from these; before, each wrote an HTML string with a stylesheet of its own.
 *
 * The kit's own builders (`document-kit`) return the same objects; they are written out here so a module kept free of
 * DOM and network access imports the kit's types alone and none of its code. DOM- and network-free.
 */
import type {
  Border,
  CellInput,
  HeadingBlock,
  LineBreak,
  ListBlock,
  ParagraphBlock,
  RichText,
  TableBlock,
  TextRun,
  TextStyle,
  ThemeInput,
} from 'document-kit'

export const REPORT_INK = '1a1a1a'
export const REPORT_MUTED = '666666'
export const REPORT_RULE = 'c9c9c9'
/** The size of a table's second lines, a source line and a report's limits. */
export const REPORT_SMALL = 9

/**
 * A plain report's type and page, over the kit's neutral theme: Arial, which the kit's layout draws in the open face
 * this build serves (`viaReportWordFonts.ts`), on letter paper with 0.75 inch margins. A brand's report look goes over
 * it (`src/branding/kitDocumentFiles.ts`: colours, table design, faces), so nothing here is a brand's.
 */
export const REPORT_THEME: ThemeInput = {
  body: { font: 'Arial', size: 10, color: REPORT_INK, after: 5, line: 1.25 },
  headings: [
    { size: 16, before: 0, after: 2 },
    { size: 11.5, before: 14, after: 4 },
    { size: 10, before: 9, after: 2 },
  ],
  note: { size: 9.5, color: '555555', after: 8 },
  small: { size: REPORT_SMALL, color: REPORT_MUTED, after: 4 },
  table: { size: 9.5, headerAlign: 'left' },
  page: { paper: 'letter', margins: { top: 54, right: 54, bottom: 54, left: 54, header: 28, footer: 28 } },
}

/** A hairline round a boxed paragraph, with room between it and the text. */
export const REPORT_BOX_RULE: Border = { style: 'single', width: 0.75, color: REPORT_RULE, space: 6 }

export const t = (text: string, style: TextStyle & { link?: string } = {}): TextRun => ({
  ...style,
  type: 'text',
  text,
})
export const b = (text: string, style: TextStyle = {}) => t(text, { ...style, bold: true })
export const small = (text: string, style: TextStyle = {}) => t(text, { size: REPORT_SMALL, ...style })
export const muted = (text: string, style: TextStyle = {}) => t(text, { color: REPORT_MUTED, ...style })
export const br: LineBreak = { type: 'break' }
/** A link; a target that is not an `http(s)` address prints as its label alone. */
export const link = (label: string, url: string, style: TextStyle = {}) =>
  /^https?:\/\//i.test(url) ? t(label, { ...style, link: url }) : t(label, style)
export const p = (
  content: RichText,
  options: Partial<Omit<ParagraphBlock, 'type' | 'content'>> = {},
): ParagraphBlock => ({ ...options, type: 'paragraph', content })
export const heading = (level: HeadingBlock['level'], content: string): HeadingBlock => ({
  type: 'heading',
  level,
  content,
})
export const list = (items: readonly RichText[], ordered = false): ListBlock => ({ type: 'list', ordered, items })
/** A line saying a part of the report holds nothing. */
export const none = (text: string) => p(t(text, { italic: true, color: REPORT_MUTED }))
/**
 * A table with a head row, the columns sharing the width as `widths`. A row may break across pages: kept whole, a row
 * taller than what a page had left stranded the head row at the foot of the page before it.
 */
export const table = (
  head: readonly string[],
  rows: readonly (readonly CellInput[])[],
  widths: readonly number[],
): TableBlock => ({
  type: 'table',
  columnWidths: widths,
  rows: [{ role: 'header', cells: head }, ...rows.map((cells) => ({ cells }))],
})
/** Links on one line, parted by a middle dot. */
export const linkLine = (links: readonly { label: string; url: string }[], style: TextStyle = {}): TextRun[] =>
  links.flatMap((s, i) => [...(i ? [t(' · ', style)] : []), link(s.label, s.url, style)])
