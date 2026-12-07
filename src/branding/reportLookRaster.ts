/**
 * Readies a brand's report look for a PDF writer (browser only): its cover artwork, the cover's logo and the running
 * pages' mark drawn to PNG, and its faces registered on the document when the brand's PDF fonts are on.
 */
import type { jsPDF } from 'jspdf'
import { logoDataUrl, type BrandLogo, type ExportBrand, type UploadedLogo } from './model'
import { configurePdfBrand } from './pdf'
import { coloursLook } from './reportLook'
import type { LookRaster, PreparedLook } from './reportLookPdf'

async function svgRaster(logo: BrandLogo, maxWidth: number, maxHeight = maxWidth): Promise<LookRaster> {
  const image = new Image()
  image.src = logoDataUrl(logo)
  await image.decode()
  const [, , w, h] = logo.viewBox
  const scale = Math.min(maxWidth / w, maxHeight / h)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const context = canvas.getContext('2d')
  if (!context) throw Error('The brand artwork could not be prepared.')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { dataUrl: canvas.toDataURL('image/png'), format: 'PNG', width: canvas.width, height: canvas.height }
}

/** "December 2026": the cover's date, as the brand's templates print it. */
export const lookDate = (date: Date) => date.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })

/**
 * The selected brand's look, ready for a PDF writer, which registers its faces on its own document (`lookOn`). `uploaded` is the user's own logo (`printedLogo`), which the
 * cover prints in place of the brand's, as every other sheet does.
 */
export async function prepareReportLook(
  selected: ExportBrand,
  options: { uploaded?: UploadedLogo | null; date?: Date } = {},
): Promise<PreparedLook> {
  const { brand } = selected
  const look = brand.look ?? coloursLook(brand.profile)
  const variant = look.cover.logo?.variant ?? 'primary'
  const [art, logo, mark] = await Promise.all([
    look.cover.art ? svgRaster(look.cover.art, 1700, 2400) : null,
    options.uploaded
      ? ({
          dataUrl: options.uploaded.dataUrl,
          format: options.uploaded.format,
          width: options.uploaded.width,
          height: options.uploaded.height,
        } satisfies LookRaster)
      : svgRaster(brand.profile.logos[variant], 1200),
    svgRaster(look.symbol ?? brand.profile.logos.primary, 400),
  ])
  return {
    look,
    art,
    logo,
    mark,
    fonts: { body: 'helvetica', heading: 'helvetica', custom: false },
    register: (pdf: jsPDF) => configurePdfBrand(pdf, selected),
    date: lookDate(options.date ?? new Date()),
  }
}
