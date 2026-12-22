/**
 * A document-kit document as the files a person downloads (browser only): dressed in the brand this browser has
 * chosen for exports and written by the kit as the HTML page, the Word file and, from the Word file's layout, the
 * PDF. One document, so the three say the same thing in the same order and look. It is to a kit document what
 * `downloadBrandedHtml` (`presentation.ts`) is to a report that writes its own HTML.
 *
 * Every part of the kit and the branding is loaded here on demand, never with a page. The brand goes on as it goes
 * on the route card's Word report (`brandedDocument`: its colours over the theme, its table design over the tables,
 * its faces where they may be embedded), with the printed logo in each page's head and the brand's notice in its
 * foot, as `brandedHtml` gives an HTML report.
 */
import type { Block, DarkOptions, Document, ImageData, InlineImage, ParagraphBlock } from 'document-kit'

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** The printed logo's box in a page's head, points. */
const LOGO_BOX = { width: 130, height: 26 }

/** How a kit document is written. */
export interface KitFileOptions {
  /** On dark paper (the kit's `darkDocument`): the page's colour, or true for the kit's own. White paper by default. */
  dark?: boolean | DarkOptions
}

const bytesOf = (dataUrl: string) =>
  Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))

/** The printed logo fitted into its box, as a line of a page's head (set in the theme's header look by the writer). */
function logoLine(logo: { dataUrl: string; format: string; width: number; height: number }): ParagraphBlock {
  const scale = Math.min(LOGO_BOX.width / logo.width, LOGO_BOX.height / logo.height)
  const image: ImageData = {
    bytes: bytesOf(logo.dataUrl),
    format: logo.format === 'JPEG' ? 'jpeg' : 'png',
    width: logo.width,
    height: logo.height,
  }
  const run: InlineImage = {
    type: 'image',
    image,
    width: Math.round(logo.width * scale * 100) / 100,
    height: Math.round(logo.height * scale * 100) / 100,
    alt: 'Logo',
  }
  return { type: 'paragraph', content: [run] }
}

/** A paged file's foot: the document's title, and the page of the pages. */
const pageFoot = (title: string): ParagraphBlock => ({
  type: 'paragraph',
  tabs: [{ at: 'end', align: 'right' }],
  content: [
    { type: 'text', text: title },
    { type: 'tab' },
    { type: 'text', text: 'Page ' },
    { type: 'field', field: 'page' },
    { type: 'text', text: ' of ' },
    { type: 'field', field: 'pages' },
  ],
})

/**
 * The document as this browser's exports print it: the export brand's look and faces over it, the printed logo in
 * each page's head and the brand's notice in its foot. `paged` adds the page number, for the Word file and the PDF;
 * the HTML page's sheets are one a section whatever their length, so it prints none.
 */
async function dressed(document: Document, { paged, dark }: { paged: boolean } & KitFileOptions) {
  const [{ brandForExport }, { exportLook }, look, { printedPdfLogo }, docx, kit] = await Promise.all([
    import('./store'),
    import('./reportLook'),
    import('./reportLookWord'),
    import('./raster'),
    import('document-kit/docx'),
    dark ? import('document-kit') : null,
  ])
  const [{ brand }, logo] = await Promise.all([brandForExport(), printedPdfLogo(undefined, !!dark)])
  // Its faces only where the kit embeds them: a file naming a face it does not carry prints in another.
  const fonts = look.embedsFonts(docx) ? look.wordFonts(brand) : null
  const branded = look.brandedDocument(document, exportLook(brand))
  const header: Block[] | undefined = logo ? [logoLine(logo)] : undefined
  const notice = brand?.brand.profile.provenance.status.trim()
  const footer: Block[] = [
    ...(paged ? [pageFoot(document.metadata?.title ?? '')] : []),
    ...(notice ? [{ type: 'paragraph', content: notice } satisfies ParagraphBlock] : []),
  ]
  const ready: Document = {
    ...branded,
    theme: look.fontTheme(branded.theme ?? {}, fonts),
    sections: branded.sections.map((section) => ({
      ...section,
      ...(header ? { header } : {}),
      ...(footer.length ? { footer } : {}),
    })),
  }
  // Last, so the brand's own colours are turned over with the rest.
  const written = kit ? kit.darkDocument(ready, dark === true ? {} : (dark as DarkOptions)) : ready
  return { document: written, fonts, docx, embedding: look.embedding(fonts) }
}

/** The document as one self-contained HTML page: a preview, and the very file that downloads. */
export async function kitDocumentHtml(document: Document, options: KitFileOptions = {}): Promise<string> {
  const [{ document: ready, fonts }, { writeHtml }] = await Promise.all([
    dressed(document, { ...options, paged: false }),
    import('document-kit/html'),
  ])
  return writeHtml(ready, { responsive: true, ...(fonts ? { fonts: fonts.faces } : {}) })
}

/** The document as a Word file. `day` (YYYY-MM-DD) pins the file's dates, so the same document writes the same bytes. */
export async function kitDocumentDocx(
  document: Document,
  day: string,
  embeddedWorkbook?: { bytes: Uint8Array; name: string },
  options: KitFileOptions = {},
): Promise<Uint8Array> {
  const { document: ready, docx, embedding } = await dressed(document, { ...options, paged: true })
  return docx.writeDocx(
    { ...ready, metadata: { ...ready.metadata, created: `${day}T00:00:00Z` } },
    { ...embedding, embeddedWorkbook },
  )
}

/**
 * The document as a PDF: the Word file laid out by the kit, so its pages are the Word file's pages. `notes` says what
 * the layout could not draw as the Word file has it.
 */
export async function kitDocumentPdf(
  document: Document,
  day: string,
  options: KitFileOptions = {},
): Promise<{ bytes: Uint8Array; notes?: string }> {
  // The kit's layout with the same bundled faces used by the VIA report.
  const [bytes, { wordPdf }] = await Promise.all([
    kitDocumentDocx(document, day, undefined, options),
    import('./wordLayout'),
  ])
  return wordPdf(bytes)
}
