import { Buffer } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { colabWorker } from './worker.mjs'

let folder, asked, answers, worker, made
/** A Colab with one machine: it answers what `answers` says, and each poll takes the next of `answers.states`. */
async function colab(args, { input } = {}) {
  const [what] = args
  asked.push(args.join(' '))
  if (answers[what]) return answers[what](args, input)
  if (what === 'usage') return 'Current balance: 100.50 compute units\n'
  if (what === 'stop') return '[colab] Session terminated.\n'
  if (what === 'exec') return input.includes('state.json') ? `${JSON.stringify(answers.states.shift())}\n` : '{}\n'
  if (what === 'download') await writeFile(args.at(-1), args.at(-2).includes('.whl') ? 'ok' : made)
  return ''
}
const make = () =>
  colabWorker({
    data: folder,
    views: path.join(folder, 'views'),
    code: '/app',
    viewer: path.join(folder, 'viewer'),
    colab,
    every: 1,
  })
const add = (options) => worker.add({ title: 'Courtyard', ...options }, Readable.from([Buffer.from('photos')]))
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'colab-'))
  await mkdir(path.join(folder, 'views'))
  await mkdir(path.join(folder, 'viewer'))
  await writeFile(path.join(folder, 'viewer/index.html'), 'page')
  const out = path.join(folder, 'made')
  await mkdir(out)
  await writeFile(path.join(out, 'splat.ply'), 'splats')
  await writeFile(path.join(out, 'cameras.json'), '[]')
  spawnSync('tar', ['-cf', path.join(folder, 'made.tar'), '-C', out, '.'], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })
  made = await readFile(path.join(folder, 'made.tar'))
  const files = { name: 'out.tar', at: '/content/job', parts: 1, size: made.length }
  asked = []
  answers = {
    states: [
      { step: 'Training', progress: 0.5 },
      { done: true, files, scores: { psnr: 20 } },
    ],
  }
  worker = make()
})
afterEach(() => rm(folder, { recursive: true, force: true }))
const stops = () => asked.filter((one) => one.startsWith('stop '))

it('does a job, gives the machine back and leaves the page of a splat', async () => {
  const { id } = await add({ kind: 'splat', view: true })
  await worker.next()
  const [job] = await worker.list()
  expect(job).toMatchObject({ state: 'done', unitsBefore: 100.5, result: { scores: { psnr: 20 } } })
  expect(asked).toContain(`new -s pgmaps-${id} --gpu T4`)
  expect(stops()).toEqual([`stop -s pgmaps-${id}`])
  const page = path.join(folder, 'views', `splat-${id}`)
  expect((await readdir(page)).sort()).toEqual(['cameras.json', 'index.html', 'splat.json', 'splat.ply', 'view.json'])
  expect(await readFile(path.join(page, 'splat.ply'), 'utf8')).toBe('splats')
  expect(JSON.parse(await readFile(path.join(page, 'view.json'), 'utf8'))).toEqual({
    title: 'Courtyard',
    page: 'index.html',
  })
})

it('keeps what was built, for the next job on the same kind of machine', async () => {
  const wheel = { name: 'gsplat.whl', at: '/content/job/keep', parts: 1, size: 2 }
  answers.states = [{ step: 'Training', keep: wheel }, { failed: 'no' }, { failed: 'no' }]
  await add()
  await worker.next()
  expect(asked.filter((one) => one.includes('.whl') && one.startsWith('upload'))).toEqual([])
  await add()
  await worker.next()
  expect(asked.filter((one) => one.endsWith('/kept/gsplat.whl'))).toHaveLength(1)
})

it('gives the machine back when the training fails', async () => {
  answers.states = [{ failed: 'RuntimeError: no GPU' }]
  await add()
  await worker.next()
  expect((await worker.list())[0]).toMatchObject({ state: 'failed', step: 'RuntimeError: no GPU' })
  expect(stops()).toHaveLength(1)
})

it('gives the machine back even when starting one failed half way', async () => {
  answers.new = () => Promise.reject(Error('the line went'))
  await add()
  await worker.next()
  expect((await worker.list())[0].state).toBe('failed')
  expect(stops()).toHaveLength(1)
})

it('stops when asked, and keeps trying until the machine is gone', async () => {
  let left = 2
  answers.stop = () => (left-- ? Promise.reject(Error('503')) : 'Session terminated.')
  answers.exec = async (args, input) => {
    if (input.includes('state.json')) await worker.stop()
    return '{}'
  }
  await add()
  await worker.next()
  expect((await worker.list())[0]).toMatchObject({ state: 'stopped' })
  expect(stops()).toHaveLength(3)
})

it('says so when a machine may still be on', async () => {
  answers.stop = () => Promise.reject(Error('503'))
  await add()
  await worker.next()
  expect((await worker.list())[0].warning).toMatch(/may still be on/)
})

it('gives back the machine of a job it was doing when it was restarted', async () => {
  const { id } = await add()
  const file = path.join(folder, 'jobs', id, 'job.json')
  const job = { ...JSON.parse(await readFile(file, 'utf8')), state: 'running', session: `pgmaps-${id}` }
  await writeFile(file, JSON.stringify(job))
  await make().tidy()
  expect(stops()).toEqual([`stop -s pgmaps-${id}`])
  expect((await worker.list())[0]).toMatchObject({ state: 'failed', step: 'The worker was restarted' })
})

it('takes one job at a time, within limits', async () => {
  await expect(add({ minutes: 600 })).rejects.toThrow('Minutes')
  await expect(add({ gpu: 'H100' })).rejects.toThrow('GPU')
  await expect(add({ title: '' })).rejects.toThrow('title')
  await expect(add({ kit: 'match' })).rejects.toThrow('no kit')
  await expect(add({ kind: '../jobs' })).rejects.toThrow('name')
  await add()
  await expect(add()).rejects.toThrow('not finished')
})

it('sends a kit that is kept there, and what the job was asked', async () => {
  await mkdir(path.join(folder, 'kits'))
  await writeFile(path.join(folder, 'kits/match.tar.gz'), 'kit')
  let given
  answers.exec = async (args, input) => {
    if (input.includes('start.py')) given = input
    return input.includes('state.json') ? '{"failed":"no"}' : '{}'
  }
  await add({ kind: 'match', kit: 'match', options: { most: 3 } })
  await worker.next()
  expect(asked.filter((one) => one.endsWith('/kit.tar.gz.0000'))).toHaveLength(1)
  expect(given).toContain(String.raw`\"options\":{\"most\":3}`)
  // What it left has no page: it is no splat.
  expect(await readdir(path.join(folder, 'views'))).toEqual([])
})

it('forgets a finished job, and no other', async () => {
  const { id } = await add()
  await expect(worker.forget(id)).rejects.toThrow('no finished job')
  await worker.next()
  await worker.forget(id)
  expect(await worker.list()).toEqual([])
  await expect(worker.forget('..')).rejects.toThrow('no finished job')
})
