import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { livePaths } from '../../../vendor/bcdatamapper/datascrapers/live/sources.mjs'
import { readSite, siteFiles } from '../../../vendor/bcdatamapper/pages/site.mjs'
import {
  contentMappings,
  publicPathMappings,
  optionalPathMappings,
  skippedSourcePaths,
  skippedSourcePrefixes,
  releaseMapping,
} from '../../../scripts/lib/bcdatamapper-mappings.mjs'

// Derive the allowlist from the same two publishers as the web app. Never enumerate public/data,
// which can also contain app documents, other vendors and locally enabled restricted files.
export function bcDataFiles(root) {
  const vendor = join(root, 'vendor/bcdatamapper')
  const mappings = [
    ...contentMappings,
    ...publicPathMappings,
    ...optionalPathMappings.filter(([source]) => existsSync(join(vendor, source))),
    releaseMapping,
  ]
  const files = new Map()
  for (const [source, name] of siteFiles(vendor, { mappings })) {
    const key = relative(vendor, source).split(sep).join('/')
    if (skippedSourcePaths.has(key) || skippedSourcePrefixes.some((prefix) => key.startsWith(prefix))) continue
    if (!existsSync(join(root, 'public/data', name))) continue
    files.set(name, { source, hosted: false })
  }
  for (const [source, name] of siteFiles(vendor, readSite(vendor))) {
    files.set(name, { source, hosted: true })
  }
  return [...files].map(([name, entry]) => ({ name, ...entry, bytes: statSync(entry.source).size }))
}

// A file without an independently checkable format remains usable from the shipped release.
// Never fetch one half of an indexed binary product or a versioned release on its own.
function profile({ name, source, bytes }) {
  if (
    !/\.(geojson|json|csv)(\.gz)?$/.test(name) ||
    !bytes ||
    /(?:^|\/)(?:release|raw-rebuild-seed|cciss|corridor|weather-replays)(?:\/|$)/.test(name)
  )
    return
  const raw = readFileSync(source)
  try {
    const data = name.endsWith('.gz') ? gunzipSync(raw, { maxOutputLength: 96 * 1024 * 1024 }) : raw
    const text = data.toString('utf8').trimStart()
    if (/\.csv(\.gz)?$/.test(name)) return { kind: 'csv', header: text.split(/\r?\n/, 1)[0] }
    const json = JSON.parse(text)
    if (json?.type === 'FeatureCollection' && Array.isArray(json.features)) {
      const features = json.features
      const first = features.find((f) => f?.geometry?.type)
      return {
        kind: 'geojson',
        count: features.length,
        geometry: first?.geometry.type.replace(/^Multi/, ''),
        fields: Object.keys(first?.properties ?? {}).slice(0, 8),
      }
    }
    if (Array.isArray(json)) return { kind: 'array', count: json.length }
    if (json && typeof json === 'object') return { kind: 'object', fields: Object.keys(json).slice(0, 8) }
  } catch {
    // Non-JSON files with a JSON suffix and oversized compressed products stay local.
  }
}

export function stageBcData(root, out) {
  const config = JSON.parse(readFileSync(join(root, 'src/config/data-hosts.json'), 'utf8'))
  const { baseUrl } = config.hosts.find((h) => h.name === 'bcdatamapper')
  const { origin } = JSON.parse(readFileSync(join(root, 'src/config/site.json'), 'utf8'))
  if (![baseUrl, origin].every((url) => new URL(url).protocol === 'https:'))
    throw Error('Expected HTTPS data publishers')
  const files = []
  for (const file of bcDataFiles(root)) {
    const { name, hosted, source } = file
    // BC Power already has separate, explicit snapshot downloads and live controls.
    if (name.startsWith('bc-power/') || !/^(?:[a-z0-9_-][a-z0-9._-]*\/)*[a-z0-9_-][a-z0-9._-]*$/i.test(name)) continue
    if (hosted) {
      const destination = join(out, 'bc-data', name)
      mkdirSync(dirname(destination), { recursive: true })
      copyFileSync(source, destination)
    }
    const shape = profile(file)
    if (shape || hosted) files.push({ name, hosted, shape, live: livePaths.includes(name) })
  }
  for (const name of livePaths) {
    if (!files.some((f) => f.name === name && f.shape))
      throw Error('Missing public snapshot for ' + name + '. Run npm run data:sync-from-bcdatamapper.')
  }
  console.log(
    'BCDataMapper:',
    livePaths.length,
    'live paths,',
    files.filter((f) => !f.live && f.shape).length,
    'published paths,',
    files.filter((f) => f.hosted).length,
    'bundled host files',
  )
  return { files, baseUrl, appUrl: origin + '/data' }
}
