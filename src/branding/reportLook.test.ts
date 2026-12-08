import { describe, expect, it } from 'vitest'
import { parseBrandRecord, parseBrandSettings } from './model'
import {
  coloursLook,
  fixedWords,
  lookTable,
  parseReportLook,
  reportLookFromBrand,
  tableCell,
  tableDesign,
  templateArt,
} from './reportLook'

const colours = {
  ink: '#111111',
  paper: '#FFFFFF',
  primary: '#0B5FFF',
  muted: '#555555',
  light: '#EEEEEE',
  reverse: '#FFFFFF',
  line: '#CCCCCC',
  rule: '#DDDDDD',
}
const profile = { colours }
const MARK = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0L10 0L10 10Z" fill="#111111"/></svg>',
  viewBox: [0, 0, 10, 10] as [number, number, number, number],
}

/** A brand in brandkit's template schema, with a report cover and a report page as First Form's are drawn. */
const brand = {
  colours: { night: '#060606', ash: '#DFDFDF', graphite: '#484848', white: '#FFFFFF', mist: '#C8C8C8' },
  roles: { ink: 'night', muted: 'graphite', light: 'ash' },
  copy: { tagline: 'Made with care.' },
  templates: [
    {
      id: 'report-cover',
      width: 800,
      height: 1000,
      elements: [
        { type: 'background', fill: 'ash' },
        { type: 'path', id: 'blocks', d: 'M0 900L800 900L800 1000L0 1000Z', fill: 'white' },
        { type: 'logo', x: 60, y: 50, width: 160, colour: 'night' },
        {
          type: 'text',
          id: 'report-date',
          text: '[MONTH YEAR]',
          x: 740,
          y: 100,
          size: 11,
          colour: 'graphite',
          font: 'label',
          tracking: 0.88,
          anchor: 'end',
        },
        { type: 'text', id: 'report-type', text: 'STUDY', x: 60, y: 300, size: 13, colour: 'graphite', font: 'label' },
        {
          type: 'flow',
          x: 60,
          y: 400,
          items: [
            {
              id: 'report-title',
              text: '[Report title]',
              size: 56,
              font: 'display',
              leading: 60,
              wrap: 640,
              colour: 'ink',
            },
            { id: 'report-subtitle', text: '[Subtitle]', size: 20, leading: 28, gap: 52, colour: 'graphite' },
          ],
        },
      ],
    },
    {
      id: 'report-page',
      width: 800,
      height: 1000,
      elements: [
        { type: 'background', fill: 'white' },
        { type: 'symbol', x: 60, y: 40, height: 28, colour: 'night' },
        {
          type: 'text',
          id: 'report-title',
          text: '[Report title]',
          x: 100,
          y: 60,
          size: 11,
          colour: 'graphite',
          font: 'label',
          caps: true,
        },
        { type: 'text', id: 'page-number', text: '2', x: 740, y: 60, size: 11, colour: 'graphite', anchor: 'end' },
        { type: 'path', id: 'header-rule', d: 'M60 90H740', stroke: 'ash', strokeWidth: 1 },
        {
          type: 'flow',
          x: 60,
          y: 170,
          items: [
            { id: 'section-kicker', text: '[01]', size: 12, font: 'label', colour: 'graphite' },
            { id: 'section-title', text: '[Section title]', size: 34, font: 'display', colour: 'night', gap: 52 },
          ],
        },
        { type: 'path', id: 'footer-rule', d: 'M60 950H740', stroke: 'ash', strokeWidth: 1 },
        {
          type: 'text',
          id: 'footer-contact',
          text: '[Contact details] · example.org',
          x: 60,
          y: 980,
          size: 11,
          colour: 'graphite',
        },
      ],
    },
  ],
}

describe('a report look', () => {
  it('reads the cover and page from the brand’s report templates, as fractions of their page', () => {
    const look = reportLookFromBrand(brand, profile, { symbol: () => MARK })
    expect(look.source).toBe('templates')
    expect(look.cover.ground).toBe('#DFDFDF')
    expect(look.cover.logo).toEqual({ x: 0.075, y: 0.05, width: 0.2, variant: 'black' })
    expect(look.cover.date).toMatchObject({
      x: 0.925,
      y: 0.1,
      anchor: 'end',
      caps: true,
      font: 'label',
      tracking: 0.08,
    })
    expect(look.cover.kicker).toMatchObject({ text: 'STUDY', y: 0.3 })
    expect(look.cover.title).toMatchObject({ y: 0.4, size: 0.07, font: 'heading', colour: '#060606', wrap: 0.8 })
    // A flow sets the subtitle its gap below the title.
    expect(look.cover.subtitle).toMatchObject({ y: 0.452, colour: '#484848' })
    expect(look.page.mark).toEqual({ x: 0.075, y: 0.04, height: 0.028 })
    expect(look.page.head).toMatchObject({ x: 0.125, caps: true })
    expect(look.page.number).toMatchObject({ x: 0.925, anchor: 'end' })
    expect(look.page.headRule).toMatchObject({ y: 0.09, colour: '#DFDFDF' })
    expect(look.page.footRule).toMatchObject({ y: 0.95 })
    // A placeholder never prints: the foot keeps the template's fixed words.
    expect(look.page.foot).toMatchObject({ text: 'example.org', y: 0.98 })
    expect(look.page.kicker).toMatchObject({ font: 'label' })
    expect(look.colours.heading).toBe('#060606')
    expect(look.symbol).toEqual(MARK)
  })

  it('draws the cover’s shapes and never its text or logo', () => {
    const art = templateArt(brand, brand.templates[0])!
    expect(art.viewBox).toEqual([0, 0, 800, 1000])
    expect(art.svg).toContain('fill="#DFDFDF"')
    expect(art.svg).toContain('fill="#FFFFFF"')
    expect(art.svg).not.toMatch(/<text|STUDY|Report title/)
  })

  it('falls back to the brand’s colours, then to its publication style', () => {
    const plain = reportLookFromBrand({ copy: { tagline: 'Hello.' } }, profile)
    expect(plain.source).toBe('colours')
    expect(plain.cover.ground).toBe(colours.light)
    expect(plain.page.foot?.text).toBe('Hello.')
    const band = reportLookFromBrand(
      { publications: { style: 'p', styles: [{ id: 'p', cover: { design: 'band' }, page: { running: 'bar' } }] } },
      profile,
    )
    expect(band.source).toBe('publication')
    expect(band.cover.ground).toBe(colours.primary)
    expect(band.cover.title.colour).toBe(colours.reverse)
    expect(band.page.bar).toEqual({ colour: colours.primary, text: colours.reverse })
    // A template it cannot read, or a symbol that throws, never stops an import.
    expect(reportLookFromBrand({ templates: [{ id: 'report-cover', elements: 'x' }] }, profile).source).toBe('colours')
    expect(
      reportLookFromBrand(brand, profile, {
        symbol: () => {
          throw Error('standalone symbol disabled')
        },
      }).symbol,
    ).toBeNull()
  })

  it('keeps the fixed words of a template line', () => {
    expect(fixedWords('[Contact details] · 1stform.ca')).toBe('1stform.ca')
    expect(fixedWords('{recipient-name} · Page {page-number}')).toBe('')
    expect(fixedWords('[Name]')).toBe('')
  })

  it('is stored with the brand and checked when read back', () => {
    const look = reportLookFromBrand(brand, profile, { symbol: () => MARK })
    expect(parseReportLook(JSON.parse(JSON.stringify(look)))).toEqual(look)
    expect(() => parseReportLook({ ...look, colours: { ...look.colours, ink: 'red' } })).toThrow(/hex/)
    expect(() => parseReportLook({ ...look, schema: 'other' })).toThrow()
    const evil = {
      ...look,
      cover: {
        ...look.cover,
        art: {
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><image href="x"/></svg>',
          viewBox: [0, 0, 1, 1],
        },
      },
    }
    expect(() => parseReportLook(evil)).toThrow()
    expect(coloursLook(profile).schema).toBe('pgmaps/report-look/1')
  })

  it('reads the brand’s document table design, in its document colours', () => {
    const ruled = lookTable(
      {
        ...brand,
        roles: { ...brand.roles, line: 'mist' },
        documentation: { tables: { style: 'ruled' } },
        typography: { labels: { trackingEm: 0.08 } },
      },
      profile,
    )
    expect(ruled).toMatchObject({ style: 'ruled', tracking: 0.08 })
    expect(ruled.colours).toMatchObject({ ink: '#060606', muted: '#484848', line: '#C8C8C8', light: '#DFDFDF' })
    expect(reportLookFromBrand({ ...brand, documentation: { tables: { style: 'ruled' } } }, profile).table?.style).toBe(
      'ruled',
    )
    // A publication style implies one; a brand that names none gets brandkit's default, the grid.
    const pub = { publications: { style: 'p', styles: [{ id: 'p', page: { look: 'solid' } }] } }
    expect(reportLookFromBrand(pub, profile).table?.style).toBe('banded')
    expect(reportLookFromBrand({}, profile).table?.style).toBe('grid')
    expect(lookTable({ documentation: { tables: { style: 'nonsense' } } }, profile).style).toBe('grid')

    // Ruled: a 1 pt ink rule under the head in muted small capitals, a line under each row, no boxes or fills.
    const d = tableDesign(ruled)
    expect(d.header).toMatchObject({ label: true, colour: '#484848', rule: { pt: 1, colour: '#060606' } })
    expect(d.flush).toBe(true)
    const at = { firstRow: false, lastRow: false, firstColumn: true, lastColumn: false, bodyIndex: 1 }
    expect(tableCell(d, { ...at, header: true })).toMatchObject({ fill: undefined, bottom: { pt: 1 } })
    expect(tableCell(d, { ...at, header: false })).toEqual({
      fill: undefined,
      top: undefined,
      bottom: { pt: 0.5, colour: '#C8C8C8' },
      left: undefined,
      right: undefined,
    })
    // Grid: boxed, a filled head and banded rows.
    const grid = tableDesign(lookTable({}, profile))
    expect(tableCell(grid, { ...at, header: true }).fill).toBe(colours.ink)
    expect(tableCell(grid, { ...at, header: false }).fill).toBe(colours.light)
    expect(tableCell(grid, { ...at, header: false }).left).toEqual({ pt: 0.5, colour: colours.line })
    // Stored and read back.
    const look = reportLookFromBrand({ ...brand, documentation: { tables: { style: 'ledger' } } }, profile)
    expect(parseReportLook(JSON.parse(JSON.stringify(look))).table).toEqual(look.table)
    expect(() => parseReportLook({ ...look, table: { ...look.table, style: 'x' } })).toThrow()
    const older: Partial<typeof look> = { ...look }
    delete older.table
    expect(parseReportLook(older).table).toBeUndefined()
  })

  it('reads settings saved before the report look as on', () => {
    const saved = { selected: null, workspace: true, help: true, exports: true, typography: true, pdfFonts: false }
    expect(parseBrandSettings(saved).reportLook).toBe(true)
    expect(parseBrandSettings({ ...saved, reportLook: false }).reportLook).toBe(false)
    expect(() => parseBrandRecord({ key: 'k', profile: {}, fonts: [], notices: [], look: {} })).toThrow()
  })
})
