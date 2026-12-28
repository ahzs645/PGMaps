import { Buffer } from 'node:buffer'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { splatWorker } from './worker.mjs'

let folder, asked, answers, worker
/** A Colab with one machine: it answers what `answers` says, and each poll takes the next of `answers.states`. */
async function colab(args, { input } = {}) {
  const [what] = args
  asked.push(args.join(' '))
  if (answers[what]) return answers[what](args, input)
  if (what === 'usage') return 'Current balance: 100.50 compute units\n'
  if (what === 'stop') return '[colab] Session terminated.\n'
  if (what === 'exec') return input.includes('state.json') ? `${JSON.stringify(answers.states.shift())}\n` : '{}\n'
  if (what === 'download') await writeFile(args.at(-1), args.at(-2).includes('.ply') ? 'splats' : '[]')
  return ''
}
const files = [
  { name: 'splat.ply', at: '/content/job/out', parts: 2, size: 12 },
  { name: 'cameras.json', at: '/content/job/out', parts: 1, size: 2 },
]
const make = () =>
  splatWorker({
    data: folder,
    views: path.join(folder, 'views'),
    code: '/app/gsplat-job.py',
    viewer: path.join(folder, 'viewer'),
    colab,
    every: 1,
  })
const add = (options) => worker.add({ title: 'Courtyard', ...options }, Readable.from([Buffer.from('photos')]))
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'splats-'))
  await mkdir(path.join(folder, 'views'))
  await mkdir(path.join(folder, 'viewer'))
  await writeFile(path.join(folder, 'viewer/index.html'), 'page')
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

it('makes a splat, gives the machine back and leaves a page', async () => {
  const { id } = await add()
  await worker.next()
  const [job] = await worker.list()
  expect(job).toMatchObject({ state: 'done', unitsBefore: 100.5, result: { scores: { psnr: 20 } } })
  expect(asked).toContain(`new -s pgmaps-${id} --gpu T4`)
  expect(stops()).toEqual([`stop -s pgmaps-${id}`])
  const page = path.join(folder, 'views', `splat-${id}`)
  expect((await readdir(page)).sort()).toEqual(['cameras.json', 'index.html', 'splat.json', 'splat.ply', 'view.json'])
  expect(await readFile(path.join(page, 'splat.ply'), 'utf8')).toBe('splatssplats')
  expect(JSON.parse(await readFile(path.join(page, 'view.json'), 'utf8'))).toEqual({
    title: 'Courtyard',
    page: 'index.html',
  })
})

it('keeps what was built, for the next job on the same kind of machine', async () => {
  const wheel = { name: 'gsplat.whl', at: '/content/job/built', parts: 1, size: 2 }
  answers.states = [{ step: 'Training', wheel }, { failed: 'no' }, { failed: 'no' }]
  await add()
  await worker.next()
  expect(asked.filter((one) => one.includes('.whl') && one.startsWith('upload'))).toEqual([])
  await add()
  await worker.next()
  expect(asked.filter((one) => one.endsWith('/wheel/gsplat.whl'))).toHaveLength(1)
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
  await add()
  await expect(add()).rejects.toThrow('not finished')
})
