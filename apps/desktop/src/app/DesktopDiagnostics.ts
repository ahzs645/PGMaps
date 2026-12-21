/** What the Local compute menu and the bridge report about this install: versions, GPU, CPU, RAM, build. */
import { app } from 'electron'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DesktopDiagnostics } from '../../../../src/lib/desktop/contract.ts'
import type { DesktopConfig } from './DesktopConfig.ts'

export async function desktopDiagnostics(config: DesktopConfig): Promise<DesktopDiagnostics> {
  let gpuInfo: unknown
  try {
    gpuInfo = await app.getGPUInfo('basic')
  } catch (error) {
    gpuInfo = { error: (error as Error).message }
  }
  let build: unknown = null
  try {
    build = JSON.parse(readFileSync(path.join(config.bundle, 'build-info.json'), 'utf8'))
  } catch {
    // Not built by scripts/build.mjs.
  }
  return {
    app: app.getVersion(),
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    platform: process.platform,
    arch: process.arch,
    mode: config.dev ? 'development' : 'built',
    logicalCpus: os.cpus().length,
    totalRamBytes: os.totalmem(),
    gpuFeatureStatus: app.getGPUFeatureStatus(),
    gpuInfo,
    build,
  }
}
