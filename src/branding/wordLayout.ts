/** Each font file's bytes, fetched once a session. */
const fontBytes = new Map<string, Promise<Uint8Array>>()

async function wordFonts() {
  const [{ createFontProvider }, { WORD_FONT_URLS }] = await Promise.all([
    import('document-kit/layout'),
    import('./wordLayoutFonts'),
  ])
  return createFontProvider(({ file }) => {
    const url = WORD_FONT_URLS[file]
    // A face this build does not serve is drawn in Arimo and reported as a loss, never fetched from elsewhere.
    if (!url) return undefined
    let bytes = fontBytes.get(file)
    if (!bytes) {
      bytes = fetch(url).then(async (response) => {
        if (!response.ok) throw new Error(`The font ${file} did not load (${response.status}).`)
        return new Uint8Array(await response.arrayBuffer())
      })
      bytes.catch(() => fontBytes.delete(file))
      fontBytes.set(file, bytes)
    }
    return bytes
  })
}

/** What the layout could not draw as the Word file has it, beyond drawing Arial in its stand-in, in a sentence. */
function layoutNotes(losses: ReadonlyArray<{ severity: string; detail: string }>): string | undefined {
  const notes = losses
    .filter((loss) => loss.severity === 'dropped')
    .map((loss) => `Not drawn: ${loss.detail.replace(/\.$/, '')}.`)
  return notes.length ? notes.join(' ') : undefined
}

/** The Word file laid out to a PDF by the kit, so its pages are the Word file's pages. */
export async function wordPdf(docx: Uint8Array): Promise<{ bytes: Uint8Array; notes?: string }> {
  const [{ docxToPdf }, fonts] = await Promise.all([import('document-kit/layout'), wordFonts()])
  const pdf = await docxToPdf(docx, { fonts })
  return { bytes: pdf.bytes, notes: layoutNotes(pdf.losses) }
}

/** The Word file's pages as pictures in one HTML page: the preview of the very bytes the download saves. */
export async function wordPagesHtml(docx: Uint8Array): Promise<string> {
  const [{ docxToPages }, fonts] = await Promise.all([import('document-kit/layout'), wordFonts()])
  const { pages, pageSizes } = await docxToPages(docx, { fonts })
  const body = pages
    .map(
      (svg, i) =>
        `<figure style="max-width:${pageSizes[i]?.widthPt ?? 612}pt">${svg.replace(/^<\?xml[^>]*>\s*/, '')}<figcaption>Page ${i + 1} of ${pages.length}</figcaption></figure>`,
    )
    .join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Word pages</title><style>body{margin:0;padding:12px;background:#e2e8f0;font:11px system-ui,sans-serif;color:#475569}figure{margin:0 auto 14px}figure svg{display:block;width:100%;height:auto;box-shadow:0 1px 3px rgba(15,23,42,.25)}figcaption{text-align:center;margin-top:3px}</style></head><body>${body}</body></html>`
}
