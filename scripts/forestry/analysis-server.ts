/**
 * The visibility run as an HTTP job service: the same runs as `run-analysis.ts` (`analysis-runner/runner.ts`), queued,
 * cached by content and answered as JSON, with the run's sightline archive as its job bundle.
 *
 *   npm run visuals:analysis-server -- [--port=8787] [--jobs=2] [--cache=tmp/analysis-server]
 *   ANALYSIS_SERVER_TOKEN=<secret> to ask every request for `Authorization: Bearer <secret>`.
 *
 *   POST /runs            body: a Saved views file, project, scene or sightline archive (at most 30 MB)
 *                          → 200 { key, status: 'done', result } when the run is cached, else 202 { key, status }
 *   GET  /runs/:key        → { key, status: 'queued' | 'running' | 'done' | 'error', result?, error? }
 *   GET  /runs/:key/archive → the run's sightline archive (pgmaps-sightline-inputs-v1), which the page replays
 *
 * The key is the SHA-256 of the run's canonical input (`canonicalInput(buildSceneInput(scene))`, what
 * `computeAnalysis` reads) or of an archive's bytes, so the same scene asked twice runs once. The live inputs (VRI,
 * terrain tiles) are read when the run is made and named in its provenance; a cached answer keeps them, so ask again
 * with a changed scene, or replay its archive, to check it. Each run has a watchdog (`--timeout`, default 10 min).
 * Results are kept on disk under `--cache` (tiles under its `tiles/`); delete the folder to forget them.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRunFile, replayArchive, runKey, runScene } from './analysis-runner/runner.ts'

const args = process.argv.slice(2)
const option = (name: string, fallback: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const PORT = Number(option('port', '8787'))
const JOBS = Math.max(1, Number(option('jobs', '2')))
const CACHE = option('cache', 'tmp/analysis-server')
const TIMEOUT_MS = Number(option('timeout', String(10 * 60_000)))
const MAX_BODY = 30 * 1024 * 1024
const TOKEN = process.env.ANALYSIS_SERVER_TOKEN ?? null
mkdirSync(CACHE, { recursive: true })

type Job = {
  status: 'queued' | 'running' | 'done' | 'error'
  result?: unknown
  error?: string
  run?: () => Promise<void>
}
const jobs = new Map<string, Job>()
const waiting: string[] = []
let running = 0

const resultPath = (key: string) => join(CACHE, `${key}.json`)
const archivePath = (key: string) => join(CACHE, `${key}.zip`)

function stored(key: string): Job | null {
  if (jobs.has(key)) return jobs.get(key)!
  if (!existsSync(resultPath(key))) return null
  const job: Job = { status: 'done', result: JSON.parse(readFileSync(resultPath(key), 'utf8')) }
  jobs.set(key, job)
  return job
}

function pump() {
  while (running < JOBS && waiting.length) {
    const key = waiting.shift()!
    const job = jobs.get(key)!
    running++
    job.status = 'running'
    let timer: NodeJS.Timeout | undefined
    const watchdog = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`The run did not finish in ${TIMEOUT_MS / 1000} s.`)), TIMEOUT_MS)
    })
    Promise.race([job.run!(), watchdog])
      .then(() => (job.status = 'done'))
      .catch((error: unknown) => {
        job.status = 'error'
        job.error = error instanceof Error ? error.message : String(error)
      })
      .finally(() => {
        clearTimeout(timer)
        delete job.run
        running--
        pump()
      })
  }
}

async function body(req: IncomingMessage): Promise<Uint8Array> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) throw Object.assign(new Error('The file is over 30 MB.'), { status: 413 })
    chunks.push(chunk as Buffer)
  }
  return new Uint8Array(Buffer.concat(chunks))
}

function send(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(value))
}

const server = createServer(async (req, res) => {
  try {
    if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) return send(res, 401, { error: 'unauthorized' })
    const url = new URL(req.url ?? '/', 'http://localhost')
    const parts = url.pathname.split('/').filter(Boolean)
    if (req.method === 'POST' && url.pathname === '/runs') {
      const bytes = await body(req)
      const read = await readRunFile(bytes)
      const key = runKey(read, bytes)
      const known = stored(key)
      if (known && known.status !== 'error')
        return send(res, known.status === 'done' ? 200 : 202, { key, status: known.status, result: known.result })
      const job: Job = {
        status: 'queued',
        run: async () => {
          if ('archive' in read) job.result = await replayArchive(read.archive)
          else {
            const { archiveBytes, ...result } = await runScene(read.scene, {
              cacheDir: join(CACHE, 'tiles'),
              archive: true,
            })
            if (archiveBytes) writeFileSync(archivePath(key), archiveBytes)
            job.result = result
          }
          writeFileSync(resultPath(key), JSON.stringify(job.result))
        },
      }
      jobs.set(key, job)
      waiting.push(key)
      pump()
      return send(res, 202, { key, status: job.status })
    }
    if (req.method === 'GET' && parts[0] === 'runs' && parts[1] && /^[a-z]+-[0-9a-f]{64}$/.test(parts[1])) {
      const key = parts[1]
      if (parts[2] === 'archive') {
        if (!existsSync(archivePath(key))) return send(res, 404, { error: 'no archive for that run' })
        res.writeHead(200, { 'content-type': 'application/zip' })
        return res.end(readFileSync(archivePath(key)))
      }
      const job = stored(key)
      if (!job) return send(res, 404, { error: 'unknown run' })
      return send(res, 200, { key, status: job.status, result: job.result, error: job.error })
    }
    send(res, 404, { error: 'not found' })
  } catch (error) {
    const status = (error as { status?: number }).status ?? 400
    send(res, status, { error: error instanceof Error ? error.message : String(error) })
  }
})
server.listen(PORT, () => console.log(`analysis server on http://localhost:${PORT} (${JOBS} jobs, cache ${CACHE})`))
