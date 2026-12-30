import { spawnSync } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const env = { ...process.env, COPYFILE_DISABLE: '1' }
let home
beforeEach(async () => (home = await mkdtemp(path.join(tmpdir(), 'colab-machine-'))))
afterEach(() => rm(home, { recursive: true, force: true }))

/** What the machine would say after this job.py, sent in two parts as the worker does. */
async function after(code, given) {
  const folder = path.join(home, 'sent')
  await mkdir(folder)
  await writeFile(path.join(folder, 'job.py'), `from machine import *\n${code}`)
  spawnSync('tar', ['-czf', path.join(home, 'all'), '-C', folder, '.'], { env })
  const all = await readFile(path.join(home, 'all'))
  await writeFile(path.join(home, 'input.tar.gz.0000'), all.subarray(0, 100))
  await writeFile(path.join(home, 'input.tar.gz.0001'), all.subarray(100))
  for (const name of ['machine.py', 'start.py'])
    await copyFile(fileURLToPath(new URL(`./${name}`, import.meta.url)), path.join(home, name))
  const log = openSync(path.join(home, 'log.txt'), 'w')
  const asked = JSON.stringify({ seconds: 60, packing: 0, options: { most: 3 }, ...given })
  spawnSync('python3', [path.join(home, 'start.py'), asked], {
    env: { ...env, COLAB_JOB_HOME: home },
    stdio: ['ignore', log, log],
  })
  closeSync(log)
  return JSON.parse(await readFile(path.join(home, 'state.json'), 'utf8'))
}

describe.skipIf(spawnSync('python3', ['--version']).status !== 0)('a job on the machine', () => {
  it('sends back all it left, with what it said', async () => {
    const state = await after(
      `say(step='Counting', found=2)\nopen(f'{OUT}/a.txt', 'w').write(str(options['most']))\nopen(f'{HOME}/w.whl', 'w').write('built')\nkeep(f'{HOME}/w.whl')`,
    )
    expect(state).toMatchObject({ done: true, in_time: true, found: 2, files: { name: 'out.tar', parts: 1 } })
    expect(state.keep).toMatchObject({ name: 'w.whl', size: 5 })
    const made = spawnSync('tar', ['-xOf', path.join(home, 'out.tar.0000'), './a.txt'], { encoding: 'utf8' })
    expect(made.stdout).toBe('3')
  })
  it('keeps what there is when time runs out', async () => {
    const state = await after(`open(f'{OUT}/a.txt', 'w').write('half')\ntime.sleep(60)`, { seconds: 2 })
    expect(state).toMatchObject({ done: true, in_time: false })
  })
  it('says so when it failed or left nothing', async () => {
    expect((await after('raise ValueError("no such photo")')).failed).toBe('ValueError: no such photo')
  })
})
