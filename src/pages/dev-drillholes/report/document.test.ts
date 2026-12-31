import { describe, it, expect } from 'vitest'
import { strFromU8, unzipSync, strToU8, zipSync } from 'fflate'
import { writeDocx } from 'document-kit/docx'
import { writeHtml } from 'document-kit/html'
import { type ReportHole } from '@/lib/drillholes/intersections'
import { reportData } from '@/lib/drillholes/reportData'
import { figureArtwork, readXYChart } from '@/lib/reportFigure'
import { reportCharts } from './charts'
import { drillDocument } from './document'
import { withPdfPages } from './layoutPages'
import { chosenParts, type ReportSelection } from './selection'

const url = (n: number) => 'https://apps.nrs.gov.bc.ca/pub/aris/Report/33b.pdf/#page=' + n
function specimen(): ReportSelection {
  const h: ReportHole = {
    site: {
      id: 'h8',
      view: 'holes',
      name: 'A & B',
      property: 'Example',
      lon: -123,
      lat: 53,
      year: null,
      length: 100,
      report: '33',
      hasLog: true,
      hasAssay: true,
      azimuth: 30,
      dip: -45,
      elevation: 300,
      localAzimuth: false,
      bends: false,
      underground: false,
      files: 0,
      source: url(1),
    },
    log: [{ from: 0, to: 100, group: 4, unit: 'Rock' }],
    assays: [
      {
        from: 5,
        to: 10,
        values: [0.7, null, 0, null, null, null],
        evidence: {
          source: url(2),
          certificate: url(3),
          tag: 'A1',
          summary: url(4),
          recovery: 111,
          intersection: 'IX',
          components: 1,
          reportedAu: 0.7,
          check: 'matched',
        },
      },
    ],
  }
  const data = reportData([h], 0)
  return {
    data,
    title: 'Regional <report>',
    made: null,
    charts: reportCharts(data),
    labels: true,
    grid: true,
    include: {},
  }
}

describe('a report of the open holes', () => {
  it('prints only chosen parts and keeps the overview when a user switches everything off', () => {
    const s = specimen()
    expect(chosenParts(s)).toContain('highlights')
    expect(chosenParts(s)).not.toContain('sheet')
    const include = Object.fromEntries([...chosenParts(s)].map((key) => [key, 'off']))
    expect([...chosenParts({ ...s, include })]).toEqual(['overview'])
  })
  it('uses portable GraphKit charts with the expected series', () => {
    const s = specimen()
    expect(s.charts.map((c) => c.key)).toEqual(['coverage', 'rock', 'rank', 'depth', 'recovery'])
    for (const c of s.charts) {
      const art = figureArtwork(readXYChart(c.chart))
      expect(art.svg).toContain(c.label)
      expect(art.svg).not.toMatch(/NaN|Infinity/)
    }
  })
  it('sends the same physical page links to Word, the PDF layout and HTML', async () => {
    const s = specimen()
    s.include = Object.fromEntries(s.charts.map((c) => [c.key, 'off']))
    const doc = await drillDocument(s, { charts: new Map() }, async () => {
      throw Error('Attempted to draw an omitted chart.')
    })
    const html = writeHtml(doc)
    const word = await writeDocx(doc)
    const before = word.slice()
    const rels = strFromU8(unzipSync(withPdfPages(word, '33'))['word/_rels/document.xml.rels'])
    const xml = strFromU8(unzipSync(word)['word/document.xml'])
    expect(word).toEqual(before)
    expect(html).toContain('Regional &lt;report&gt;')
    for (let i = 1; i <= 4; i++) {
      expect(html).toContain(url(i))
      expect(xml).toContain('w:anchor="page=' + i + '"')
      expect(rels).toContain(url(i))
    }
    expect(() => withPdfPages(word, '34')).toThrow(/verify/)
  })
  it('will not substitute a single target for two different pages', () => {
    const bytes = zipSync({
      'word/document.xml': strToU8(
        '<w:hyperlink r:id="r1" w:anchor="page=3"/><w:hyperlink r:id="r1" w:anchor="page=5"/>',
      ),
    })
    expect(() => withPdfPages(bytes, '33')).toThrow(/share one link/)
  })
})
