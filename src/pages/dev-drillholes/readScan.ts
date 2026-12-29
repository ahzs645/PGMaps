import type { PDFPageProxy } from 'pdfjs-dist'
import type { Worker } from 'tesseract.js'
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import lettersUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'
import { readLogPage, type ReadPage, type Word } from '@/lib/drillholes/scanned'
import { loadPdfJs } from '@/lib/pdfPages/pdfjs'

/** Dots an inch that typewritten depths read well at, and the most a side may have. */
const READ_DPI = 200
const MOST_PIXELS = 4000
const POINTS_PER_INCH = 72

export interface Scan {
  pages: number
  /** One page as a picture, `width` pixels across. */
  draw: (page: number, width: number) => Promise<HTMLCanvasElement>
  /** The page's rows: from its own text where that gives any, else from its picture. */
  read: (page: number) => Promise<ReadPage>
  close: () => void
}

/** Opens a PDF or a photo of a log. Everything happens on this device. */
export async function openScan(file: File): Promise<Scan> {
  let reader: Promise<Worker> | null = null
  const fromPicture = async (picture: HTMLCanvasElement) => {
    reader ??= startReader()
    return readLogPage(wordsOf((await (await reader).recognize(picture, { rotateAuto: true }, { blocks: true })).data))
  }
  const stopReader = () => void reader?.then((worker) => worker.terminate()).catch(() => undefined)

  if (file.type.startsWith('image/')) {
    const image = await createImageBitmap(file)
    const draw = (width: number) => {
      const canvas = canvasOf(width, (width * image.height) / image.width)
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
      return canvas
    }
    return {
      pages: 1,
      draw: async (_, width) => draw(width),
      read: () => fromPicture(draw(Math.min(image.width, MOST_PIXELS))),
      close: () => {
        image.close()
        stopReader()
      },
    }
  }

  const pdfjs = await loadPdfJs()
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false, verbosity: 0 })
  const document = await task.promise
  const draw = async (page: PDFPageProxy, width: number) => {
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
    const canvas = canvasOf(viewport.width, viewport.height)
    await page.render({ canvas, viewport }).promise
    return canvas
  }
  return {
    pages: document.numPages,
    draw: async (number, width) => draw(await document.getPage(number), width),
    read: async (number) => {
      const page = await document.getPage(number)
      const { width, height, transform } = page.getViewport({ scale: 1 })
      const { items } = await page.getTextContent()
      const own = readLogPage(
        items.flatMap((item) =>
          'str' in item ? runWords(item.str, item, pdfjs.Util.transform(transform, item.transform)) : [],
        ),
      )
      if (own.rows.length) return own
      const scale = Math.min(READ_DPI / POINTS_PER_INCH, MOST_PIXELS / Math.max(width, height))
      return fromPicture(await draw(page, width * scale))
    },
    close: () => {
      void task.destroy()
      stopReader()
    },
  }
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  return canvas
}

/** A run of text as words, each placed by its share of the run's letters. */
function runWords(text: string, run: { width: number; height: number }, at: number[]): Word[] {
  const height = run.height || Math.hypot(at[2], at[3])
  return [...text.matchAll(/\S+/g)].map((match) => ({
    text: match[0],
    left: at[4] + (run.width * match.index) / text.length,
    right: at[4] + (run.width * (match.index + match[0].length)) / text.length,
    top: at[5] - height,
    bottom: at[5],
  }))
}

type Recognized = Awaited<ReturnType<Worker['recognize']>>['data']

const wordsOf = ({ blocks }: Recognized): Word[] =>
  (blocks ?? [])
    .flatMap(({ paragraphs }) => paragraphs.flatMap(({ lines }) => lines.flatMap(({ words }) => words)))
    .map(({ text, bbox, confidence }) => ({
      text,
      left: bbox.x0,
      right: bbox.x1,
      top: bbox.y0,
      bottom: bbox.y1,
      sure: confidence / 100,
    }))

const absolute = (url: string) => new URL(url, window.location.href).href

/** Tesseract, from this site's own files: left to itself it fetches them from another company's server. */
async function startReader(): Promise<Worker> {
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: absolute(workerUrl),
    corePath: absolute(coreUrl),
    // It adds "/eng.traineddata.gz" to this, which a built file's name does not end in: made part of the query.
    langPath: `${absolute(lettersUrl)}${lettersUrl.includes('?') ? '&' : '?'}file=`,
    workerBlobURL: false,
    cacheMethod: 'none',
  })
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '1' })
  return worker
}
