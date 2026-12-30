/**
 * How a command on this computer gets a job done on Colab (`docs/colab-jobs.md`). `runJob` does it all in
 * one go; the rest is for the commands that do a part of it.
 */
import { spawn, spawnSync } from 'node:child_process'
import console from 'node:console'
import { copyFile, cp, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath, URL } from 'node:url'

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))
/** The runner has the name of the first thing it did. Its disk has the Google sign-in, so the name stays. */
export const APP = 'splat-maker'
const JOB = /[0-9]{14}-[0-9a-f]{4}/

const quote = (text) => `'${text.replaceAll("'", `'\\''`)}'`
/** A folder's files for `tar` on the other side. macOS adds files of its own otherwise. */
export const pack = (folder, ...what) =>
  spawn('tar', ['-C', folder, '-czf', '-', ...(what.length ? what : ['.'])], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  }).stdout

export function colabRunner({ namespace = 'pgmaps-photos' } = {}) {
  try {
    process.loadEnvFile(path.join(ROOT, '.env.local'))
  } catch {
    // Nothing is remembered yet.
  }
  const { PHOTO_SERVER_SSH: ssh, PHOTO_SERVER_NAME: name } = process.env
  if (!ssh || !name || !/^[a-z0-9-]+$/.test(namespace))
    throw Error('Put the photo server up first: npm run photo-server')
  const kubectl = `kubectl -n ${namespace}`
  /** Runs a command on the other machine and gives what it says. `input` is its own input: text, or another's output. */
  function there(command, { input, output = 'pipe' } = {}) {
    return new Promise((resolve, reject) => {
      const run = spawn('ssh', [ssh, command], { stdio: [input ? 'pipe' : 'ignore', output, 'inherit'] })
      let said = ''
      run.stdout?.setEncoding('utf8').on('data', (text) => (said += text))
      if (typeof input === 'string') run.stdin.end(input)
      else input?.pipe(run.stdin)
      run.on('error', reject)
      run.on('close', (status) =>
        status ? reject(Error(`It ended with ${status}: ${command}\n${said}`)) : resolve(said),
      )
    })
  }
  const inside = (command, more) => there(`${kubectl} exec -i deploy/${APP} -c ${APP} -- ${command}`, more)
  const worker = async (args, more) =>
    JSON.parse(await inside(`node /app/worker.mjs ${args.map(quote).join(' ')}`, more))
  const status = () => worker(['status'])

  /** Starts a job: a folder with a job.py in it, or with the one named in `code`. Files named there go along. */
  async function start(folder, { code = {}, ...options }) {
    const sent = await mkdtemp(path.join(tmpdir(), 'colab-'))
    try {
      // Links are followed: what they point at is not there on the other side.
      await cp(folder, sent, { recursive: true, dereference: true })
      for (const [as, file] of Object.entries(code)) await copyFile(file, path.join(sent, as))
      if (!(await readdir(sent)).includes('job.py')) throw Error('The folder has no job.py.')
      return await worker(['add', JSON.stringify(options)], { input: pack(sent) })
    } finally {
      await rm(sent, { recursive: true, force: true })
    }
  }

  /** Waits for a job, saying what it does. It goes on without this computer. */
  async function until(id) {
    let before = ''
    for (;;) {
      // A line that drops for a moment is not the end of the job.
      const job = (await status().catch(() => undefined))?.jobs.find((one) => one.id === id)
      const now = job && `${job.step}${job.progress ? ` ${Math.round(job.progress * 100)}%` : ''}`
      if (now && now !== before) console.log(now)
      before = now ?? before
      if (job?.warning) console.log(job.warning)
      if (job?.state === 'done') return job
      if (job?.state === 'failed' || job?.state === 'stopped') throw Error(`${id} ${job.state}: ${job.step}`)
      await wait(20_000)
    }
  }

  /** What a job left in OUT, and its log, in a folder here. */
  async function get(id, folder) {
    if (!new RegExp(`^${JOB.source}$`).test(id)) throw Error('That is not the name of a job.')
    await mkdir(folder, { recursive: true })
    const taking = spawn('tar', ['-xf', '-', '-C', folder], { stdio: ['pipe', 'inherit', 'inherit'] })
    const ended = new Promise((resolve, reject) =>
      taking.on('close', (code) => (code ? reject(Error('The files did not come over whole.')) : resolve())),
    )
    await inside(`tar -cf - -C /data/jobs/${id} .`, { output: taking.stdin })
    await ended
    return path.join(folder, 'out')
  }

  /**
   * One job from beginning to end: sent, waited for, and what it made fetched. With `forget`, as for photos that are
   * nobody else's business, nothing of it stays on the server.
   */
  async function runJob(folder, { forget = false, to, ...options }) {
    const { id } = await start(folder, options)
    console.log(`Job ${id}. It goes on without this computer: npm run colab -- wait ${id}`)
    const { unitsBefore, unitsAfter } = await until(id)
    if (unitsAfter) console.log(`${(unitsBefore - unitsAfter).toFixed(2)} compute units.`)
    const out = await get(id, to ?? path.join(homedir(), '.pgmaps-colab', id))
    if (forget) await worker(['forget', id])
    return { id, out }
  }

  /** Large files that every job of a sort needs, kept on the server. */
  const sendKit = (name, packed) => {
    if (!/^[a-z0-9-]{1,40}$/.test(name)) throw Error('A kit has a name of small letters, digits and dashes.')
    return inside(
      `sh -c 'mkdir -p /data/kits && cat > /data/kits/next && gzip -t /data/kits/next && mv /data/kits/next /data/kits/${name}.tar.gz'`,
      { input: packed },
    )
  }
  const signIn = () =>
    spawnSync('ssh', ['-t', ssh, `${kubectl} exec -it deploy/${APP} -c ${APP} -- /data/bin/colab usage`], {
      stdio: 'inherit',
    }).status ?? 1
  return { ssh, name, namespace, kubectl, there, inside, worker, status, start, until, get, runJob, sendKit, signIn }
}
