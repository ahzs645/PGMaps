import { Asset } from 'expo-asset'
import { Directory, File, Paths } from 'expo-file-system'

/**
 * Noto Sans for a map's names, bundled so they are drawn with no network (`assets/fonts`, SIL Open Font License).
 * MapLibre asks for a font by its stack and range, so the files are copied once into folders of those names.
 */
const RANGES = {
  'Noto Sans Regular': {
    '0-255': require('../../assets/fonts/noto-sans-regular-0-255.pbf'),
    '256-511': require('../../assets/fonts/noto-sans-regular-256-511.pbf'),
    '512-767': require('../../assets/fonts/noto-sans-regular-512-767.pbf'),
    '768-1023': require('../../assets/fonts/noto-sans-regular-768-1023.pbf'),
    '7680-7935': require('../../assets/fonts/noto-sans-regular-7680-7935.pbf'),
    '8192-8447': require('../../assets/fonts/noto-sans-regular-8192-8447.pbf'),
  },
  'Noto Sans Bold': {
    '0-255': require('../../assets/fonts/noto-sans-bold-0-255.pbf'),
    '256-511': require('../../assets/fonts/noto-sans-bold-256-511.pbf'),
    '512-767': require('../../assets/fonts/noto-sans-bold-512-767.pbf'),
    '768-1023': require('../../assets/fonts/noto-sans-bold-768-1023.pbf'),
    '7680-7935': require('../../assets/fonts/noto-sans-bold-7680-7935.pbf'),
    '8192-8447': require('../../assets/fonts/noto-sans-bold-8192-8447.pbf'),
  },
} as Record<string, Record<string, number>>

// Change the number with the files.
const folder = () => new Directory(Paths.document, 'map-fonts-1')
const template = () => folder().uri.replace(/\/$/, '') + '/{fontstack}/{range}.pbf'
const files = () =>
  Object.entries(RANGES).flatMap(([font, ranges]) =>
    Object.entries(ranges).map(([range, module]) => ({ font, name: range + '.pbf', module })),
  )

/** The glyph address when every file is in place, for a map that is about to open. */
export function bundledGlyphs(): string | undefined {
  try {
    return files().every(({ font, name }) => new File(folder(), font, name).exists) ? template() : undefined
  } catch {
    return undefined
  }
}

let copying: Promise<string> | undefined
/** Put the files in place the first time. A failed copy is tried again by the next map that opens. */
export function prepareGlyphs(): Promise<string> {
  copying ??= (async () => {
    await Promise.all(
      files().map(async ({ font, name, module }) => {
        const asset = Asset.fromModule(module)
        if (!asset.localUri) await asset.downloadAsync()
        if (!asset.localUri) throw Error('Missing bundled font.')
        new Directory(folder(), font).create({ intermediates: true, idempotent: true })
        const file = new File(folder(), font, name)
        if (!file.exists) file.write(await new File(asset.localUri).bytes())
      }),
    )
    return template()
  })().catch((error: unknown) => {
    copying = undefined
    throw error
  })
  return copying
}
