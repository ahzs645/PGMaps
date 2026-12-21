import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { tableWordBytes } from './document'
import { blankColumn, layoutSettings, restoreLayout, wordLayout } from './layout'

const fields = [
  { id: 'name', label: 'Name', value: (n: number) => `River ${n}` },
  { id: 'area', label: 'Area (ha)', value: (n: number) => n },
]
const rows = [7, 1, 3, 2, 5, 0, 6]
const layout = wordLayout(rows, fields, {
  thumbnail: (n) => `https://example.test/private/${n}`,
  blankColumns: ['Select'],
})
const image = {
  bytes: Uint8Array.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  ),
  width: 1,
  height: 1,
}
const input = () => ({
  title: 'Test & review',
  count: rows.length,
  layout,
  signal: new AbortController().signal,
  load: vi.fn(async () => image),
})

describe('the shared Word table', () => {
  it('embeds pictures in groups of three, keeping row order, zeros and blank cells', async () => {
    const { bytes, missing } = await tableWordBytes(input())
    const entries = unzipSync(bytes)
    const xml = strFromU8(entries['word/document.xml'])
    expect(missing).toBe(0)
    expect(xml).toContain('w:orient="landscape"')
    expect(xml.match(/<w:pageBreakBefore/g)).toHaveLength(2)
    const tables = xml.match(/<w:tbl>.*?<\/w:tbl>/gs)!
    expect(tables.map((t) => t.match(/<w:drawing>/g)?.length)).toEqual([3, 3, 1])
    expect(tables.every((t) => t.includes('Select') && t.includes('<w:tblHeader'))).toBe(true)
    const data = tables.flatMap((t) => t.match(/<w:tr>.*?<\/w:tr>/gs)!.slice(1))
    expect(data.map((row) => row.match(/River (\d)/)?.[1])).toEqual(rows.map(String))
    for (const row of data) {
      expect(row).toContain('<w:cantSplit')
      const cells = row.match(/<w:tc>.*?<\/w:tc>/gs)!
      expect(cells).toHaveLength(4)
      expect(cells[3]).not.toMatch(/<w:t[ >]/)
    }
    expect(xml).toContain('>0</w:t>')
    expect(Object.keys(entries).some((path) => path.startsWith('word/media/'))).toBe(true)
    for (const [path, bytes] of Object.entries(entries)) {
      if (path.endsWith('.xml') || path.endsWith('.rels')) expect(strFromU8(bytes)).not.toContain('example.test')
    }
  })
  it('marks failed and missing thumbnails without dropping rows', async () => {
    const args = input()
    args.load.mockRejectedValueOnce(Error('unavailable'))
    const { bytes, missing } = await tableWordBytes({
      ...args,
      layout: wordLayout([1, 2], fields, { thumbnail: (n) => (n === 1 ? 'broken' : undefined) }),
      count: 2,
    })
    const xml = strFromU8(unzipSync(bytes)['word/document.xml'])
    expect(missing).toBe(2)
    expect(xml.match(/Thumbnail unavailable/g)).toHaveLength(2)
    expect(xml).toContain('River 2')
    expect(args.load).toHaveBeenCalledTimes(1)
  })
  it('never requests images when excluded, and stops when cancelled', async () => {
    const args = input()
    const text = { ...layout, columns: layout.columns.slice(1), rowsPerPage: 2 }
    const { bytes } = await tableWordBytes({ ...args, layout: text })
    expect(strFromU8(unzipSync(bytes)['word/document.xml']).match(/<w:tbl>/g)).toHaveLength(4)
    expect(args.load).not.toHaveBeenCalled()
    const controller = new AbortController()
    controller.abort()
    await expect(tableWordBytes({ ...args, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(args.load).not.toHaveBeenCalled()
  })
  it('restores custom headings, blanks, order and density without keeping row data or resurrecting hidden fields', () => {
    const custom = {
      columns: [blankColumn('blank:7', 'Notes'), { ...layout.columns[2], heading: 'Size' }, layout.columns[1]],
      rowsPerPage: 4,
    }
    const saved = { id: 'test', name: 'Example', ...layoutSettings(custom) }
    expect(JSON.stringify(saved)).not.toMatch(/River|private/)
    const next = wordLayout([0], [fields[1]])
    const restored = restoreLayout(next, saved)
    expect(restored.missing).toBe(1)
    expect(restored.layout.rowsPerPage).toBe(4)
    expect(restored.layout.columns.map((column) => column.heading)).toEqual(['Notes', 'Size'])
    expect(restored.layout.columns[1].read?.(0)).toBe(0)
  })
})
