/**
 * How this run was started and where its files are. Development and the smoke test get their
 * own profiles, and `--user-data-dir` names one, so none touches the installed app's data.
 */
import { app } from 'electron'
import { mkdirSync, mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface DesktopConfig {
  dev: boolean
  smoke: boolean
  /** The smoke test also runs the tree atlas in a utility process. */
  smokeAtlas: boolean
  /** The smoke test also fetches one LidarBC tile and measures one whole catchment (network). */
  smokeNetwork: boolean
  /** The built web app. */
  assets: string
  /** This bundle's folder: the preload, workers and build info. */
  bundle: string
  /** Utility-process entries, outside the asar archive. */
  workers: string
}

export function readDesktopConfig(): DesktopConfig {
  const dev = !app.isPackaged && process.argv.includes('--dev')
  const smoke = process.argv.includes('--smoke-test')
  const bundle = __dirname
  const root = path.resolve(bundle, '../../..')
  // Chromium's own switch: a throwaway profile for a test run (the desktop end-to-end test).
  const userDataDir = app.commandLine.getSwitchValue('user-data-dir')
  if (userDataDir) {
    mkdirSync(userDataDir, { recursive: true })
    app.setPath('userData', path.resolve(userDataDir))
  } else if (smoke || dev) {
    const profile = smoke
      ? mkdtempSync(path.join(os.tmpdir(), 'pgmaps-smoke-'))
      : path.join(app.getPath('appData'), 'PGMaps Desktop Development')
    mkdirSync(profile, { recursive: true })
    app.setPath('userData', profile)
  }
  return {
    dev,
    smoke,
    smokeAtlas: smoke && process.argv.includes('--smoke-atlas'),
    smokeNetwork: smoke && process.argv.includes('--smoke-network'),
    assets: app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(root, 'dist'),
    bundle,
    workers: path.join(bundle, 'workers').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`),
  }
}
