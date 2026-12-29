import {
  cell,
  document,
  fitImage,
  headerRow,
  image,
  inlineImage,
  pageCount,
  pageNumber,
  paragraph,
  row,
  section,
  tab,
  table,
  type Block,
} from 'document-kit'
import { writeDocx } from 'document-kit/docx'
import type { WordLayout } from './layout'

export interface Thumbnail {
  bytes: Uint8Array
  width: number
  height: number
}

export interface WordExport {
  title: string
  count: number
  layout: WordLayout
  load: (url: string, signal: AbortSignal) => Promise<Thumbnail>
  signal: AbortSignal
  progress?: (done: number) => void
}

const CONTENT_WIDTH = 720 // US Letter, landscape, half-inch side margins

/** Keep the input order even when the network completes out of order. Never fetch the underlying maps. */
async function thumbnails({ count, load, signal, progress }: WordExport, read: (i: number) => unknown) {
  const result = new Array<Thumbnail | undefined>(count)
  let next = 0
  let done = 0
  async function worker() {
    while (next < count) {
      signal.throwIfAborted()
      const index = next++
      const url = read(index)
      if (typeof url === 'string' && url) {
        try {
          result[index] = await load(url, signal)
        } catch {
          // A broken or cross-origin thumbnail leaves its row in the table with a visible message.
          signal.throwIfAborted()
        }
      }
      progress?.(++done)
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, count) }, worker))
  return result
}

export async function tableWordBytes(input: WordExport) {
  const { title, count, layout, signal } = input
  const { rowsPerPage } = layout
  const columns = layout.columns.filter((column) => column.enabled)
  if (!columns.length || !count) throw Error('Choose at least one column and one row.')
  const photo = columns.find((column) => column.kind === 'thumbnail')
  const images = photo?.read ? await thumbnails(input, photo.read) : []
  signal.throwIfAborted()
  const columnWidths = columns.map((column) => column.width)
  const total = columnWidths.reduce((sum, width) => sum + width, 0)
  // Reserve space for a wrapped header, the page break and Word's trailing paragraph.
  // Heights are minima: long cell text can wrap without being clipped.
  const height = Math.floor(468 / rowsPerPage)
  const box = {
    width: Math.max(1, (CONTENT_WIDTH * (photo?.width ?? 1)) / total - 12),
    height: height - 16,
  }
  const body: Block[] = []
  for (let start = 0; start < count; start += rowsPerPage) {
    const rows = [
      headerRow(
        columns.map((c) => c.heading.trim() || c.label),
        { height: 34 },
      ),
    ]
    for (let i = start; i < Math.min(count, start + rowsPerPage); i++) {
      const cells = columns.map((column) => {
        if (column.kind === 'blank') return cell(null)
        if (column.kind === 'field') return cell(String(column.read?.(i) ?? ''), { verticalAlign: 'center' })
        const picture = images[i]
        const align = { align: 'center', verticalAlign: 'center' } as const
        if (!picture) return cell('Thumbnail unavailable', align)
        const size = fitImage(picture, box)
        return cell(inlineImage(image(picture.bytes, picture), size.width, size.height), align)
      })
      rows.push(row(cells, { height }))
    }
    body.push(
      table(rows, {
        columnWidths,
        cantSplit: true,
        pageBreakBefore: start > 0,
        spaceAfter: 0,
        size: columns.length > 7 ? 9 : 10,
        cellPadding: { top: 4, bottom: 4, left: 5, right: 5 },
      }),
    )
  }
  const doc = document(
    [
      section(body, {
        page: {
          paper: 'letter',
          orientation: 'landscape',
          margins: { top: 32, bottom: 40, left: 36, right: 36, footer: 20 },
        },
        footer: [
          paragraph([title, tab(), 'Page ', pageNumber(), ' of ', pageCount()], {
            tabs: [{ at: 'end', align: 'right' }],
          }),
        ],
      }),
    ],
    {
      metadata: { title },
      theme: {
        table: {
          headerFill: 'E7EFF0',
          headerAlign: 'left',
          headerText: { bold: true, color: '16363B' },
          outerBorder: { width: 0.75, color: '71898D' },
          innerBorder: { width: 0.5, color: '91A5A8' },
        },
      },
    },
  )
  const bytes = await writeDocx(doc)
  signal.throwIfAborted()
  return { bytes, missing: images.length - images.filter(Boolean).length }
}
