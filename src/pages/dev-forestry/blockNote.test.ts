import { describe, expect, it } from 'vitest'
import * as ExcelJS from 'exceljs'
import * as jspdf from 'jspdf'
import { coloursLook, lookTable } from '@/branding/reportLook'
import { excelLook } from '@/branding/reportLookExcel'

import {
  blockNoteFileName,
  blockNotePdf,
  blockNoteWorkbook,
  LAND_STATUS_TITLE,
  isPngImage,
  designComparisonPairs,
  missingScreenshotsNotice,
  paragraphForLayout,
  type BlockNote,
  type NoteImage,
  type ViewpointPage,
} from './blockNote'

/** A 16 × 9 grey-green JPEG. */
const JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ0ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAJABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCeiiivOOY//9k='

const image = (caption: string): NoteImage => ({ caption, dataUrl: JPEG, width: 1600, height: 900 })

const note = (extra: Partial<BlockNote> = {}): BlockNote => ({
  blockName: 'CHU_26_1',
  header: [
    { label: 'Block', value: 'CHU_26_1' },
    { label: 'Licence', value: 'A00000' },
    { label: 'EVQO under the block', value: "Partial Retention 'PR' 34% · Retention 'R' 1%" },
  ],
  visuals: {
    text: "The eastern portion of the block overlaps EVQO Partial Retention 'PR' and Retention 'R' polygons. Block may be visible from Hwy 97 and from Davie Lake South Rec Site.",
    drafted: true,
  },
  sentences: [{ id: 'overlap', text: 'Block overlaps …', basis: 'PR 34% of the block (20.0 ha)' }],
  landform: [{ label: 'Landform alteration', value: '15.3% perspective (PR range 1.6–7%)' }],
  views: [
    image('View from Hwy 97 looking west toward CHU_26_1.'),
    image('View of CHU_26_1 from Davie Lake South Rec Site.'),
  ],
  planMap: image('Plan: CHU_26_1, EVQO polygons and viewpoints.'),
  notes: ['Terrain: AWS Open Data (CDEM/SRTM).'],
  generatedAt: new Date('2026-11-10T12:00:00Z'),
  ...extra,
})

describe('block note export', () => {
  it('sets the brand on its own sheets and leaves the planner’s sheet as the planner has it', async () => {
    const colours = { ink: '#111111', primary: '#0B5FFF', muted: '#555555', light: '#EEEEEE', line: '#CCCCCC' }
    const look = excelLook({
      brand: {
        look: {
          ...coloursLook({ colours } as never),
          table: lookTable({ documentation: { tables: { style: 'ruled' } } }, { colours } as never),
        },
        profile: { colours } as never,
      },
    })
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await blockNoteWorkbook(note(), ExcelJS, look))
    expect(workbook.getWorksheet('Basis')!.getCell('A1').value).toBe('DRAFTED SENTENCE')
    expect(workbook.getWorksheet('Other Considerations')!.getCell('B2').value).toBe('Visuals')
    expect(workbook.getWorksheet('Other Considerations')!.getCell('B2').font?.color).toBeUndefined()
  })

  it('writes the Visuals row where the planner keeps it, with the screenshots under it', async () => {
    const buffer = await blockNoteWorkbook(note(), ExcelJS)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(buffer)
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['Other Considerations', 'Block', 'Basis'])
    const other = workbook.getWorksheet('Other Considerations')!
    expect(other.getCell('B2').value).toBe('Visuals')
    expect(String(other.getCell('C2').value)).toContain('Davie Lake South Rec Site')
    expect(other.getCell('C3').value).toBe('Draft from the run — not yet reviewed.')
    // Two views and the plan map.
    expect(other.getImages()).toHaveLength(3)
    const captions: string[] = []
    other.eachRow((row) => {
      const value = row.getCell(2).value
      if (typeof value === 'string' && value.startsWith('View')) captions.push(value)
    })
    expect(captions).toEqual([
      'View from Hwy 97 looking west toward CHU_26_1.',
      'View of CHU_26_1 from Davie Lake South Rec Site.',
    ])
    const block = workbook.getWorksheet('Block')!
    const labels: string[] = []
    block.eachRow((row) => labels.push(String(row.getCell(1).value)))
    expect(labels).toContain('Licence')
    expect(labels).toContain('Landform alteration')
  })

  it('leaves the draft flag off once the paragraph is the reviewer’s', async () => {
    const buffer = await blockNoteWorkbook(note({ visuals: { text: 'Reviewed.', drafted: false } }), ExcelJS)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(buffer)
    expect(workbook.getWorksheet('Other Considerations')!.getCell('C3').value).toBeNull()
  })

  it('prints the logo by the first page’s title', () => {
    const logo = {
      dataUrl:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAGklEQVR4nAXBgQEAIAjAIOxyvXyBEHrD3pYPOYQGgMCnEHEAAAAASUVORK5CYII=',
      format: 'PNG' as const,
      width: 3,
      height: 2,
    }
    const images = (bytes: ArrayBuffer) =>
      (new TextDecoder('latin1').decode(new Uint8Array(bytes)).match(/\/I\d+ Do/g) ?? []).length
    expect(images(blockNotePdf(note(), jspdf, undefined, logo))).toBe(images(blockNotePdf(note(), jspdf)) + 1)
  })

  it('writes a PDF: the lead view with the note beside it, then the rest', () => {
    const bytes = new Uint8Array(blockNotePdf(note(), jspdf))
    const text = new TextDecoder('latin1').decode(bytes)
    expect(text.startsWith('%PDF')).toBe(true)
    // Page 1 carries the lead view; page 2 the second view and the plan map.
    expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(2)
    // Both views and the plan map are drawn (jsPDF stores the identical fixture image once).
    expect((text.match(/\/I\d+ Do/g) ?? []).length).toBe(3)
  })

  it('puts the land status checks on a sheet and a page of their own, and nowhere when absent', async () => {
    const landStatus = {
      caveat: 'A screen read live from DataBC, not a legal determination.',
      rows: [
        { label: 'Private land', value: '2.1 ha in Block A', note: 'Block A: 2.1 ha over Lot 4.' },
        { label: 'Park or protected area', value: 'Not read', note: 'Park could not be read: timed out' },
      ],
    }
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await blockNoteWorkbook(note({ landStatus }), ExcelJS))
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'Other Considerations',
      'Block',
      LAND_STATUS_TITLE,
      'Basis',
    ])
    const sheet = workbook.getWorksheet(LAND_STATUS_TITLE)!
    expect(sheet.getCell('A2').value).toBe(landStatus.caveat)
    expect(sheet.getRow(4).values).toEqual([undefined, 'Check', 'Result', 'Detail'])
    expect(sheet.getRow(6).values).toEqual([
      undefined,
      'Park or protected area',
      'Not read',
      'Park could not be read: timed out',
    ])
    const plain = new TextDecoder('latin1').decode(new Uint8Array(blockNotePdf(note(), jspdf)))
    const withChecks = new TextDecoder('latin1').decode(new Uint8Array(blockNotePdf(note({ landStatus }), jspdf)))
    const pages = (text: string) => (text.match(/\/Type \/Page\b/g) ?? []).length
    expect(pages(withChecks)).toBe(pages(plain) + 1)
  })

  it('still writes a note with no views, and prints nothing in place of a missing screenshot', async () => {
    const bytes = new Uint8Array(blockNotePdf(note({ views: [], planMap: null }), jspdf))
    const pdf = new TextDecoder('latin1').decode(bytes)
    expect(pdf.startsWith('%PDF')).toBe(true)
    // One page: no page listing views without a picture.
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1)
    expect(pdf).not.toMatch(/screenshot/i)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await blockNoteWorkbook(note({ views: [], planMap: null }), ExcelJS))
    const cells: string[] = []
    workbook.getWorksheet('Other Considerations')!.eachRow((row) => {
      row.eachCell((cell) => cells.push(String(cell.value)))
    })
    expect(cells.join('\n')).not.toMatch(/screenshot/i)
  })

  it('names the views it has no picture of for Save & export, not in the file', () => {
    expect(missingScreenshotsNotice([])).toBeNull()
    expect(missingScreenshotsNotice(['View 1'])).toBe(
      'View 1 has no screenshot, so the note has no picture of it: reopen the view and save it again.',
    )
    expect(missingScreenshotsNotice(['View 1', 'View 2', 'Hwy 97'])).toBe(
      'View 1, View 2 and Hwy 97 have no screenshot, so the note has no picture of them: reopen each view and save it again.',
    )
  })

  const measures = {
    items: [
      "Keep wildlife tree patch 'WTP 1' (1.2 ha, inside the block) standing as mapped.",
      'Feather the block edges and keep the irregular, interlocking boundary as flagged; do not straighten it.',
      'Stop operations in the affected area and contact the visual specialist or planning forester if the wildlife tree patches cannot be placed or kept as mapped.',
    ],
    drafted: true,
    basis: [{ text: 'Keep wildlife tree patch …', basis: "Wildlife tree patch / retention mask 'WTP 1', 1.2 ha" }],
  }

  it('puts the visual measures on a sheet of their own, leaving the Visuals row and screenshots in place', async () => {
    const plain = new ExcelJS.Workbook()
    await plain.xlsx.load(await blockNoteWorkbook(note(), ExcelJS))
    const buffer = await blockNoteWorkbook(note({ measures }), ExcelJS)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(buffer)
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'Other Considerations',
      'Visual measures',
      'Block',
      'Basis',
    ])
    // The first sheet is exactly as without measures: same cells, same image anchors.
    const other = workbook.getWorksheet('Other Considerations')!
    const before = plain.getWorksheet('Other Considerations')!
    expect(other.getCell('B2').value).toBe('Visuals')
    expect(other.getCell('C2').value).toBe(before.getCell('C2').value)
    expect(other.getImages().map((img) => img.range.tl.nativeRow)).toEqual(
      before.getImages().map((img) => img.range.tl.nativeRow),
    )
    const sheet = workbook.getWorksheet('Visual measures')!
    expect(sheet.getCell('B2').value).toBe('Visual measures')
    expect(sheet.getCell('C2').value).toBe(`1. ${measures.items[0]}`)
    expect(sheet.getCell('C4').value).toBe(`3. ${measures.items[2]}`)
    expect(sheet.getCell('C5').value).toBe('Draft from the assessment — not yet reviewed.')
    const basis: string[] = []
    workbook.getWorksheet('Basis')!.eachRow((row) => basis.push(String(row.getCell(2).value)))
    expect(basis).toContain("Wildlife tree patch / retention mask 'WTP 1', 1.2 ha")
  })

  it('leaves the measures sheet out when there are none, and the flag off once they are the reviewer’s', async () => {
    const none = new ExcelJS.Workbook()
    await none.xlsx.load(await blockNoteWorkbook(note({ measures: { items: [], drafted: true, basis: [] } }), ExcelJS))
    expect(none.getWorksheet('Visual measures')).toBeUndefined()
    const own = new ExcelJS.Workbook()
    await own.xlsx.load(
      await blockNoteWorkbook(note({ measures: { items: ['Keep WTP 1.'], drafted: false, basis: [] } }), ExcelJS),
    )
    expect(own.getWorksheet('Visual measures')!.getCell('C3').value).toBeNull()
  })

  it('prints the measures under the paragraph when they fit, else on the next page', () => {
    const pages = (bytes: ArrayBuffer) =>
      (new TextDecoder('latin1').decode(new Uint8Array(bytes)).match(/\/Type \/Page\b/g) ?? []).length
    // A short paragraph leaves room beside the view: still two pages.
    const short = { text: 'Block may be visible from Hwy 97.', drafted: false }
    const beside = blockNotePdf(note({ visuals: short, measures }), jspdf)
    expect(pages(beside)).toBe(2)
    const text = new TextDecoder('latin1').decode(new Uint8Array(beside))
    expect(text).toContain('Visual measures')
    expect(text).toContain('1. Keep wildlife tree patch')
    // A long paragraph fills the column: the measures take a page before the other views.
    const long = { text: 'Block may be visible from Hwy 97. '.repeat(60), drafted: false }
    expect(pages(blockNotePdf(note({ visuals: long }), jspdf))).toBe(3)
    expect(pages(blockNotePdf(note({ visuals: long, measures }), jspdf))).toBe(3)
    // A list too long for the column moves to a page of its own, whole.
    const many = { ...measures, items: Array.from({ length: 20 }, (_, i) => `${measures.items[i % 3]}`) }
    expect(pages(blockNotePdf(note({ visuals: short, measures: many }), jspdf))).toBe(3)
  })

  it('names the file by block and date', () => {
    expect(blockNoteFileName(note({ blockName: 'CHU 26/1' }), 'xlsx')).toBe('CHU_26_1-visual-note-2026-11-10.xlsx')
  })

  it('points to the pictures where each file puts them', () => {
    const text = { text: 'Block may be visible from Hwy 97. See screenshots below.', drafted: false }
    // The workbook puts them below.
    expect(paragraphForLayout(note({ visuals: text }), 'xlsx')).toBe(text.text)
    // The PDF puts the first beside the paragraph, the second and the plan map on one more page.
    expect(paragraphForLayout(note({ visuals: text }), 'pdf')).toBe(
      'Block may be visible from Hwy 97. See the view at left and the others on the next page.',
    )
    expect(paragraphForLayout(note({ visuals: text, views: [image('One.')], planMap: null }), 'pdf')).toBe(
      'Block may be visible from Hwy 97. See the view at left.',
    )
    const many = [image('1'), image('2'), image('3'), image('4')]
    expect(paragraphForLayout(note({ visuals: text, views: many }), 'pdf')).toContain('on the following pages.')
    // Nothing to point to.
    expect(paragraphForLayout(note({ visuals: text, views: [] }), 'pdf')).toBe('Block may be visible from Hwy 97.')
    expect(paragraphForLayout(note({ visuals: text, views: [] }), 'xlsx')).toBe('Block may be visible from Hwy 97.')
    // The reviewer's own wording is left alone.
    const own = { text: 'Photos are attached separately.', drafted: false }
    expect(paragraphForLayout(note({ visuals: own }), 'pdf')).toBe(own.text)
  })
})

describe('composed VIA figures in the note', () => {
  /** A 4 × 4 white PNG. */
  const PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAD0lEQVR4nGP4jwQYiOMAANuQL9FuRbCyAAAAAElFTkSuQmCC'

  it('embeds a PNG figure as PNG in both the workbook and the PDF', async () => {
    const figure: NoteImage = { caption: 'Analysis figure.', dataUrl: PNG, width: 4, height: 4 }
    expect(isPngImage(figure)).toBe(true)
    expect(isPngImage(image('x'))).toBe(false)
    const withFigure = note({ views: [figure, image('Second view.')] })
    const buffer = await blockNoteWorkbook(withFigure, ExcelJS)
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(buffer)
    const media = (book.model as unknown as { media: Array<{ extension: string }> }).media
    expect(media.map((m) => m.extension)).toEqual(expect.arrayContaining(['png', 'jpeg']))
    expect(blockNotePdf(withFigure, jspdf).byteLength).toBeGreaterThan(1000)
  })
})

const viewpoint = (extra: Partial<ViewpointPage> = {}): ViewpointPage => ({
  title: 'View from Hwy 97 going west',
  design: null,
  harvestPhase: 'after',
  positionMeters: 600,
  bearingDegrees: 271,
  simulation: image('View from Hwy 97 going west · 0.60 km.'),
  photo: null,
  settings: [
    { label: 'Eye height', value: '1.5 m' },
    { label: 'Lens', value: '50 mm equivalent (40° wide)' },
  ],
  ...extra,
})

/** How many pages a PDF has, read from its page tree. */
const pageCount = (buffer: ArrayBuffer) => {
  const text = new TextDecoder('latin1').decode(new Uint8Array(buffer))
  return (text.match(/\/Type \/Page\b/g) ?? []).length
}

describe('viewpoint pages and design comparisons', () => {
  it('pairs views from the same eye under two designs, and only those', () => {
    const pages = [
      viewpoint({ design: 'Original layout' }),
      viewpoint({ design: 'Original layout', positionMeters: 1400 }),
      viewpoint({ design: 'Feathered edge', positionMeters: 604, bearingDegrees: 268 }),
      // Same place, but looking another way: not a comparison.
      viewpoint({ design: 'Feathered edge', positionMeters: 1400, bearingDegrees: 90 }),
      // Same design twice is not a redesign.
      viewpoint({ design: 'Original layout', positionMeters: 601 }),
    ]
    const pairs = designComparisonPairs(pages)
    expect(pairs).toHaveLength(1)
    expect(pairs[0].map((page) => page.design)).toEqual(['Original layout', 'Feathered edge'])
  })

  it('treats a bearing either side of north as the same facing', () => {
    expect(
      designComparisonPairs([
        viewpoint({ design: 'A', bearingDegrees: 358 }),
        viewpoint({ design: 'B', bearingDegrees: 2 }),
      ]),
    ).toHaveLength(1)
  })

  it('adds a page per viewpoint and one per before-and-after pair to the PDF', () => {
    const plain = pageCount(blockNotePdf(note(), jspdf))
    const pages = [
      viewpoint({ design: 'Original layout', photo: image('Mapillary 2025-07-02, facing 271°.') }),
      viewpoint({ design: 'Feathered edge' }),
    ]
    const withViewpoints = pageCount(blockNotePdf(note({ viewpoints: pages }), jspdf))
    // Two viewpoint pages and one comparison page.
    expect(withViewpoints - plain).toBe(3)
  })

  it('lists every viewpoint with its settings in the workbook', async () => {
    const buffer = await blockNoteWorkbook(
      note({ viewpoints: [viewpoint({ design: 'Feathered edge', photo: image('Photo.') })] }),
      ExcelJS,
    )
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(buffer)
    const sheet = workbook.getWorksheet('Viewpoints')!
    expect(sheet.getRow(1).values).toEqual([undefined, 'View', 'Design', 'Phase', 'Field photo', 'Eye height', 'Lens'])
    expect(sheet.getRow(2).values).toEqual([
      undefined,
      'View from Hwy 97 going west',
      'Feathered edge',
      'After',
      'Lined up',
      '1.5 m',
      '50 mm equivalent (40° wide)',
    ])
  })
})
