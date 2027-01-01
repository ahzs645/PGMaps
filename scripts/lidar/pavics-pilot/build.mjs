// Bundle the production reference and two isolated, in-memory benchmark variants.
// Guard each substitution so a changed reference cannot silently change the trial.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
const root = dirname(fileURLToPath(import.meta.url))
function replaceOnce(contents, from, to) {
  assert.equal(contents.split(from).length, 2, 'Review the changed watershed source before retesting: ' + from)
  return contents.replace(from, to)
}
const file = (n) => resolve(root, '../../../src/lib/watershed', n + '.ts')
const variants = {
  fast() {
    let code = readFileSync(file('terrainScreen'), 'utf8')
    code = replaceOnce(code, 'MISSING, routeSurface', 'MISSING, fillDepressions, flowDirections, flowAccumulation')
    return replaceOnce(
      code,
      'const { directions, accumulation } = routeSurface(grid)',
      'const directions=flowDirections(fillDepressions(grid).filled), accumulation=flowAccumulation(directions,grid)',
    )
  },
  shared() {
    let code = readFileSync(file('flow'), 'utf8')
    code = replaceOnce(code, 'function streamSegments(', 'export function streamSegments(')
    code = replaceOnce(
      code,
      'export function extractStreams(',
      'export function extractStreams(flowPath: Float64Array,',
    )
    return replaceOnce(code, 'const flowPath = longestFlowPath(dirs, grid, next)', '')
  },
}
assert(process.argv[2], 'Supply a path for the Node bundle outside the checkout')
await build({
  entryPoints: [resolve(root, 'compare.mjs')],
  outfile: process.argv[2],
  platform: 'node',
  target: 'node22',
  minify: true,
  bundle: true,
  plugins: [
    {
      name: 'isolated-variants',
      setup(build) {
        build.onResolve({ filter: /\/watershed\/(fast|shared)$/ }, ({ path }) => ({
          path: path.split('/').at(-1),
          namespace: 'trial',
        }))
        build.onLoad({ filter: /.*/, namespace: 'trial' }, ({ path }) => ({
          loader: 'ts',
          resolveDir: dirname(file('flow')),
          contents: variants[path](),
        }))
      },
    },
  ],
})
