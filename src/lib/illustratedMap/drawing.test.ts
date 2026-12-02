import './geographyTesting'
import { describe, expect, it } from 'vitest'
import { buildDrawing, geographicRequest, portableLettering, restoreLettering } from './drawing'
import { buildGeographicMapSvg } from './geographic'
import { buildIllustratedMapSvg } from './index'
import { letteringFontFromBytes } from './letteringFont'
import { mapThemeOptions, readMapTheme, writeMapTheme } from './mapTheme'
import { MAP_THEME_PRESETS } from './mapThemePresets'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const preset = MAP_THEME_PRESETS.find((candidate) => candidate.id === 'page8-great-forest')!
const themeOptions = async () =>
  mapThemeOptions(
    await readMapTheme(
      await writeMapTheme({
        ...preset.theme,
        fonts: preset.fonts.map(({ fontPath, ...entry }) => ({
          ...entry,
          bytes: new Uint8Array(readFileSync(join('public', fontPath))),
        })),
      }),
    ),
  )

describe('drawings as worker requests', () => {
  it('draws exactly what the page draws, with no lettering', () => {
    const options = { coverage: 'northern' as const, labelSet: 'page8' as const, channelGap: 1.2 }
    const request = geographicRequest(options)!
    expect(request).toEqual({ kind: 'geographic', options })
    expect(buildDrawing(request)).toBe(buildGeographicMapSvg(options))
    expect(buildDrawing({ kind: 'schematic', options: { transparentBackground: true } })).toBe(
      buildIllustratedMapSvg({ transparentBackground: true }),
    )
  })

  it("posts a theme's fonts as their files and letters the same map from them", async () => {
    const options = await themeOptions()
    const request = geographicRequest({ ...options, layers: { hatching: false } })!
    expect(request.kind).toBe('geographic')
    if (request.kind !== 'geographic') return
    // Plain data: no glyph functions cross to the worker.
    expect(structuredClone(request)).toEqual(request)
    expect(request.lettering?.places?.bytes).toBeInstanceOf(Uint8Array)
    const lettering = restoreLettering(structuredClone(request.lettering), (source) =>
      letteringFontFromBytes(source.bytes, source),
    )
    expect(buildDrawing(request, lettering)).toBe(buildGeographicMapSvg({ ...options, layers: { hatching: false } }))
  })

  it('keeps a font it cannot post in the page', () => {
    const glyphless = { name: 'In memory', unitsPerEm: 1000, glyph: () => undefined }
    expect(portableLettering({ places: glyphless })).toBeNull()
    expect(geographicRequest({ lettering: { places: glyphless } })).toBeNull()
    expect(portableLettering(undefined)).toBeUndefined()
  })
})
