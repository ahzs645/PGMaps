import { describe, expect, it } from 'vitest'
import { withShell } from './presentation'
import { coloursLook, lookTable, type ReportLook } from './reportLook'
import { lookCss } from './reportLookCss'

const profile = {
  colours: {
    ink: '#111111',
    paper: '#FFFFFF',
    primary: '#0B5FFF',
    muted: '#555555',
    light: '#EEEEEE',
    reverse: '#FFFFFF',
    line: '#CCCCCC',
    rule: '#DDDDDD',
  },
}

const look = (style: string, extra: Partial<ReportLook> = {}): ReportLook => ({
  ...coloursLook(profile),
  table: lookTable({ documentation: { tables: { style } } }, profile),
  ...extra,
})

describe('lookCss', () => {
  it('sets a ruled design: tracked capital heads, rules between rows, no side borders', () => {
    const css = lookCss(look('ruled'), { labelFont: '"Inter", sans-serif' })
    expect(css).toContain('text-transform:uppercase !important')
    expect(css).toContain('font-family:"Inter", sans-serif !important')
    // No outer frame on a ruled table: its sides are clear.
    expect(css).toMatch(/border-left:0 !important;border-right:0 !important/)
    // Drawing sheets, forms and the class poster keep their own tables; a matrix keeps its tints.
    expect(css).toContain('.sheet table')
    expect(css).toContain('.form-grid')
    expect(css).toContain(':not(table.matrix td)')
  })

  it('bands a banded design and fills its head', () => {
    const css = lookCss(look('banded'))
    expect(css).toMatch(/nth-child\(even\) > td:not\(table\.matrix td\)\{background:#[0-9A-F]{6} !important/i)
    expect(css).toMatch(/background:#0B5FFF !important/i)
  })

  it('numbers sections as the PDF does, when the look’s report page carries a kicker', () => {
    const kicked = look('grid')
    expect(lookCss(kicked)).toContain('counter(brand-section,decimal-leading-zero)')
    expect(lookCss({ ...kicked, page: { ...kicked.page, kicker: null } })).not.toContain('counter-increment')
  })

  it('leaves tables alone for a look without a table design', () => {
    const css = lookCss({ ...coloursLook(profile), table: undefined })
    expect(css).not.toContain('border-collapse')
    expect(css).toContain('h1,h2,h3,h4')
  })
})

describe('withShell', () => {
  it('gives a bare report a head and a body to dress', () => {
    const shelled = withShell('<!doctype html><html><meta charset="utf-8"><title>T</title><h1>Hi</h1></html>')
    expect(shelled).toMatch(/<head><meta charset="utf-8"><title>T<\/title><\/head><body><h1>Hi<\/h1><\/body><\/html>$/)
  })

  it('keeps a complete document as it is', () => {
    const html = '<!doctype html><html><head><title>T</title></head><body><p>x</p></body></html>'
    expect(withShell(html)).toBe(html)
  })
})
