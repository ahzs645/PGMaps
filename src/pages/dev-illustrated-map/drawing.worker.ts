/**
 * Builds the illustrated map's SVG off the page's thread (`drawing.ts`). Replies with the file as
 * written and the preview the browser shows (hatch strokes batched by `buildPreviewSvg`), both as
 * Blobs, which cross back without copying their megabytes. The hatch field is cached here
 * (`hatching.ts`), so a change that leaves it alone (a label, a road, the channel gap) skips it.
 */
import { buildDrawing, restoreLettering, type DrawingRequest } from '@/lib/illustratedMap/drawing'
import type { LetteringFont, LetteringFontSource } from '@/lib/illustratedMap/lettering'
import { loadGeographyPaths } from '@/lib/illustratedMap/geographyPathsLoad'
import { buildPreviewSvg } from '@/lib/illustratedMap/preview'

export interface DrawingAsk {
  id: number
  request: DrawingRequest
}
export type DrawingReply = { id: number; file: Blob; preview: Blob; ms: number } | { id: number; error: string }

const SVG_TYPE = 'image/svg+xml;charset=utf-8'

/** Fonts read once, by their bytes: the same theme is posted again with every change. */
const fonts = new Map<string, LetteringFont>()
function fontKey({ bytes, name, capitalAlternates }: LetteringFontSource) {
  // FNV-1a over the bytes: a theme's font is posted afresh, so identity cannot key it.
  let hash = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193)
  return `${bytes.length}:${hash >>> 0}:${name ?? ''}:${capitalAlternates ?? ''}`
}

self.onmessage = async ({ data }: MessageEvent<DrawingAsk>) => {
  const { id, request } = data
  try {
    const started = performance.now()
    let lettering
    if (request.kind === 'geographic' && request.lettering) {
      // opentype.js loads only when a theme brings its own fonts.
      const { letteringFontFromBytes } = await import('@/lib/illustratedMap/letteringFont')
      lettering = restoreLettering(request.lettering, (source) => {
        const key = fontKey(source)
        let font = fonts.get(key)
        if (!font) fonts.set(key, (font = letteringFontFromBytes(source.bytes, source)))
        return font
      })
    }
    // The geography's large paths, fetched once from the asset the page loads too.
    if (request.kind === 'geographic') await loadGeographyPaths()
    const svg = buildDrawing(request, lettering)
    const previewSvg = buildPreviewSvg(svg)
    const file = new Blob([svg], { type: SVG_TYPE })
    const preview = previewSvg === svg ? file : new Blob([previewSvg], { type: SVG_TYPE })
    self.postMessage({ id, file, preview, ms: performance.now() - started } satisfies DrawingReply)
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies DrawingReply)
  }
}
