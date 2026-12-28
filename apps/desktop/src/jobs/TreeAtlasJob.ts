/**
 * Local compute → Generate procedural tree atlas: the canonical CPU bake in a utility process,
 * into a new folder under one the user chooses. A final manifest marks a complete run.
 */
import { type BrowserWindow, dialog, shell, utilityProcess, type UtilityProcess } from 'electron'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

interface Job {
  child: UtilityProcess
  cancelled: boolean
  log: string
}

export function createTreeAtlasJob({
  entry,
  window,
  isQuitting,
  onChange,
}: {
  entry: string
  window: () => BrowserWindow | null
  isQuitting: () => boolean
  onChange: () => void
}) {
  let active: Job | null = null
  let choosingFolder = false

  const cancel = () => {
    if (!active || active.cancelled) return
    active.cancelled = true
    active.child.kill()
  }

  async function start() {
    const win = window()
    if (active || choosingFolder || !win || isQuitting()) return
    choosingFolder = true
    onChange()
    try {
      if (!existsSync(entry)) throw Error('Native worker not built. Run npm --prefix apps/desktop run build.')
      const selection = await dialog.showOpenDialog(win, {
        title: 'Choose a parent folder for generated PGMaps tree assets',
        properties: ['openDirectory', 'createDirectory'],
      })
      if (selection.canceled || !selection.filePaths[0] || isQuitting()) return
      // No overwriting previous runs. A final manifest distinguishes a complete run.
      const output = await mkdtemp(path.join(selection.filePaths[0], 'PGMaps-tree-atlas-'))
      if (isQuitting()) return
      const child = utilityProcess.fork(entry, ['--pgmaps-output', output], {
        serviceName: 'PGMaps tree atlas',
        stdio: 'pipe',
      })
      const job: Job = { child, cancelled: false, log: '' }
      active = job
      const append = (buffer: Buffer) => {
        job.log = (job.log + buffer.toString()).slice(-8000)
      }
      child.stdout?.on('data', append)
      child.stderr?.on('data', append)
      win.setTitle('PGMaps Desktop — generating tree atlas')
      win.setProgressBar(2)
      let finished = false
      const done = async (code: number) => {
        if (finished) return
        finished = true
        if (active === job) active = null
        const current = window()
        if (isQuitting() || !current || current.isDestroyed()) return
        current.setProgressBar(-1)
        current.setTitle('PGMaps Desktop')
        onChange()
        const complete = !job.cancelled && code === 0 && existsSync(path.join(output, 'manifest.json'))
        const result = await dialog.showMessageBox(current, {
          type: complete ? 'info' : 'warning',
          message: complete
            ? 'Procedural tree atlas generated'
            : job.cancelled
              ? 'Tree atlas cancelled'
              : 'Tree atlas generation failed',
          detail:
            output +
            (complete
              ? '\nThe manifest records the source revision, layout and checksums.'
              : '\nIncomplete output must not be treated as a usable asset pack.\n' + job.log),
          buttons: ['Close', 'Open output folder'],
          defaultId: 0,
          cancelId: 0,
        })
        if (result.response === 1) await shell.openPath(output)
      }
      child.once('exit', (code) => void done(code).catch(console.error))
    } catch (error) {
      const current = window()
      if (!isQuitting() && current && !current.isDestroyed()) dialog.showErrorBox('Local compute error', String(error))
    } finally {
      choosingFolder = false
      if (!isQuitting()) onChange()
    }
  }

  /** The smoke test's check: the real worker in a real utility process, into a temporary folder. */
  async function verify() {
    const output = await mkdtemp(path.join(os.tmpdir(), 'pgmaps-native-smoke-'))
    const child = utilityProcess.fork(entry, ['--pgmaps-output', output], {
      serviceName: 'PGMaps atlas smoke',
      stdio: 'pipe',
    })
    let log = ''
    const append = (bytes: Buffer) => {
      log = (log + bytes.toString()).slice(-8000)
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    try {
      const code = await new Promise<number>((resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill()
          reject(Error('Utility atlas timed out'))
        }, 600000)
        child.once('exit', (exit) => {
          clearTimeout(timer)
          resolve(exit)
        })
      })
      if (code !== 0) throw Error(`Utility atlas exited ${code}\n${log}`)
      const manifest = JSON.parse(await readFile(path.join(output, 'manifest.json'), 'utf8'))
      if (manifest.schema !== 'pgmaps-procedural-tree-atlas-v1' || manifest.files.length !== 5)
        throw Error('Utility atlas manifest invalid')
    } finally {
      await rm(output, { recursive: true, force: true }).catch(console.error)
    }
  }

  return {
    start,
    cancel,
    verify,
    get running() {
      return !!active
    },
    get busy() {
      return !!active || choosingFolder
    },
  }
}
