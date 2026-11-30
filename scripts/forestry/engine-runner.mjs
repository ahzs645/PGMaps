// Draws one engine capture headlessly, the way PGMaps' page asks for it, with no PGMaps page and no clicking: loads an
// engine's built worker (`public/engines/<id>/pgmaps-engine.js`, or an engine repo's `dist-pgmaps-worker/`) in
// headless Chromium on an OffscreenCanvas and speaks the same messages the page does (`engineChannel.ts`,
// `ExternalRoadRenderer.tsx`, `BackgroundRenders.tsx`): pgmaps-worker-init, hello, pgmaps-scene (key first when the
// engine takes scene keys), pgmaps-environment, ready, pgmaps-capture, the reply. Each stage has its own watchdog.
//
//   node scripts/forestry/engine-runner.mjs --engine=<dir with pgmaps-engine.js> --input=<bundle.json[.gz]>
//        --out=<dir> [--gpu=hardware|software] [--samples=N] [--scale=0.25] [--hello-s=60] [--ready-s=900]
//        [--stall-s=300] [--capture-s=1800]
//
// The bundle is `{ scene, sceneKey, environment, request }` with typed arrays as `{ type, base64 }` (what the
// recording harness writes under scratchpad/shared/packages/<case>/capture.json.gz, and the Drive replay kit's
// inputs). `--scale` shrinks every frame (keeping its fields of view) for a quick check; `--samples` overrides the
// final samples. Writes <out>/<i>-image.(png|jpg), <i>-classes.bin, meta.json (the reply's fields, the stages and
// their times, the browser and its adapter) and trace.jsonl (the engine's trace lines). Exits 1 naming the stage that
// failed or ran out of time.
//
// Linux flags: --gpu=hardware uses Vulkan through ANGLE (a GPU host with its Vulkan driver); --gpu=software uses
// SwiftShader (slow; a correctness check only).
import { createServer } from 'node:http'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, extname } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createRequire } from 'node:module'

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=')
    return [k, v.length ? v.join('=') : 'true']
  }),
)
const engineDir = resolve(args.engine ?? '')
const outDir = resolve(args.out ?? 'tmp/engine-runner')
if (!existsSync(join(engineDir, 'pgmaps-engine.js')) || !args.input) {
  console.error('Usage: engine-runner --engine=<dir with pgmaps-engine.js> --input=<bundle.json[.gz]> --out=<dir>')
  process.exit(2)
}
const seconds = (name, fallback) => Number(args[name] ?? fallback) * 1000
const LIMITS = {
  hello: seconds('hello-s', 60),
  ready: seconds('ready-s', 900),
  stall: seconds('stall-s', 300),
  capture: seconds('capture-s', 1800),
}
const FLAGS = {
  hardware: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--ignore-gpu-blocklist'],
  software: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    '--use-webgpu-adapter=swiftshader',
    '--disable-vulkan-surface',
  ],
}
const gpu = args.gpu === 'hardware' ? 'hardware' : 'software'
mkdirSync(outDir, { recursive: true })

const inputBytes = readFileSync(args.input)
const input = args.input.endsWith('.gz') ? gunzipSync(inputBytes) : inputBytes
const TYPES = { '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.json': 'application/json', '.bin': 'application/octet-stream', '.ktx2': 'application/octet-stream' }
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  if (path === '/') {
    res.setHeader('content-type', 'text/html')
    return res.end('<!doctype html><meta charset="utf-8"><canvas width="64" height="64"></canvas>')
  }
  if (path === '/input') {
    res.setHeader('content-type', 'application/json')
    return res.end(input)
  }
  if (path.startsWith('/out/') && req.method === 'POST') {
    const name = path.slice(5)
    if (!/^[\w.-]+$/.test(name)) return res.writeHead(400).end()
    const chunks = []
    req.on('data', (c) => chunks.push(c)).on('end', () => {
      writeFileSync(join(outDir, name), Buffer.concat(chunks))
      res.end('ok')
    })
    return
  }
  const file = join(engineDir, path)
  if (!file.startsWith(engineDir) || !existsSync(file)) return res.writeHead(404).end()
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))

const require = createRequire(import.meta.url)
const playwrightPath = process.env.PLAYWRIGHT_PATH ?? 'playwright'
const { chromium } = require(playwrightPath)
const browser = await chromium.launch({ args: FLAGS[gpu] })
const stages = []
let failed = null
try {
  const page = await browser.newPage()
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('engine:', m.text().slice(0, 300))
  })
  page.on('pageerror', (e) => console.log('page error:', String(e).slice(0, 300)))
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  const result = await page.evaluate(
    async ({ LIMITS, samples, scale }) => {
      const t0 = performance.now()
      const stages = (window.__runnerStages = [])
      const mark = (name, detail) => stages.push({ name, ms: Math.round(performance.now() - t0), ...(detail ? { detail } : {}) })
      const input = await (await fetch('/input')).json()
      const revive = (v) => {
        if (!v || typeof v !== 'object') return v
        if (typeof v.base64 === 'string' && typeof v.type === 'string') {
          const bin = atob(v.base64)
          const bytes = new Uint8Array(bin.length)
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
          return new globalThis[v.type](bytes.buffer)
        }
        if (Array.isArray(v)) {
          for (let i = 0; i < v.length; i++) if (v[i] && typeof v[i] === 'object') v[i] = revive(v[i])
          return v
        }
        for (const k of Object.keys(v)) v[k] = revive(v[k])
        return v
      }
      revive(input)
      const request = input.request
      if (samples) request.samples = samples
      if (scale) for (const f of request.frames) Object.assign(f, { width: Math.max(16, Math.round(f.width * scale)), height: Math.max(16, Math.round(f.height * scale)) })
      mark('input', { frames: request.frames.length, size: `${request.frames[0].width}x${request.frames[0].height}`, samples: request.samples })
      const worker = new Worker('/pgmaps-engine.js', { type: 'module' })
      const canvas = document.querySelector('canvas').transferControlToOffscreen()
      const trace = []
      let onMessage = () => {}
      worker.onmessage = ({ data }) => {
        if (data?.type === 'pgmaps-engine-trace') trace.push(data)
        onMessage(data)
      }
      let workerError = null
      worker.onerror = (e) => {
        workerError = e.message || 'the worker stopped'
        onMessage({ type: 'pgmaps-engine-error', message: workerError })
      }
      // One stage: resolves on `done(message)`, fails on an engine error, on its limit, or when progress stalls.
      const stage = (name, limitMs, step) =>
        new Promise((resolve, reject) => {
          let stall
          const fail = (why) => {
            clearTimeout(timer)
            clearTimeout(stall)
            reject(new Error(`${name}: ${why}`))
          }
          const timer = setTimeout(() => fail(`no answer in ${limitMs / 1000} s`), limitMs)
          const alive = () => {
            clearTimeout(stall)
            stall = setTimeout(() => fail(`no progress for ${LIMITS.stall / 1000} s`), Math.min(LIMITS.stall, limitMs))
          }
          alive()
          onMessage = (m) => {
            if (m?.type === 'pgmaps-engine-error') return fail(m.message || m.error || 'engine error')
            if (m?.type === 'pgmaps-capture-progress' || m?.type === 'pgmaps-engine-trace') alive()
            const answer = step(m)
            if (answer !== undefined) {
              clearTimeout(timer)
              clearTimeout(stall)
              resolve(answer)
            }
          }
        })
      const post = (m) => worker.postMessage(m)
      const viewport = { width: request.frames[0].width, height: request.frames[0].height, pixelRatio: 1 }
      const hello = stage('hello', LIMITS.hello, (m) => (m?.type === 'pgmaps-engine-hello' ? m : undefined))
      worker.postMessage({ type: 'pgmaps-worker-init', canvas, viewport }, [canvas])
      const helloMessage = await hello
      const accepts = Array.isArray(helloMessage.accepts) ? helloMessage.accepts : []
      mark('hello', { engine: helloMessage.engine ?? null, accepts })
      const ready = stage('scene', LIMITS.ready, (m) => {
        if (m?.type === 'pgmaps-engine-scene-needed') {
          post({ type: 'pgmaps-scene', scene: input.scene, key: input.sceneKey })
          return undefined
        }
        return m?.type === 'pgmaps-engine-ready' ? m : undefined
      })
      // As the page does: a page that may hold this package is asked by key first.
      if (accepts.includes('scene-keys') && input.sceneKey) post({ type: 'pgmaps-scene', scene: input.scene, key: input.sceneKey })
      else post({ type: 'pgmaps-scene', scene: input.scene, ...(input.sceneKey ? { key: input.sceneKey } : {}) })
      if (input.environment) post(input.environment)
      await ready
      mark('ready')
      const started = performance.now()
      if (input.environment) post(input.environment)
      if (accepts.includes('capture-time-left-v1')) request.timeLeftMs = LIMITS.capture
      else delete request.timeLeftMs
      const capture = stage('capture', LIMITS.capture, (m) => (m?.type === 'pgmaps-engine-capture' && m.id === request.id ? m : undefined))
      post(request)
      const reply = await capture
      mark('capture', { ms: Math.round(performance.now() - started) })
      if (reply.error) throw new Error(`capture: ${reply.error}`)
      const put = (name, body) => fetch(`/out/${name}`, { method: 'POST', body })
      const frames = []
      for (const [i, frame] of (reply.frames ?? []).entries()) {
        const ext = frame.image?.type === 'image/jpeg' ? 'jpg' : 'png'
        if (frame.image) await put(`${i}-image.${ext}`, frame.image)
        if (frame.classes) await put(`${i}-classes.bin`, frame.classes)
        frames.push({ width: frame.width, height: frame.height, camera: frame.camera ?? null })
      }
      const meta = { ...reply, frames }
      for (const k of Object.keys(meta)) if (meta[k] instanceof Blob || ArrayBuffer.isView(meta[k])) delete meta[k]
      worker.terminate()
      return { stages, meta, trace }
    },
    { LIMITS, samples: args.samples ? Number(args.samples) : null, scale: args.scale ? Number(args.scale) : null },
  )
  stages.push(...result.stages)
  writeFileSync(join(outDir, 'trace.jsonl'), result.trace.map((t) => JSON.stringify(t)).join('\n'))
  writeFileSync(
    join(outDir, 'meta.json'),
    JSON.stringify({ gpu, browser: browser.version(), stages, reply: result.meta }, null, 1),
  )
} catch (error) {
  failed = String(error?.message ?? error).split('\n')[0]
  // How far it got: the stages the page had reached before the failure.
  const page = browser.contexts()[0]?.pages()[0]
  if (page) stages.push(...((await page.evaluate(() => window.__runnerStages).catch(() => null)) ?? []))
  writeFileSync(join(outDir, 'meta.json'), JSON.stringify({ gpu, browser: browser.version(), stages, failed }, null, 1))
} finally {
  await browser.close()
  server.close()
}
const reached = stages.map((s) => `${s.name} ${s.ms} ms`).join(', ')
console.log(failed ? `FAILED ${failed} (reached: ${reached || 'nothing'})` : `done: ${reached}`)
process.exit(failed ? 1 : 0)
