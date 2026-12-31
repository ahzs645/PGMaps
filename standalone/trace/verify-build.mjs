#!/usr/bin/env node
/**
 * Checks a standalone Trace build before it is uploaded: the page and its 404 fallback, every script
 * and stylesheet the page names, Trace's own public files and sample data, and no PGMaps data or
 * service worker. Reads the base the build was made with from its own HTML, so
 * it holds at a domain's root and under any subpath. Usage: node verify-build.mjs [dist]
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const dist = path.resolve(process.argv[2] ?? path.join(here, 'dist'))
const problems = []
const need = (ok, message) => ok || problems.push(message)
const read = (rel) => fs.readFileSync(path.join(dist, rel), 'utf8')
const exists = (rel) => fs.existsSync(path.join(dist, rel))

need(exists('index.html'), 'index.html is missing')
const html = exists('index.html') ? read('index.html') : ''
need(exists('404.html') && read('404.html') === html, '404.html must be a copy of index.html (the router fallback)')
const manifest = exists('source-manifest.json') ? JSON.parse(read('source-manifest.json')) : null
need(manifest?.schema === 'pgmaps-trace-standalone-source-v1', 'source-manifest.json is missing or of another schema')

const base = manifest?.settings?.TRACE_BASE
  ? `/${manifest.settings.TRACE_BASE.replace(/^\/+|\/+$/g, '')}/`.replace('//', '/')
  : null
const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
  .map((m) => m[1])
  .filter((url) => !/^(https?:|data:|#)/.test(url))
need(assets.length > 0, 'index.html names no scripts or stylesheets')
for (const url of assets) {
  if (base) need(url.startsWith(base), `${url} is not below the build's base ${base}`)
  const rel = base && url.startsWith(base) ? url.slice(base.length) : url.replace(/^\//, '')
  need(exists(rel), `index.html names ${url}, which the build does not contain`)
}

for (const file of manifest?.files ?? [])
  need(exists(file.path), `${file.path} is listed in source-manifest.json but missing`)
for (const rel of ['brand/access.css', 'brand/six-dot-micro.svg']) need(exists(rel), `${rel} is missing`)
const files = fs.readdirSync(path.join(dist, 'assets'))
// The sample project and the GeoSampa snapshot are fetched by URL (`?url`), so they ship as assets.
for (const name of ['project', 'geosampa'])
  need(
    files.some((file) => new RegExp(`^${name}-.*\\.json$`).test(file)),
    `the ${name}.json sample is missing from assets/`,
  )
need(!exists('data'), 'the build contains data/: Trace ships no PGMaps data')
need(!exists('sw.js'), "the build contains PGMaps' service worker")

if (problems.length) {
  console.error(`The Trace build at ${dist} is not ready:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
console.log(
  `Trace build verified at ${dist} (base ${base ?? 'unknown'}, ${assets.length} page assets, ${manifest.files.length} public files).`,
)
