import type * as PdfJs from 'pdfjs-dist'

let runtime: Promise<typeof PdfJs> | null = null

// The worker reads PDF fingerprints with Uint8Array.toHex. Pick a matching
// runtime and worker before the legacy runtime can polyfill the page's realm.
const nativeBytes = 'toHex' in Uint8Array.prototype && 'toBase64' in Uint8Array.prototype

function modules() {
  return nativeBytes
    ? Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
    : Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')])
}

/**
 * pdf.js on the page's thread, for drawing a PDF's pages into the app's own viewer
 * (`PdfPages`, `src/components/ui/pdf-pages.tsx`). Loaded on first use only, so neither it nor its
 * worker joins the shell. A failed load is tried again on the next call.
 */
export function loadPdfJs(): Promise<typeof PdfJs> {
  runtime ??= modules()
    .then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default
      return pdfjs
    })
    .catch((error: unknown) => {
      runtime = null
      throw error
    })
  return runtime
}
