/**
 * The corrections people asked for on the campus photo map, for whoever works through them, a person or an AI agent
 * (`docs/indoor-maps.md`, **Corrections**; `.agents/skills/pgmaps-campus-photo-corrections/SKILL.md`).
 *
 *   npm run photo-corrections -- list [--state open|look|done|all]
 *   npm run photo-corrections -- get <folder> [id …] [--page http://localhost:5173]
 *   npm run photo-corrections -- check <folder> [id …] [--floor outdoors,1,2,3] [--nearby] [--pictures 40] [--cameras cameras.json] [--page http://localhost:5173]
 *   npm run photo-corrections -- answer <id> --text "What was done" [--note 2] [--state look|open] [--camera camera.json] [--go]
 *   npm run photo-corrections -- move <cameras.json> [--go]
 *
 * `get` writes a folder for each: what was asked, the photo, the photos around it, and the photo beside the model with
 * the notes drawn on both. It changes nothing. `answer` shows what it would write, and writes it with `--go`: the record as it was is
 * kept beside the other copies first, and what the server has afterwards is read back. It says it in the photo's talk, or
 * with `--note` under one of the notes on the picture. `--state open` is for a question, or for what could not be done.
 *
 * `--camera` is a file with a camera, and with a `level` where the photo has none or a wrong one.
 *
 * `move` puts many photos that nobody asked about where an agent found them: `[{ id, camera, level?, text, how }]`, with the words
 * that go in each one's talk. A photo that a person checked, asked about or changed is left as it is.
 *
 * `check` holds the lines of the model against every placed photo, or those that are named, and writes nothing to the server
 * (`checkViews.mjs`). With `--cameras`, a file as `move` takes, it holds only those photos, as they would stand after the move.
 *
 * The server's address is `PHOTO_SERVER_NAME` in `.env.local`, which git leaves out. The photos and where they were
 * taken never go into the repository, so a folder in it is refused.
 */
/* global fetch, localStorage */
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createServer } from 'vite'
import { checkViews } from './checkViews.mjs'

const REPOSITORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BACKUPS = path.join(os.homedir(), '.pgmaps-photo-backups')
/** Pictures of the photos around one that are worth looking at with it. */
const PICTURED = 6

/** Whether a folder is in the repository, where no photo may be. */
export const inRepository = (folder) => {
  const from = path.relative(REPOSITORY, path.resolve(folder))
  return !from.startsWith('..') && !path.isAbsolute(from)
}

/** What the page itself knows of a correction: its own code, which Node cannot read by itself. */
async function pageCode() {
  const server = await createServer({
    root: REPOSITORY,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    resolve: {
      alias: {
        '@pgmaps/geo-toolkit': path.join(REPOSITORY, 'packages/geo-toolkit/src'),
        '@': path.join(REPOSITORY, 'src'),
      },
    },
  })
  try {
    return await server.ssrLoadModule('/scripts/photo-library-server/correctionFacts.ts')
  } finally {
    await server.close()
  }
}

async function main() {
  try {
    process.loadEnvFile(path.join(REPOSITORY, '.env.local'))
  } catch {
    // The address can be in the environment as well.
  }
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      server: { type: 'string', default: process.env.PHOTO_SERVER_NAME },
      project: { type: 'string', default: 'unbc' },
      state: { type: 'string' },
      page: { type: 'string' },
      text: { type: 'string' },
      camera: { type: 'string' },
      note: { type: 'string' },
      name: { type: 'string' },
      floor: { type: 'string' },
      nearby: { type: 'boolean', default: false },
      pictures: { type: 'string', default: '40' },
      cameras: { type: 'string' },
      go: { type: 'boolean', default: false },
    },
  })
  const [what, ...rest] = positionals
  const { asked, answered, fixAbouts, fixLine, fixStates, moveWords, photosToFix, placedByAgent, waitsFor } =
    await pageCode()
  if (!values.server) throw Error('Name the photo server with --server, or as PHOTO_SERVER_NAME in .env.local.')
  const origin = /^https?:/.test(values.server) ? values.server.replace(/\/$/, '') : `https://${values.server}`
  const base = `${origin}/photo-library/${values.project}/`
  async function ask(to, init) {
    for (let tries = 1; ; tries++)
      try {
        const answer = await fetch(base + to, init)
        if (!answer.ok) throw Object.assign(Error(`${to}: ${answer.status} ${await answer.text()}`), { said: true })
        return answer
      } catch (error) {
        if (error.said || tries > 4) throw error
        await wait(1000 * tries)
      }
  }
  const { photos } = await (await ask('records')).json()
  const find = (id) => {
    const found = photos.filter((photo) => photo.id.startsWith(id))
    if (found.length !== 1) throw Error(`${found.length ? 'More than one' : 'No'} photo has the id ${id}.`)
    return found[0]
  }

  if (what === 'list') {
    const state = values.state ?? 'left'
    const list = photosToFix(photos, state === 'all' ? '' : state)
    for (const { id, title, name, level, fix } of list)
      console.log(
        [id, fixStates[fix.state] + (fix.state === 'open' && waitsFor(fix) === 'person' ? ', answered, waits for a person' : ''), fixAbouts[fix.about], title ?? name, level, `${fix.notes?.length ?? 0} notes`, fixLine(fix)].join(' | '), // prettier-ignore
      )
    console.log(`${list.length} of ${photosToFix(photos, '').length} corrections`)
    return
  }
  if (what === 'get') {
    const [folder, ...ids] = rest
    if (!folder) throw Error('Name a folder to write to.')
    if (inRepository(folder)) throw Error('Choose a folder outside the repository: photos never go into it.')
    const list = ids.length ? ids.map(find) : photosToFix(photos, values.state ?? 'open').filter(({ fix }) => values.state || waitsFor(fix) === 'agent') // prettier-ignore
    if (list.some(({ fix }) => !fix)) throw Error('Nobody asked for a correction of one of these.')
    for (const photo of list) {
      const out = path.join(folder, photo.id.slice(0, 8))
      await mkdir(out, { recursive: true })
      const facts = asked(photo, photos)
      const page = `${values.page?.replace(/\/$/, '') ?? origin}/dev/indoor-maps?view=photos&photo=${photo.id}&beside=window`
      await writeFile(path.join(out, 'correction.json'), JSON.stringify({ page, ...facts }, null, 2))
      await writeFile(path.join(out, 'photo.jpg'), await bytes(ask(`files/${photo.id}`)))
      for (const [i, { id }] of facts.around.slice(0, PICTURED).entries())
        await writeFile(path.join(out, `around-${i + 1}.webp`), await bytes(ask(`pictures/${id}`)))
      console.log(`${out}: ${fixLine(photo.fix)}`)
    }
    await marked(list, folder, origin, values.page)
    return
  }
  if (what === 'check') {
    const [folder, ...ids] = rest
    if (!folder) throw Error('Name a folder to write to.')
    if (inRepository(folder)) throw Error('Choose a folder outside the repository: photos never go into it.')
    const { page = 'http://localhost:5173', floor, nearby } = values
    const moves = values.cameras && JSON.parse(await readFile(values.cameras, 'utf8'))
    // None of them is a guess any more.
    const proposed = moves && moves.map(({ id, camera, level }) => ({ ...find(id), camera, how: '', ...(level && { level }) })) // prettier-ignore
    await checkViews(proposed || (ids.length ? ids.map(find) : photos), {
      ...{ folder, origin, page, nearby, pictures: `${base}pictures/`, most: Number(values.pictures) },
      floors: floor?.split(','),
    })
    return
  }
  if (what === 'answer') {
    const before = find(rest[0] ?? '-')
    const camera = values.camera && JSON.parse(await readFile(values.camera, 'utf8'))
    const next = answered(before, { ...values, camera }, new Date().toISOString())
    console.log(
      JSON.stringify(
        {
          was: before.fix.state,
          is: next.fix.state,
          says: next.fix.comments.at(-1),
          ...(camera && { from: before.camera, to: next.camera }),
        },
        null,
        2,
      ),
    )
    if (!values.go) return console.log('Nothing is written yet. Add --go to write it.')
    await mkdir(BACKUPS, { recursive: true })
    const copy = path.join(BACKUPS, `correction-${before.id.slice(0, 8)}-${next.changed.replace(/\W/g, '')}.json`)
    await writeFile(copy, JSON.stringify(before, null, 2))
    const sent = await ask('records', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ photos: [next] }),
    })
    const { kept } = await sent.json()
    const after = (await (await ask('records')).json()).photos.find(({ id }) => id === next.id)
    if (kept.photos.length) {
      const said = after?.fix?.comments?.some(({ id }) => id === next.fix.comments.at(-1).id)
      throw Error(
        `A person wrote or changed something here just now. ${said ? 'Your words are kept beside theirs' : 'Theirs was kept, and your words were not'}. Read it again.`,
      )
    }
    if (JSON.stringify(after) !== JSON.stringify(next)) throw Error('The server has something else than was sent.')
    return console.log(`Written. As it was: ${copy}`)
  }
  if (what === 'move') {
    const now = new Date().toISOString()
    const [before, next] = [[], []]
    for (const { id, ...move } of JSON.parse(await readFile(rest[0] ?? '-', 'utf8')))
      try {
        const photo = find(id)
        next.push(placedByAgent(photo, move, now))
        before.push(photo)
        console.log(`${id.slice(0, 8)} ${photo.camera ? moveWords(photo.camera, next.at(-1).camera) : 'had no place'}`)
      } catch (error) {
        console.log(`${id.slice(0, 8)} left as it is: ${error.message}`)
      }
    if (!next.length) return console.log('There is nothing to move.')
    if (!values.go) return console.log(`Nothing is written yet. Add --go to move ${next.length}.`)
    await mkdir(BACKUPS, { recursive: true })
    const copy = path.join(BACKUPS, `moved-${next.length}-${now.replace(/\W/g, '')}.json`)
    await writeFile(copy, JSON.stringify(before, null, 2))
    let kept = 0
    for (let i = 0; i < next.length; i += 50) {
      const sent = await ask('records', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ photos: next.slice(i, i + 50) }),
      })
      kept += (await sent.json()).kept.photos.length
    }
    const after = new Map(
      (await (await ask('records')).json()).photos.map((photo) => [photo.id, JSON.stringify(photo)]),
    )
    const same = next.filter((photo) => after.get(photo.id) === JSON.stringify(photo)).length
    console.log(`${same} of ${next.length} moved. A person changed ${kept} meanwhile. As they were: ${copy}`)
    if (same + kept < next.length) throw Error('The server has something else than was sent.')
    return
  }
  throw Error('Say list, get, check, answer or move. The top of this file tells what each does.')
}
const bytes = async (answer) => Buffer.from(await (await answer).arrayBuffer())

/** The photo beside the model with the notes on both, as the page shows it. The page can change nothing meanwhile. */
async function marked(list, folder, origin, page = origin) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  try {
    const context = await browser.newContext({ viewport: { width: 2400, height: 1400 } })
    await context.route('**/photo-library/**', (route) =>
      ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort(),
    )
    await context.addInitScript((address) => localStorage.setItem('pgmaps-photo-server', address), origin)
    const tab = await context.newPage()
    for (const { id, camera } of list) {
      const file = path.join(folder, id.slice(0, 8), 'marked.png')
      try {
        await tab.goto(`${page.replace(/\/$/, '')}/dev/indoor-maps?view=photos&photo=${id}&beside=window`)
        const shown = camera
          ? /The model stands where|Drag either picture|A person checked/
          : /This photo has no direction/
        await tab.getByRole('dialog').getByText(shown).waitFor({ timeout: 90_000 })
        // The lines over the photo and the picture at its full size come a moment later.
        await tab.waitForTimeout(4000)
        await tab.getByRole('dialog').screenshot({ path: file })
        console.log(file)
      } catch (error) {
        console.log(`${file} was not made: ${error.message.split('\n')[0]}`)
      }
    }
  } finally {
    await browser.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
