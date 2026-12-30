/**
 * Gaussian splats from photos, on a rented Colab machine or on this computer (`docs/photo-library-server.md`).
 *
 *   npm run splats -- start <folder> --title <name> [--gpu T4] [--minutes 60] [--steps 15000] [--splats 600000]
 *                                               a folder with images/ and sparse/0/, as COLMAP leaves it
 *   npm run splats -- here <folder> --title <name>
 *                                               makes one on this computer instead, for nothing (`here.mjs`)
 *
 * It goes through the Colab runner: `npm run colab` sets that up, and shows, stops and fetches its jobs.
 */
import console from 'node:console'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { parseArgs } from 'node:util'
import { colabRunner } from '../../colab/reach.mjs'
import { makeHere } from './here.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    title: { type: 'string' },
    gpu: { type: 'string' },
    minutes: { type: 'string', default: '60' },
    steps: { type: 'string' },
    splats: { type: 'string' },
    shrink: { type: 'string' },
    keep: { type: 'boolean' },
    project: { type: 'string', default: 'unbc' },
  },
})
const [doing, folder, more] = positionals
/** What may be asked of the training: the least, the most, and what it is unless said. */
const LIMITS = { steps: [1000, 60_000, 15_000], splats: [50_000, 3_000_000, 600_000], shrink: [1, 8, 2] }
const numbers = Object.fromEntries(
  Object.entries(LIMITS).flatMap(([key, [least, most]]) => {
    if (values[key] === undefined) return []
    const value = Number(values[key])
    if (!Number.isInteger(value) || value < least || value > most) throw Error(`--${key}: ${least} to ${most}.`)
    return [[key, value]]
  }),
)
if (doing === 'here' && folder && !more) {
  const { title, project, keep } = values
  await makeHere(path.resolve(folder), { ...numbers, title, project, keep })
} else if (doing === 'start' && folder && !more) {
  if (!(await readdir(folder)).includes('images') || !(await readdir(path.join(folder, 'sparse/0'))).length)
    throw Error('The folder needs images/ and sparse/0/.')
  const usual = Object.fromEntries(Object.entries(LIMITS).map(([key, [, , value]]) => [key, value]))
  const job = await colabRunner().start(folder, {
    kind: 'splat',
    title: values.title,
    gpu: values.gpu,
    minutes: Number(values.minutes),
    options: { ...usual, ...numbers },
    // It appears among the project's 3D views when it is done.
    view: true,
    code: { 'job.py': fileURLToPath(new URL('./gsplat-job.py', import.meta.url)) },
  })
  console.log(`Job ${job.id}. See: npm run colab -- status`)
} else {
  console.error('One of: start <folder> --title <name>, here <folder> --title <name>')
  process.exit(2)
}
