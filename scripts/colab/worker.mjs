/**
 * Does jobs on a rented Colab machine, one at a time (`docs/colab-jobs.md`).
 *
 *   node worker.mjs                    waits for jobs and does them
 *   node worker.mjs add '<options>'    a new job; its folder comes on the input as a .tar.gz with job.py in it
 *   node worker.mjs stop               stops the job that is running, or waiting, and gives its machine back
 *   node worker.mjs status             the last jobs, as JSON
 *   node worker.mjs forget <job>       deletes what a finished job left here
 *
 * It has no address of its own: whoever may run a command in its container may spend the account's compute units, and
 * nobody else. Every machine it starts is stopped again: when done, when it fails, when its time is up, and when this
 * program itself was restarted meanwhile. It only ever stops machines it named itself.
 */
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createWriteStream, existsSync, realpathSync } from 'node:fs'
import { appendFile, cp, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { pipeline } from 'node:stream/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

/** Colab takes a file as one request, so a large one goes in parts. */
const PART = 16 * 1024 * 1024
export const GPUS = ['T4', 'L4', 'A100']
export const MOST_MINUTES = 180
const FAR = '/content/job'
const OPEN = ['waiting', 'running']
const NAME = /^[a-z0-9-]{1,40}$/

/** Runs the Colab command and gives what it says. */
const colabCommand = (args, { input, seconds = 300 } = {}) =>
  new Promise((resolve, reject) => {
    const run = execFile(
      process.env.COLAB ?? 'colab',
      args,
      { timeout: seconds * 1000, maxBuffer: 32 * 1024 * 1024 },
      (error, out, err) =>
        error
          ? reject(Error(`colab ${args[0]}: ${`${err}\n${out}`.trim().slice(-600) || error.message}`))
          : resolve(out),
    )
    run.stdin.on('error', () => {})
    run.stdin.end(input ?? '')
  })

const unpack = (archive, to) => promisify(execFile)('tar', ['-xf', archive, '-C', to])

export function colabWorker({ data, views, code, viewer, colab = colabCommand, every = 15_000 }) {
  const jobs = path.join(data, 'jobs')
  /** Files too large to send from a person's computer for every job. */
  const kitAt = (name) => path.join(data, 'kits', `${name}.tar.gz`)
  const at = (id, ...rest) => path.join(jobs, id, ...rest)
  const read = async (id) => JSON.parse(await readFile(at(id, 'job.json'), 'utf8'))
  async function save(job, changes) {
    Object.assign(job, changes, { changed: new Date().toISOString() })
    await writeFile(at(job.id, 'job.next'), JSON.stringify(job, null, 2))
    await rename(at(job.id, 'job.next'), at(job.id, 'job.json'))
  }
  async function list() {
    const ids = existsSync(jobs) ? (await readdir(jobs)).sort() : []
    return Promise.all(ids.filter((id) => existsSync(at(id, 'job.json'))).map(read))
  }

  async function add(asked, input) {
    const { title, kind = 'job', gpu = 'T4', minutes = 60, kit, view = false, options = {} } = asked
    if (typeof title !== 'string' || !/[a-z0-9]/i.test(title) || title.length > 80) throw Error('It needs a title.')
    if (!NAME.test(kind) || (kit !== undefined && !NAME.test(kit)))
      throw Error('A kind and a kit have a name of small letters, digits and dashes.')
    if (!GPUS.includes(gpu)) throw Error(`The GPU is one of ${GPUS.join(', ')}.`)
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > MOST_MINUTES)
      throw Error(`Minutes: 15 to ${MOST_MINUTES}.`)
    if (kit && !existsSync(kitAt(kit))) throw Error(`There is no kit called ${kit} here yet.`)
    if ((await list()).some((job) => OPEN.includes(job.state))) throw Error('Another job is not finished yet.')
    const id = `${new Date()
      .toISOString()
      .slice(0, 19)
      .replace(/[^0-9]/g, '')}-${randomBytes(2).toString('hex')}`
    await mkdir(at(id), { recursive: true })
    await pipeline(input, createWriteStream(at(id, 'input.tar.gz')))
    if (!(await stat(at(id, 'input.tar.gz'))).size) throw Error('Nothing came with it.')
    const job = { id, kind, title, gpu, minutes, kit, view, options }
    // Written last: until then the job is not there for the loop below.
    await save(job, { state: 'waiting', step: 'Waiting', asked: new Date().toISOString() })
    return job
  }

  async function stop() {
    const job = (await list()).find((one) => OPEN.includes(one.state))
    if (job) await writeFile(at(job.id, 'stop'), '')
    return job
  }

  const units = async () =>
    Number(/balance:\s*([\d.]+)/i.exec(await colab(['usage']).catch(() => ''))?.[1]) || undefined

  /** Gives a machine back, and does not take "probably" for an answer: one left on costs money. */
  async function giveBack(job) {
    for (let turn = 0; turn < 10; turn++) {
      const said = await colab(['stop', '-s', job.session], { seconds: 90 }).catch((error) => error.message)
      if (/terminated|not found|no active|no session/i.test(said)) return true
      await appendFile(at(job.id, 'log.txt'), `\nStopping: ${said}\n`)
      await wait(Math.min(every, 1000 * 2 ** turn))
    }
    return false
  }

  /** Python run on the machine. Only its last line of output counts, as JSON. */
  async function ask(job, python) {
    const out = await colab(['exec', '-s', job.session, '--timeout', '120'], { input: python, seconds: 180 })
    const line = out.split('\n').findLast((one) => one.startsWith('{'))
    if (!line) throw Error(`The machine gave no answer: ${out.trim().slice(-400)}`)
    return JSON.parse(line)
  }

  async function sendInParts(job, from, to) {
    const file = await open(from)
    try {
      const { size } = await file.stat()
      const parts = Math.ceil(size / PART)
      for (let n = 0; n < parts; n++) {
        const bytes = new Uint8Array(Math.min(PART, size - n * PART))
        await file.read(bytes, 0, bytes.length, n * PART)
        const part = at(job.id, 'part')
        await writeFile(part, bytes)
        await colab(['upload', '-s', job.session, part, `${to}.${String(n).padStart(4, '0')}`])
        await rm(part)
      }
    } finally {
      await file.close()
    }
  }

  async function fetchParts(job, { name, at: from, parts, size }) {
    const to = at(job.id, name)
    await rm(to, { force: true })
    for (let n = 0; n < parts; n++) {
      const part = at(job.id, 'part')
      await colab(['download', '-s', job.session, `${from}/${name}.${String(n).padStart(4, '0')}`, part])
      await appendFile(to, await readFile(part))
      await rm(part)
    }
    if ((await stat(to)).size !== size) throw Error(`${name} did not come over whole.`)
  }

  /** A finished splat as a page of its own among the photo server's 3D views. */
  async function publish(job) {
    const short = `splat-${job.id}`
    const next = path.join(views, '.splat')
    const made = await readdir(at(job.id, 'out'))
    const shown = made.find((name) => name.endsWith('.sog')) ?? made.find((name) => name.endsWith('.ply'))
    if (!shown) throw Error('it left no splat.')
    await rm(next, { recursive: true, force: true })
    await cp(viewer, next, { recursive: true })
    await cp(at(job.id, 'out'), next, { recursive: true })
    await writeFile(path.join(next, 'splat.json'), JSON.stringify({ title: job.title, file: shown }))
    await writeFile(path.join(next, 'view.json'), JSON.stringify({ title: job.title, page: 'index.html' }))
    await rename(next, path.join(views, short))
    return `${short}/index.html`
  }

  /** What an earlier job of this sort built for this GPU. */
  const kept = (job) => path.join(data, 'kept', job.kind, job.gpu)

  async function run(job) {
    const until = Date.now() + job.minutes * 60_000
    const check = () => {
      if (existsSync(at(job.id, 'stop'))) throw Object.assign(Error('Stopped'), { stopped: true })
      if (Date.now() > until) throw Error(`It was not done in ${job.minutes} minutes.`)
    }
    let ended
    await save(job, {
      state: 'running',
      step: 'Starting a machine',
      session: `pgmaps-${job.id}`,
      started: new Date().toISOString(),
      unitsBefore: await units(),
    })
    try {
      check()
      await colab(['new', '-s', job.session, '--gpu', job.gpu], { seconds: 600 })
      check()
      await save(job, { step: 'Sending the files' })
      await ask(job, `import os\nos.makedirs('${FAR}/kept', exist_ok=True)\nprint('{}')\n`)
      await sendInParts(job, at(job.id, 'input.tar.gz'), `${FAR}/input.tar.gz`)
      if (job.kit) await sendInParts(job, kitAt(job.kit), `${FAR}/kit.tar.gz`)
      await mkdir(kept(job), { recursive: true })
      for (const name of await readdir(kept(job)))
        await colab(['upload', '-s', job.session, path.join(kept(job), name), `${FAR}/kept/${name}`])
      for (const name of ['machine.py', 'start.py'])
        await colab(['upload', '-s', job.session, path.join(code, name), `${FAR}/${name}`])
      check()
      const given = JSON.stringify({ seconds: Math.floor((until - Date.now()) / 1000), options: job.options })
      // On its own there, so a lost line does not end it.
      await ask(
        job,
        `import subprocess\nsubprocess.Popen(['python3', '${FAR}/start.py', ${JSON.stringify(given)}], stdout=open('${FAR}/log.txt', 'w'), stderr=subprocess.STDOUT, start_new_session=True)\nprint('{}')\n`,
      )
      let missed = 0
      let built = false
      let state = {}
      while (!state.done) {
        await wait(every)
        check()
        try {
          state = await ask(
            job,
            `import json, os\nd='${FAR}/'\ns=json.load(open(d+'state.json')) if os.path.exists(d+'state.json') else {}\ns['log']=open(d+'log.txt', errors='replace').read()[-6000:]\nprint(json.dumps(s))\n`,
          )
          missed = 0
        } catch (error) {
          if (++missed > 8) throw error
          continue
        }
        const { log, ...rest } = state
        await writeFile(at(job.id, 'log.txt'), log ?? '')
        if (rest.failed) throw Error(rest.failed)
        await save(job, { step: rest.step ?? job.step, progress: rest.progress })
        if (rest.keep && !built) {
          await fetchParts(job, rest.keep)
          await rm(kept(job), { recursive: true })
          await mkdir(kept(job))
          await rename(at(job.id, rest.keep.name), path.join(kept(job), rest.keep.name))
          built = true
        }
      }
      await save(job, { step: 'Fetching what it made', progress: undefined })
      await fetchParts(job, state.files)
      await mkdir(at(job.id, 'out'), { recursive: true })
      await unpack(at(job.id, state.files.name), at(job.id, 'out'))
      await rm(at(job.id, state.files.name))
      ended = { state: 'done', step: 'Done', result: state }
      delete ended.result.log
    } catch (error) {
      ended = error.stopped ? { state: 'stopped', step: 'Stopped' } : { state: 'failed', step: error.message }
    }
    // The machine first: what is left needs none.
    const back = await giveBack(job)
    if (!back) ended.warning = 'Its Colab machine may still be on. Look at `colab sessions`.'
    if (ended.state === 'done' && job.view)
      try {
        ended.view = await publish(job)
      } catch (error) {
        ended.warning = `What it made is kept, but its page was not made: ${error.message}`
      }
    await save(job, { ...ended, progress: undefined, ended: new Date().toISOString(), unitsAfter: await units() })
    await rm(at(job.id, 'input.tar.gz'), { force: true })
  }

  /** A machine that was on when this program last ended is of no use to it now. */
  async function tidy() {
    for (const job of await list())
      if (job.state === 'running') {
        const back = await giveBack(job)
        const warning = back ? undefined : 'Its Colab machine may still be on. Look at `colab sessions`.'
        await save(job, { state: 'failed', step: 'The worker was restarted', warning, ended: new Date().toISOString() })
      }
  }
  async function next() {
    const job = (await list()).find((one) => one.state === 'waiting')
    if (job) await run(job)
    return job
  }
  async function forget(id) {
    const job = (await list()).find((one) => one.id === id)
    if (!job || OPEN.includes(job.state)) throw Error('There is no finished job of that name.')
    await rm(at(id), { recursive: true })
    return job
  }
  return { add, stop, list, tidy, next, units, forget }
}

// Mounted from a ConfigMap, this file is a link to the real one.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { DATA_DIR = '/data', VIEWS_DIR = '/views', CODE = '/app' } = process.env
  const worker = colabWorker({ data: DATA_DIR, views: VIEWS_DIR, code: CODE, viewer: path.join(DATA_DIR, 'viewer') })
  const [doing, options] = process.argv.slice(2)
  const say = (what) => process.stdout.write(`${JSON.stringify(what ?? null, null, 2)}\n`)
  if (doing === 'add') say(await worker.add(JSON.parse(options), process.stdin))
  else if (doing === 'stop') say(await worker.stop())
  else if (doing === 'status') say({ units: await worker.units(), jobs: (await worker.list()).slice(-5) })
  else if (doing === 'forget') say(await worker.forget(options))
  else if (doing) throw Error(`Not known: ${doing}`)
  else {
    // Asked to end, it stops the job, which gives the machine back, and then ends.
    let ending = false
    process.on('SIGTERM', () => {
      ending = true
      void worker.stop()
    })
    await worker.tidy()
    while (!ending) {
      await worker.next()
      await wait(2000)
    }
    process.exit(0)
  }
}
