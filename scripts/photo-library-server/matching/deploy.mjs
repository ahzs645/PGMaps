/**
 * Finds where photos were taken, on a rented Colab machine, all in one go (`docs/photo-library-server.md`, _Matching on
 * Colab_): it sends the photos, waits, and brings the answers home.
 *
 *   npm run photo-matching -- start <folder>        a folder of photos, with a photos.json of what is known of them if
 *                                                   there is one
 *   npm run photo-matching -- immich [--gps]        the photos of one's own Immich that show a place at UNBC and have
 *                                                   not been tried yet; with --gps only those that have it
 *   … --panoramas                                   holds outdoor photos against the street panoramas near them too. With
 *                                                   `immich` it is for the photos that a run without them did not find
 *   npm run photo-matching -- take <answers>        puts the answers of a job into the notes on Immich, when the wait
 *                                                   for it was cut short
 *   npm run photo-matching -- kit <folder>          the model, its pictures and the placed photos, for the jobs after this
 *
 * With each: --most 200 photos, --minutes 90, --gpu T4. The answers go to `~/.pgmaps-colab/<job>`. Nothing is sent to the
 * photo library, which the panoramas are read from, and nothing stays on the cluster.
 */
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { parseArgs } from 'node:util'
import { colabRunner, pack } from '../../colab/reach.mjs'
import { pageCode } from '../pageCode.mjs'
import { rowsOf, summed, toTry, withCameras, withPanoramas } from './rows.mjs'

const HERE = fileURLToPath(new URL('./', import.meta.url))
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    title: { type: 'string' },
    gpu: { type: 'string' },
    minutes: { type: 'string', default: '90' },
    most: { type: 'string', default: '200' },
    gps: { type: 'boolean', default: false },
    panoramas: { type: 'boolean', default: false },
  },
})
const [doing, given, more] = positionals
const runner = colabRunner()
const { IMMICH_URL, IMMICH_API_KEY, IMMICH_NOTES, PHOTO_SERVER_NAME } = process.env
const json = async (file) => JSON.parse(await readFile(file, 'utf8'))

/** Does something with an empty folder, which is gone afterwards: photos do not stay lying about. */
async function meanwhile(work) {
  const folder = await mkdtemp(path.join(tmpdir(), 'photo-matching-'))
  try {
    return await work(folder)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

const codeFiles = async () => [
  path.join(HERE, 'job.py'),
  path.join(HERE, 'match.py'),
  ...(await readdir(path.join(HERE, 'code')))
    .filter((name) => name.endsWith('.py'))
    .map((name) => path.join(HERE, 'code', name)),
]

/** A folder with the photos, and the rows of its photos.json. */
async function match(folder, rows) {
  await writeFile(path.join(folder, 'photos.json'), JSON.stringify(rows))
  const { out } = await runner.runJob(folder, {
    kind: 'match',
    kit: 'match',
    title: values.title ?? `${rows.length} photos`,
    gpu: values.gpu,
    minutes: Number(values.minutes),
    code: Object.fromEntries((await codeFiles()).map((file) => [path.basename(file), file])),
    forget: true,
  })
  console.log(`${summed(await json(path.join(out, 'results.json')))}\nAnswers, and pictures to compare: ${out}`)
  return out
}

/** Where a phone was and what lens it had, as the page reads it. A row that says so already is left. */
async function readPhones(folder, rows) {
  const { readPhotoTags } = await pageCode('/src/lib/photoMatching/readPhotoTags.ts')
  const { readExif } = await pageCode('/src/lib/photoMatching/exifPose.ts')
  return Promise.all(
    rows.map(async (row) => {
      const file = path.join(folder, row.file)
      const tags = (await readPhotoTags(await readFile(file))) ?? {}
      const [long, tall] = [tags.ExifImageWidth ?? 0, tags.ExifImageHeight ?? 0]
      // From 5 on the camera was held on its side.
      const size = tags.Orientation >= 5 ? { width: tall, height: long } : { width: long, height: tall }
      const { position, fov, horizontalErrorMeters: error } = readExif(tags, size)
      return {
        ...(position && { spot: position, ...(error && { error }) }),
        ...(fov?.horizontal > 0 && { hfov: fov.horizontal }),
        ...row,
      }
    }),
  )
}

/** Puts the street panoramas near the photos in the folder with them, and names them in the rows. `only` leaves the other photos out. */
async function addPanoramas(folder, rows, { only = false } = {}) {
  const origin = /^https?:/.test(PHOTO_SERVER_NAME)
    ? PHOTO_SERVER_NAME.replace(/\/$/, '')
    : `https://${PHOTO_SERVER_NAME}`
  const library = async (at) => {
    const answer = await globalThis.fetch(`${origin}/photo-library/unbc/${at}`)
    if (!answer.ok) throw Error(`The photo library said ${answer.status}.`)
    return answer
  }
  const { photos } = await (await library('records')).json()
  const some = only ? withPanoramas(rows, photos).rows.filter(({ panoramas }) => panoramas) : rows
  const found = withPanoramas(some.slice(0, Number(values.most)), photos)
  await mkdir(path.join(folder, 'panoramas'), { recursive: true })
  await eight(found.panoramas, async ({ id }) =>
    writeFile(
      path.join(folder, 'panoramas', `${id}.jpg`),
      Buffer.from(await (await library(`files/${id}`)).arrayBuffer()),
    ),
  )
  const cameras = Object.fromEntries(found.panoramas.map(({ id, camera }) => [id, camera]))
  await writeFile(path.join(folder, 'panoramas.json'), JSON.stringify(cameras))
  const near = found.rows.filter(({ panoramas }) => panoramas).length
  console.log(`${near} of ${rows.length} photos have street panoramas near them, ${found.panoramas.length} in all.`)
  return found.rows
}

async function ask(at) {
  const answer = await globalThis.fetch(`${IMMICH_URL}${at}`, { headers: { 'x-api-key': IMMICH_API_KEY } })
  if (!answer.ok) throw Error(`Immich said ${answer.status}.`)
  return answer
}
/** Eight at a time: it is somebody's own server. */
async function eight(list, work) {
  const all = []
  for (let at = 0; at < list.length; at += 8) all.push(...(await Promise.all(list.slice(at, at + 8).map(work))))
  return all
}

/** The photos of the notes that show a place, the best of those alike only, that were not tried yet in this way. */
const immich = () =>
  meanwhile(async (folder) => {
    if (!IMMICH_URL || !IMMICH_API_KEY || !IMMICH_NOTES)
      throw Error('.env.local needs IMMICH_URL, IMMICH_API_KEY and IMMICH_NOTES.')
    const wanted = toTry(await json(IMMICH_NOTES), values.panoramas)
    const found = await eight(wanted, async (note) => ({ note, asset: await (await ask(`/assets/${note.id}`)).json() }))
    let rows = rowsOf(found).filter(({ spot }) => spot || !(values.gps || values.panoramas))
    // The others would only be told the same again.
    if (values.panoramas) rows = await addPanoramas(folder, rows, { only: true })
    rows = rows.slice(0, Number(values.most))
    if (!rows.length) return console.log('None is left to match.')
    await eight(rows, async ({ id, file }) => {
      const picture = await ask(`/assets/${id}/thumbnail?size=preview`)
      await writeFile(path.join(folder, file), Buffer.from(await picture.arrayBuffer()))
    })
    console.log(`${rows.length} photos.`)
    await take(await match(folder, rows))
  })

async function take(answers) {
  const results = await json(path.join(answers, 'results.json'))
  await writeFile(
    IMMICH_NOTES,
    JSON.stringify(withCameras(await json(IMMICH_NOTES), results, values.panoramas ? 'panoramas' : true), null, 1),
  )
}

const start = (from) =>
  meanwhile(async (folder) => {
    const photos = (await readdir(from)).filter((name) => /\.(jpe?g|png|webp)$/i.test(name))
    if (!photos.length) throw Error('There are no photos in that folder: JPEG, PNG or WebP.')
    for (const name of photos) await cp(path.join(from, name), path.join(folder, name))
    const known = path.join(from, 'photos.json')
    const said = existsSync(known) ? await json(known) : photos.map((file) => ({ file }))
    const rows = said.map((row) => ({ ...row, id: row.id ?? path.parse(row.file).name }))
    await match(folder, values.panoramas ? await addPanoramas(folder, await readPhones(folder, rows)) : rows)
  })

/** The kit is too much to send each time, and the same for every job. */
async function kit(folder) {
  const parts = ['model', 'v', 'rf', 'data/kit-records.json', 'data/kit-refs.json']
  for (const name of parts) if (!existsSync(path.join(folder, name))) throw Error(`The kit's folder has no ${name}.`)
  await runner.sendKit('match', pack(folder, ...parts))
}

const DO = { start, take, kit }
if (doing === 'immich' && !given) await immich()
else if (Object.hasOwn(DO, doing ?? '') && given && !more) await DO[doing](path.resolve(given))
else {
  console.error('One of: start <folder>, immich, take <answers>, kit <folder>')
  process.exit(2)
}
