/**
 * The VIA report's Word outputs in the browser (Save & export's *Word* and *PDF from the Word layout*, and the Word
 * file's preview): the report built through document-kit's recipe engine from its JSON recipe
 * (`viaReport/recipeRoute.ts`), placed on the PDF's pages by `viaReport/word.ts` and written by the kit's Word writer,
 * and that same file laid out by the kit to a PDF or to page pictures. Every part of the kit, the recipes and the
 * fonts is loaded here on demand, never with the page. The layout reaches the network only for the fonts this build
 * serves (`wordLayoutFonts.ts`).
 */
import type { ReportLook } from '@/branding/reportLook'
import type { WordFonts } from '@/branding/reportLookWord'
import type { RecipeRouteInput } from './viaReport/recipeRoute'

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * The report as a Word file, through the recipe engine. `created` pins the file's dates, so the same report writes
 * the same bytes. The direct route (`reportDocx`) writes the same bytes and stays as the test oracle
 * (`viaReport/recipeRoute.test.ts`).
 */
export async function viaReportDocx(
  input: Omit<RecipeRouteInput, 'options'>,
  created: string,
  look: ReportLook | null = null,
  fonts: WordFonts | null = null,
): Promise<Uint8Array> {
  const [kit, docx, recipe, { recipeReportDocx }, { embedsFonts }] = await Promise.all([
    import('document-kit'),
    import('document-kit/docx'),
    import('document-kit/recipe'),
    import('./viaReport/recipeRoute'),
    import('@/branding/reportLookWord'),
  ])
  // The brand's faces only where the kit embeds them: a Word file naming a face it does not carry prints in another.
  return recipeReportDocx(
    { recipe, imageInfo: kit.imageInfo, writeDocx: docx.writeDocx },
    { ...input, options: { created, look, fonts: embedsFonts(docx) ? fonts : null } },
  )
}

export { wordPdf as viaReportWordPdf, wordPagesHtml as viaReportWordPagesHtml } from '@/branding/wordLayout'
