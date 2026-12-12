import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { drawSheet } from '@/lib/fieldNotes/sheetTiles'
import type { inspectSheets } from '@/lib/fieldNotes/fieldSheets'
/** Render only the registered neatline, using the same normalized crop as the phone. */
export async function renderProjectSheet(
  data: Uint8Array,
  sheet: Awaited<ReturnType<typeof inspectSheets>>['pages'][number],
  signal: AbortSignal,
  tiled: boolean,
  progress: (s: string) => void,
) {
  if (signal.aborted) throw Error('Cancelled')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const task = pdfjs.getDocument({ data: data.slice(), enableXfa: false, stopAtErrors: true })
  const abort = () => {
    void task.destroy()
  }
  signal.addEventListener('abort', abort, { once: true })
  try {
    const doc = await task.promise
    const page = await doc.getPage(sheet.registration.page)
    return await drawSheet(sheet, tiled, async (crop, index) => {
      if (signal.aborted) throw Error('Cancelled')
      progress(index === 0 ? 'Rendering map overview…' : 'Rendering PDF tile ' + index + ' of 4…')
      const {
        width,
        height,
        box: [left, top, w, h],
      } = crop
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const viewport = page.getViewport({ scale: 1 })
      const scaleX = width / (viewport.width * w),
        scaleY = height / (viewport.height * h)
      await page.render({
        canvas,
        viewport,
        transform: [scaleX, 0, 0, scaleY, (-width * left) / w, (-height * top) / h],
        annotationMode: pdfjs.AnnotationMode.DISABLE,
      }).promise
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Could not render PDF page.'))), 'image/jpeg', 0.94),
      )
      canvas.width = canvas.height = 0
      return new Uint8Array(await blob.arrayBuffer())
    })
  } finally {
    signal.removeEventListener('abort', abort)
    await task.destroy()
  }
}
