/**
 * A report look (`reportLook.ts`) as CSS for a downloaded HTML report: its tables in the brand's document table design
 * (`tableDesign`, the same rules the PDF and Word writers draw), headings in its heading colour, section numbers over
 * them when its report page carries one, and notes and captions in its muted colour. DOM-free.
 *
 * The rules are added after the report's own stylesheet and marked `!important`, so they restyle any report's tables
 * whatever its own selectors. A table marked `data-brand-skip`, the VIA's form layouts (`form-grid`, `answer-box`), its
 * partial-cut class poster (`class-grid`) and drawing sheets (`.sheet`) keep their own; a matrix keeps its class tints
 * and marked cells, and takes only the design's head, rules and labels.
 */
import { tableDesign, type ReportLook, type TableDesign, type TableRule } from './reportLook'

const rule = (r: TableRule | undefined) => (r ? `${r.pt}pt solid ${r.colour}` : '0')

/** Every report table that is not a drawing sheet's or a form that keeps its own layout. */
const T = 'table:not([data-brand-skip],.class-grid,.answer-box,.form-grid,.sheet table)'
/** A head row: the `thead`'s, or a first row of header cells only. */
const HEAD = `:is(${T} > thead > tr > th, ${T} > thead > tr > td, ${T} > tbody:first-child > tr:first-child:not(:has(td)) > th, ${T} > tr:first-child:not(:has(td)) > th)`
/** A body row's cells, and the first of them (a label column, or a fields table's `th`). */
const BODY = `:is(${T} > tbody > tr, ${T} > tr):not(:first-child:not(:has(td))) > :is(td, th):not(table.matrix td)`
const ROWS = `:is(${T} > tbody > tr, ${T} > tr):not(:first-child:not(:has(td)))`
/** The `:not(.brand-none.brand-none)` (two classes) only lifts the rule above `BODY`'s, which these cells also match. */
const FIRST = `${ROWS} > :first-child:is(td, th):not(.brand-none.brand-none)`
const LABEL = `${ROWS} > th:not(.brand-none.brand-none)`

const important = (body: string) =>
  body
    .split(';')
    .filter(Boolean)
    .map((d) => `${d} !important`)
    .join(';')

function textCss(spec: { colour: string; label: boolean; bold: boolean }, d: TableDesign, labelFont: string | null) {
  return [
    `color:${spec.colour}`,
    `font-weight:${spec.bold ? 700 : spec.label ? 400 : 600}`,
    ...(spec.label
      ? [
          'text-transform:uppercase',
          `letter-spacing:${d.tracking}em`,
          'font-size:0.78em',
          ...(labelFont ? [`font-family:${labelFont}`] : []),
        ]
      : []),
  ].join(';')
}

export interface LookCssOptions {
  /** The brand's label face as a CSS family list, when the brand's fonts are on. */
  labelFont?: string | null
}

/** The look's CSS for an HTML report (see the module comment). */
export function lookCss(look: ReportLook, options: LookCssOptions = {}): string {
  const out: string[] = []
  const c = look.colours
  const labelFont = options.labelFont ?? null
  out.push(`:is(h1,h2,h3,h4):not(.sheet *){color:${c.heading}}`)
  out.push(
    `:is(.note,figcaption,caption,.caption,.muted):not(.sheet *){${important(`color:${c.muted}`)}}`,
    `hr:not(.sheet *){border:0;border-top:1px solid ${c.rule}}`,
  )
  if (look.page.kicker) {
    const k = look.page.kicker
    // A section number over each section heading ("01"), as the brand's report pages set one; not over a contents
    // list, a header or a footer.
    out.push(
      `body{counter-reset:brand-section}`,
      `h2:not(nav h2,header h2,footer h2,.sheet h2,[data-brand-unnumbered]){counter-increment:brand-section}`,
      `h2:not(nav h2,header h2,footer h2,.sheet h2,[data-brand-unnumbered])::before{content:counter(brand-section,decimal-leading-zero);display:block;margin-bottom:0.35em;font-size:0.5em;font-weight:400;color:${k.colour};letter-spacing:${Math.max(0.04, k.tracking)}em${labelFont ? `;font-family:${labelFont}` : ''}}`,
    )
  }
  if (!look.table) return out.join('\n')
  const d = tableDesign(look.table)
  const f = d.frame
  out.push(
    `${T}{${important(
      [
        'border-collapse:collapse',
        'border-spacing:0',
        `border-top:${rule(f.top ?? f.outer)}`,
        `border-bottom:${rule(f.bottom ?? f.outer)}`,
        `border-left:${rule(f.outer)}`,
        `border-right:${rule(f.outer)}`,
        ...(d.ground ? [`background:${d.ground}`] : []),
      ].join(';'),
    )}}`,
    `${T} :is(th,td){${important(
      [
        'border-top:0',
        'border-right:0',
        `border-left:${rule(f.vertical)}`,
        `border-bottom:${rule(d.body.rule)}`,
        'text-align:start',
      ].join(';'),
    )}}`,
    `${T} :is(th,td):first-child{${important(`border-left:${rule(f.outer)}`)}}`,
    `${BODY}{${important(`background:${d.body.fill ?? 'transparent'};color:inherit;font-weight:inherit`)}}`,
  )
  // A cell that sets out a figure keeps its own alignment.
  out.push(`${T} :is(td.num,td.number,td[align=right],th.num){${important('text-align:end')}}`)
  if (d.body.band)
    out.push(
      `:is(${T} > tbody > tr, ${T} > tr):nth-child(even) > td:not(table.matrix td){${important(`background:${d.body.band}`)}}`,
    )
  out.push(
    `${HEAD}{${important(
      [
        textCss(d.header, d, labelFont),
        `background:${d.header.fill ?? 'transparent'}`,
        `border-bottom:${rule(d.header.rule ?? d.body.rule)}`,
        'vertical-align:bottom',
      ].join(';'),
    )}}`,
  )
  // As the PDF sets them: a design's first-column style over the first column, or else a fields table's labels bold.
  if (d.first) out.push(`${FIRST}{${important(textCss(d.first, d, labelFont))}}`)
  else out.push(`${LABEL}{${important(`color:${look.colours.ink};font-weight:700`)}}`)
  // A grid keeps PGMaps' light label column on a fields table.
  if (!d.first && d.body.band) out.push(`${T} > tbody > tr > th:first-child{${important(`background:${d.body.band}`)}}`)
  if (!f.bottom && !f.outer && d.ground) out.push(`${T} > tbody > tr:last-child > *{${important('border-bottom:0')}}`)
  if (d.flush)
    out.push(
      `${T} :is(th,td):first-child{${important('padding-left:0')}}`,
      `${T} :is(th,td):last-child{${important('padding-right:0')}}`,
    )
  return out.join('\n')
}
