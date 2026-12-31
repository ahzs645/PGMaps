/* global fetch */
/**
 * Makes a splat on this computer, for nothing, and puts it on the photo server (`docs/photo-library-server.md`).
 *
 *   npm run splats -- here <folder> --title <name> [--steps 10000] [--splats 600000] [--shrink 2] [--keep]
 *
 * The folder has `images/`. With `sparse/0/` as well, as COLMAP leaves it, those cameras are used and the splat stays in
 * their metres. Without it the cameras are worked out from the photos first.
 *
 * Spirula Studio does the work. It is GPL-3 and stays a program of its own: fetched from its own releases, held to one
 * version and checksum, never part of this repository or of the page. It runs with no network, so no photo can leave.
 */
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import console from 'node:console'
import { constants, existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { shotsOf } from './cameras.mjs'
import { buildViewer } from './viewer-page.mjs'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const KEPT = path.join(ROOT, 'node_modules/.cache/splats')
const VERSION = '2026.12.15'
const DISK = {
  url: `https://github.com/harry7557558/spirula-studio/releases/download/v${VERSION}/spirula-${VERSION}-macos-vulkan-arm64.dmg`,
  sha256: '6f165a5beed0ea0953b79c91d5d5334cac082eb8d01ba439aed328c4d324de1d',
}
const NO_NETWORK = '(version 1)(allow default)(deny network*)'

/** The program: the one `SPIRULA` names, or the kept one, fetched the first time. */
async function program() {
  if (process.env.SPIRULA) return process.env.SPIRULA
  const app = path.join(KEPT, `spirula-${VERSION}.app`)
  const inside = path.join(app, 'Contents/MacOS/spirula')
  if (existsSync(inside)) return inside
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw Error('On this computer, install Spirula Studio yourself and put its path in SPIRULA.')
  console.log('Fetching Spirula Studio, the first time only (89 MB).')
  await mkdir(KEPT, { recursive: true })
  const answer = await fetch(DISK.url)
  if (!answer.ok) throw Error(`Spirula Studio could not be fetched: ${answer.status}`)
  const bytes = new Uint8Array(await answer.arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== DISK.sha256)
    throw Error('What was fetched is not the Spirula Studio release that was tried.')
  const disk = path.join(KEPT, 'spirula.dmg')
  const mount = path.join(KEPT, 'mount')
  await writeFile(disk, bytes)
  execFileSync('hdiutil', ['attach', '-quiet', '-nobrowse', '-readonly', '-mountpoint', mount, disk])
  try {
    await rm(`${app}.next`, { recursive: true, force: true })
    // Whole and as it is, so its signature still holds.
    execFileSync('ditto', [path.join(mount, 'Spirula Studio.app'), `${app}.next`])
    await rename(`${app}.next`, app)
  } finally {
    execFileSync('hdiutil', ['detach', '-quiet', mount])
    await rm(disk)
  }
  return inside
}

/** Runs it, keeps all it says in `log`, and shows a line now and then of how far it is. */
function run(spirula, args, log) {
  const alone = process.platform === 'darwin'
  const [command, ...rest] = alone ? ['sandbox-exec', '-p', NO_NETWORK, spirula, ...args] : [spirula, ...args]
  return new Promise((resolve, reject) => {
    const doing = spawn(command, rest, { stdio: ['ignore', 'pipe', 'pipe'] })
    const said = []
    let shown = 0
    const hear = (text) => {
      said.push(text)
      const far = text.match(/step\s+(\d+)\/(\d+).*?ETA (\d\d:\d\d)/)
      if (!far || Date.now() - shown < 60_000) return
      shown = Date.now()
      console.log(`  ${Math.round((100 * far[1]) / far[2])}%, about ${far[3]} (hours:minutes) left`)
    }
    for (const stream of [doing.stdout, doing.stderr]) stream.setEncoding('utf8').on('data', hear)
    const stop = () => doing.kill('SIGINT')
    process.once('SIGINT', stop)
    doing.on('error', reject)
    doing.on('close', async (status) => {
      process.off('SIGINT', stop)
      const all = said.join('').replaceAll('\r', '\n')
      await writeFile(log, all)
      if (status) reject(Error(`Spirula ended with ${status}. All it said is in ${log}\n${all.trim().slice(-600)}`))
      else resolve(all)
    })
  })
}

export async function makeHere(folder, { title, steps = 10_000, splats = 600_000, shrink = 2, project, keep }) {
  if (!title || !/[a-z0-9]/i.test(title)) throw Error('It needs a --title.')
  for (const [name, value, least, most] of [
    ['steps', steps, 500, 60_000],
    ['splats', splats, 50_000, 3_000_000],
    ['shrink', shrink, 1, 8],
  ])
    if (!Number.isInteger(value) || value < least || value > most) throw Error(`--${name}: ${least} to ${most}.`)
  const photos = existsSync(path.join(folder, 'images')) ? await readdir(path.join(folder, 'images')) : []
  if (photos.length < 3) throw Error('The folder needs images/ with the photos in it.')

  const spirula = await program()
  // A copy, as it writes beside the photos. On a Mac's own disk a copy takes no room.
  const job = path.join(
    KEPT,
    new Date()
      .toISOString()
      .replace(/[^0-9]/g, '')
      .slice(0, 14),
  )
  const scene = path.join(job, 'scene')
  const copy = { recursive: true, mode: constants.COPYFILE_FICLONE }
  await mkdir(scene, { recursive: true })
  await cp(path.join(folder, 'images'), path.join(scene, 'images'), copy)

  if (existsSync(path.join(folder, 'sparse/0')))
    await cp(path.join(folder, 'sparse/0'), path.join(scene, 'sparse/0'), copy)
  else {
    console.log(`Working out where ${photos.length} photos were taken from.`)
    await run(spirula, ['sfm', 'auto', path.join(scene, 'images'), '-o', scene], path.join(job, 'cameras.txt'))
  }
  const model = (name) => readFile(path.join(scene, 'sparse/0', name))
  const shots = shotsOf(await model('cameras.bin'), await model('images.bin'))
  console.log(`${shots.length} of ${photos.length} photos have a camera. Training: ${steps} steps.`)
  const trained = path.join(job, 'trained')
  // prettier-ignore
  await run(spirula, [
    'train', '3dgs', '--data', scene, '--colmap-recon-dir', 'sparse/0', '--scene-center', 'none',
    '--output-dir-prefix', job, '--output-dir-name', 'trained', '--num-iterations', String(steps),
    '--cap-max', String(splats), '--train-resolution-divisor', String(shrink), '--cache-images', 'cpu',
    '--disable-viewer', '1',
  ], path.join(job, 'training.txt'))

  const view = path.join(job, 'view')
  await buildViewer(view)
  await run(spirula, ['export', trained, path.join(view, 'splat.sog'), '--y-up', '0'], path.join(job, 'export.txt'))
  await writeFile(path.join(view, 'cameras.json'), JSON.stringify(shots))
  await writeFile(path.join(view, 'splat.json'), JSON.stringify({ title, file: 'splat.sog' }))
  console.log('Sending it to the photo server.')
  const send = fileURLToPath(new URL('../deploy.mjs', import.meta.url))
  execFileSync(process.execPath, [send, '--view', view, '--title', title, '--project', project], { stdio: 'inherit' })
  if (keep) console.log(`All of it is kept in ${job}`)
  else await rm(job, { recursive: true })
}
