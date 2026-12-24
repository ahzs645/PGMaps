/**
 * A map package: another illustrated map, whole, as one file to open in the workshop. On disk it is
 * a ZIP of `map.json` (its name, credits and the map's checksum), `map.html` (the map as one page
 * that needs no other file) and a `README.txt`.
 *
 * The page is someone's program, so it is only ever run in a frame with no origin of its own
 * (`MAP_PACKAGE_SANDBOX`) under a policy that lets it load nothing from outside itself
 * (`mapPackageDocument`): it cannot read this site's storage or pages, or reach the network. No DOM
 * or network access here.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { z } from 'zod'

export const MAP_PACKAGE_TYPE = 'pgmaps-map-package'
export const MAP_PACKAGE_VERSION = 1
export const MAP_PACKAGE_LIMITS = Object.freeze({ zipBytes: 80 * 1024 * 1024, mapBytes: 120 * 1024 * 1024 })

const packageSchema = z.strictObject({
  type: z.literal(MAP_PACKAGE_TYPE),
  version: z.literal(MAP_PACKAGE_VERSION),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).optional(),
  /** Whose work it is, and what may be done with it. */
  credits: z.string().max(4000).optional(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
})
export type MapPackage = z.infer<typeof packageSchema>
export interface MapPackageFiles {
  info: MapPackage
  html: Uint8Array
}

const checksum = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')

export async function writeMapPackage(
  { name, description, credits }: Pick<MapPackage, 'name' | 'description' | 'credits'>,
  html: Uint8Array,
): Promise<Uint8Array> {
  if (html.byteLength > MAP_PACKAGE_LIMITS.mapBytes) throw new Error('The map is larger than 120 MB.')
  const info = packageSchema.parse({
    type: MAP_PACKAGE_TYPE,
    version: MAP_PACKAGE_VERSION,
    name,
    description,
    credits,
    sha256: await checksum(html),
  })
  const readme = [
    `${info.name}: a PGMaps map package.`,
    '',
    ...(info.description ? [info.description, ''] : []),
    'To open it: PGMaps, Illustrated map workshop, Map packages, Import package. map.html also opens by itself.',
    '',
    `Credits: ${info.credits ?? 'none given.'}`,
    '',
  ].join('\n')
  return zipSync({
    'map.json': strToU8(JSON.stringify(info, null, 2) + '\n'),
    'README.txt': strToU8(readme),
    'map.html': [html, { level: 6 }],
  })
}

/** Read a package ZIP: `map.json` and `map.html` only, within the size limits, the map as it was packed. */
export async function readMapPackage(bytes: Uint8Array): Promise<MapPackageFiles> {
  if (bytes.byteLength > MAP_PACKAGE_LIMITS.zipBytes) throw new Error('Choose a map package smaller than 80 MB.')
  let tooLarge = false
  let members: Record<string, Uint8Array>
  try {
    members = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (name !== 'map.json' && name !== 'map.html') return false
        const fits = originalSize <= (name === 'map.json' ? 64 * 1024 : MAP_PACKAGE_LIMITS.mapBytes)
        if (!fits) tooLarge = true
        return fits
      },
    })
  } catch {
    throw new Error('This is not a map package ZIP.')
  }
  if (tooLarge) throw new Error('The package expands beyond the map package limits.')
  const [json, html] = [members['map.json'], members['map.html']]
  if (!json || !html)
    throw new Error(
      members['map.json'] || members['map.html']
        ? 'The package is missing its map.json or map.html.'
        : 'The ZIP has no map.json, so it is not a map package.',
    )
  let value: unknown
  try {
    value = JSON.parse(strFromU8(json))
  } catch {
    throw new Error('The package’s map.json is not JSON.')
  }
  const result = packageSchema.safeParse(value)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new Error(`The map package is not valid at ${issue.path.join('.') || 'its top level'}: ${issue.message}`)
  }
  if ((await checksum(html)) !== result.data.sha256)
    throw new Error('map.html is not the map the package was made with.')
  return { info: result.data, html }
}

/** What the frame may do: run, and open a credit's link in a tab. Never `allow-same-origin`. */
export const MAP_PACKAGE_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox'
const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' blob:",
  'worker-src blob: data:',
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data: blob:',
  'media-src data: blob:',
  'connect-src data: blob:',
].join('; ')
/** The package's page to put in the frame: its policy first, before anything of its own is read. */
export const mapPackageDocument = (html: Uint8Array): BlobPart[] => [
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">`,
  html as Uint8Array<ArrayBuffer>,
]
