import { readFileSync } from 'node:fs'
import { writeDocx } from 'document-kit/docx'
import { writeHtml } from 'document-kit/html'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { treeTurnover } from '../catalogue'
import { analyse, readIntervals, type Selection } from './analysis'
import { axesFrom, sources } from './content'
import { turnoverDocument, type ReportInput } from './document'

const rows = readIntervals(JSON.parse(readFileSync(new URL('./intervals.json', import.meta.url), 'utf8')))
function request(selection: Selection): ReportInput {
  return { result: analyse(rows, selection), selection, axes: axesFrom(null, null), zones: true, figure: false }
}

describe('tree turnover documents', () => {
  it('writes editable Word tables and real source links from the same report as HTML', async () => {
    const input = request({ forest: 'conifer', period: 'shared', basis: 'interval' })
    const doc = turnoverDocument(input)
    const html = writeHtml(doc)
    const zip = unzipSync(await writeDocx(doc))
    const text = strFromU8(zip['word/document.xml'])
    const links = strFromU8(zip['word/_rels/document.xml.rels'])
    expect(text.match(/<w:tbl>/g)).toHaveLength(2)
    for (const fact of [
      treeTurnover.title,
      '311 intervals',
      '223 study units',
      '1.28%',
      '0.07%',
      '0.55%',
      '0.80%',
      '5.5 °C',
    ]) {
      expect(html).toContain(fact)
      expect(text).toContain(fact)
    }
    for (const url of Object.values(sources)) {
      expect(links).toContain(url)
      expect(html).toContain(url)
    }
  })

  it('keeps findings and provenance when the optional parts are removed', () => {
    const input = request({ forest: 'conifer', period: 'full', basis: 'unit' })
    const doc = turnoverDocument({ ...input, zones: false, title: ' Interior comparison ' })
    expect(doc.metadata?.title).toBe('Interior comparison')
    const html = writeHtml(doc)
    expect(html).toContain('710 intervals')
    expect(html).toContain('The interior pattern reverses')
    expect(html).toContain('0.84% mortality and 0.70% recruitment')
    expect(html).toContain('Data and licences')
    expect(html).not.toContain('Ecological zones')
    expect(html).not.toContain(
      'Where potential evapotranspiration exceeded precipitation, median annual recruitment was 0.55%',
    )
  })

  it('reports missing and very small samples without borrowing the conifer finding', () => {
    for (const forest of ['mixed', 'broadleaf'] as const) {
      const input = request({ forest, period: 'shared', basis: 'unit' })
      const html = writeHtml(turnoverDocument(input))
      expect(html).toContain(forest === 'mixed' ? 'No boreal unit' : 'individual cases')
      expect(html).not.toContain('Water balance in interior conifer forests')
    }
  })
})
