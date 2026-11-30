/**
 * A drawing of the illustrated map as a request a worker can take: plain data, posted by
 * structured clone. The page builds the map off its own thread (`drawing.worker.ts` in the
 * workshop): the page 8 patch field takes 1.6–2.1 s, and building it in the page froze every
 * control for that long on each change. The SVG is exactly what the same options give in the page.
 * No DOM or network access.
 */
import { buildIllustratedMapSvg, type IllustratedMapOptions } from './index'
import { buildGeographicMapSvg, type GeographicMapOptions } from './geographic'
import type { LetteringFont, LetteringFontSource } from './lettering'

/** A map theme's lettering as it crosses to a worker: font files, not glyph functions. */
export interface PortableLettering {
  places?: LetteringFontSource
  regions?: LetteringFontSource
  body?: { family: string; src: string }
}

export type DrawingRequest =
  | { kind: 'geographic'; options: Omit<GeographicMapOptions, 'lettering'>; lettering?: PortableLettering }
  | { kind: 'schematic'; options: IllustratedMapOptions }

/**
 * The lettering as font files, or `null` when a font was not read from a file (it has no
 * `source`) and so cannot be read again in a worker.
 */
export function portableLettering(lettering: GeographicMapOptions['lettering']): PortableLettering | undefined | null {
  if (!lettering) return undefined
  const portable: PortableLettering = {}
  for (const role of ['places', 'regions'] as const) {
    const font = lettering[role]
    if (!font) continue
    if (!font.source) return null
    portable[role] = font.source
  }
  if (lettering.body) portable.body = lettering.body
  return portable
}

/** A geographic drawing's request; `null` when its lettering cannot cross to a worker. */
export function geographicRequest(options: GeographicMapOptions): DrawingRequest | null {
  const { lettering, ...rest } = options
  const portable = portableLettering(lettering)
  if (portable === null) return null
  return portable ? { kind: 'geographic', options: rest, lettering: portable } : { kind: 'geographic', options: rest }
}

/** The lettering read back from its font files, by `read` (`letteringFontFromBytes`). */
export function restoreLettering(
  portable: PortableLettering | undefined,
  read: (source: LetteringFontSource) => LetteringFont,
): GeographicMapOptions['lettering'] {
  if (!portable) return undefined
  return {
    ...(portable.places ? { places: read(portable.places) } : {}),
    ...(portable.regions ? { regions: read(portable.regions) } : {}),
    ...(portable.body ? { body: portable.body } : {}),
  }
}

/** The SVG a request draws, with its lettering already read back. */
export function buildDrawing(request: DrawingRequest, lettering?: GeographicMapOptions['lettering']): string {
  return request.kind === 'geographic'
    ? buildGeographicMapSvg({ ...request.options, ...(lettering ? { lettering } : {}) })
    : buildIllustratedMapSvg(request.options)
}
