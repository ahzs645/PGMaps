/**
 * Whether the page's renderer runs inside the operating system's sandbox, read from the process
 * rather than from its settings: `sandbox: true` in the window's preferences limits the preload's
 * Node, but `--no-sandbox` (needed to run Chromium as root) turns the OS sandbox off underneath it.
 * On Linux a sandboxed renderer has a seccomp-bpf filter (`Seccomp: 2` in /proc/<pid>/status); on
 * macOS and Windows Electron reports it in the process metrics.
 */
import { readFile } from 'node:fs/promises'

export interface RendererSandbox {
  sandboxed: boolean
  /** What the answer rests on, for the smoke's output and the diagnostics. */
  evidence: string
}

/** The `Seccomp:` mode in a /proc/<pid>/status text: 0 none, 1 strict, 2 filter; null when absent. */
export function seccompMode(status: string): number | null {
  const match = /^Seccomp:\s*(\d+)\s*$/m.exec(status)
  return match ? Number(match[1]) : null
}

export async function rendererSandbox({
  pid,
  platform = process.platform,
  noSandboxSwitch,
  metrics,
  readStatus = (p: number) => readFile(`/proc/${p}/status`, 'utf8'),
}: {
  /** The renderer's OS process id (`webContents.getOSProcessId()`). */
  pid: number
  platform?: NodeJS.Platform
  /** `app.commandLine.hasSwitch('no-sandbox')`. */
  noSandboxSwitch: boolean
  /** `app.getAppMetrics()`: on macOS and Windows each process says whether it is sandboxed. */
  metrics: () => { pid: number; sandboxed?: boolean }[]
  readStatus?: (pid: number) => Promise<string>
}): Promise<RendererSandbox> {
  if (noSandboxSwitch) return { sandboxed: false, evidence: 'started with --no-sandbox' }
  if (!(pid > 0)) return { sandboxed: false, evidence: 'no renderer process' }
  if (platform === 'linux') {
    let mode: number | null
    try {
      mode = seccompMode(await readStatus(pid))
    } catch (error) {
      return { sandboxed: false, evidence: `could not read the renderer's status: ${(error as Error).message}` }
    }
    return mode === 2
      ? { sandboxed: true, evidence: 'renderer has a seccomp-bpf filter' }
      : { sandboxed: false, evidence: `renderer seccomp mode ${mode ?? 'not reported'}` }
  }
  const metric = metrics().find((m) => m.pid === pid)
  if (metric?.sandboxed === undefined) return { sandboxed: false, evidence: 'the process metrics do not say' }
  return { sandboxed: metric.sandboxed, evidence: `process metrics: sandboxed ${metric.sandboxed}` }
}
