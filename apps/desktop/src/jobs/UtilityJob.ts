/**
 * One request to a worker in an Electron utility process: the worker gets the message, posts
 * `{ ok, result }` or `{ ok: false, error }` once, and exits. Cancelling kills it. Heavy work runs
 * there, off the page and off the main process, which keeps the window and menus responsive.
 */
import { utilityProcess } from 'electron'

export interface UtilityJobOptions {
  entry: string
  serviceName: string
  message: unknown
  signal?: AbortSignal
  timeoutMs: number
}

export function runUtilityJob<T>({ entry, serviceName, message, signal, timeoutMs }: UtilityJobOptions): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    signal?.throwIfAborted()
    const child = utilityProcess.fork(entry, [], { serviceName, stdio: 'pipe' })
    let log = ''
    let settled = false
    const append = (bytes: Buffer) => {
      log = (log + bytes.toString()).slice(-4000)
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      fn()
    }
    const abort = () => {
      child.kill()
      finish(() => reject(signal?.reason ?? Error('Cancelled.')))
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(() => reject(Error(`${serviceName} took too long.`)))
    }, timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
    child.on('message', (reply: { ok?: boolean; result?: T; error?: string }) =>
      finish(() => (reply?.ok ? resolve(reply.result as T) : reject(Error(reply?.error ?? `${serviceName} failed.`)))),
    )
    child.once('exit', (code) =>
      finish(() => reject(Error(`${serviceName} stopped (exit ${code}).${log ? `\n${log}` : ''}`))),
    )
    child.postMessage(message)
  })
}
