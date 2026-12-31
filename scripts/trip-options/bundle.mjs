/**
 * Packs the trip-options library and its command line into one file with no dependencies, for a trip package to carry:
 *
 *     node scripts/trip-options/bundle.mjs <package>/scripts/trip-options.mjs
 */
import { build } from 'esbuild'
import console from 'node:console'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

const [out] = process.argv.slice(2)
if (!out) {
  console.error('Name the file to write, for example my-trip/scripts/trip-options.mjs')
  process.exit(1)
}
await build({
  entryPoints: [fileURLToPath(new URL('./cli.ts', import.meta.url))],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  banner: { js: '// Generated from PGMaps by scripts/trip-options/bundle.mjs. See docs/trip-options.md. Do not edit.' },
})
console.log(`Wrote ${out}`)
