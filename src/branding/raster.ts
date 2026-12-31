import type { RasterImage } from '../lib/mapSheet/drawOps'
import { logoDataUrl, type BrandRecord } from './model'
import type { PdfLogo } from './pdf'
import { getBrandingState, initializeBranding, printedLogo, type BrandingState } from './store'

/** The sheet engine already has a user-logo slot, expressed as an embedded raster. */
export async function brandLogoRaster(
  brand: BrandRecord,
  variant: 'primary' | 'reverse' = 'primary',
): Promise<RasterImage> {
  const logo = brand.profile.logos[variant]
  const image = new Image()
  image.src = logoDataUrl(logo)
  await image.decode()
  const space = brand.profile.identity?.logo?.clearSpaceRatio ?? 0
  const totalWidth = logo.viewBox[2] * (1 + 2 * space),
    totalHeight = logo.viewBox[3] + 2 * space * logo.viewBox[2]
  const scale = Math.min(1200 / totalWidth, 600 / totalHeight)
  const width = Math.max(1, Math.round(totalWidth * scale)),
    height = Math.max(1, Math.round(totalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw Error('The brand logo could not be prepared.')
  const padding = space * logo.viewBox[2] * scale
  context.drawImage(image, padding, padding, logo.viewBox[2] * scale, logo.viewBox[3] * scale)
  return { kind: 'url', url: canvas.toDataURL('image/png'), format: 'PNG', width, height }
}

/** A person's own logo on a white plate: it was drawn for white paper, and there is no other drawing of it. */
async function onPlate(logo: { dataUrl: string; width: number; height: number }): Promise<RasterImage> {
  const image = new Image()
  image.src = logo.dataUrl
  await image.decode()
  const room = Math.round(logo.height * 0.12)
  const canvas = document.createElement('canvas')
  canvas.width = logo.width + 2 * room
  canvas.height = logo.height + 2 * room
  const context = canvas.getContext('2d')
  if (!context) throw Error('The logo could not be prepared.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, room, room, logo.width, logo.height)
  return {
    kind: 'url',
    url: canvas.toDataURL('image/png'),
    format: 'PNG',
    width: canvas.width,
    height: canvas.height,
  }
}

/**
 * The logo a printed sheet or report takes (`printedLogo`): the user's own as is, else the brand's rasterised. For a
 * `dark` page, the brand's reverse artwork, or the user's own on a white plate.
 */
export async function printedLogoRaster(state: BrandingState, dark = false): Promise<RasterImage | null> {
  const chosen = printedLogo(state)
  if (!chosen) return null
  if (chosen.source === 'uploaded') {
    if (dark) return onPlate(chosen.logo)
    const { dataUrl, format, width, height } = chosen.logo
    return { kind: 'url', url: dataUrl, format, width, height }
  }
  return brandLogoRaster(chosen.brand, dark ? 'reverse' : 'primary')
}

/** The printed logo as a PDF writer that draws without waiting takes it (`drawPdfLogoRight`), or null. */
export async function printedPdfLogo(state?: BrandingState, dark = false): Promise<PdfLogo | null> {
  if (!state) await initializeBranding()
  const raster = await printedLogoRaster(state ?? getBrandingState(), dark)
  return raster?.kind === 'url'
    ? { dataUrl: raster.url, format: raster.format, width: raster.width, height: raster.height }
    : null
}
