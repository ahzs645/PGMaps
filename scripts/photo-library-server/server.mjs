/**
 * The photo library server: keeps the photos of a project, such as the UNBC indoor maps, for everyone on its network,
 * and serves the PGMaps page from the same address (`docs/photo-library-server.md`). Node only, no packages.
 *
 *   DATA_DIR   where the projects are kept, a folder each        (default ./data)
 *   SITE_DIR   a build of the page to use before the public one   (optional)
 *   UPSTREAM   the public site, for whatever is not kept here     (default https://pgmaps.ahmadjalil.com)
 *   ORIGINS    other sites whose pages may join, with commas between (default none: the public site and a page run on
 *              one's own computer always may)
 *   IMMICH     an Immich to choose photos from, by its address (optional). Its key is each person's own and is not kept here
 *   PORT       (default 8080)
 */
/* global AbortSignal, fetch */
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { createHash } from 'node:crypto'
import { createReadStream, realpathSync } from 'node:fs'
import { copyFile, mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import process from 'node:process'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath, URL } from 'node:url'

export const PREFIX = '/photo-library/'
const PROJECT = /^[a-z0-9][a-z0-9-]{0,39}$/
const ID = /^[A-Za-z0-9-]{1,64}$/
const KINDS = new Set(['pictures', 'files'])
const LARGEST_FILE = 40_000_000
const LARGEST_RECORDS = 40_000_000
/** Copies of the records, one a day: places and matches cannot be made again from the photos. */
const DAYS_KEPT = 30

class Refused extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** Written beside and moved into place, so a stop halfway never leaves half a file. */
async function writeWhole(file, write) {
  const part = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.part`
  try {
    const handle = await open(part, 'w')
    try {
      await write(handle)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(part, file)
  } catch (error) {
    await rm(part, { force: true })
    throw error
  }
}

async function readBody(request, most) {
  const parts = []
  let size = 0
  for await (const part of request) {
    size += part.length
    if (size > most) throw new Refused(413, 'That is too large.')
    parts.push(part)
  }
  return Buffer.concat(parts)
}

const newer = (kept, sent) => !kept?.changed || !sent.changed || sent.changed >= kept.changed

const said = ({ at, edited }) => edited ?? at ?? ''
/**
 * A photo's record with what was said on another device meanwhile, which the later of two records would lose: an open
 * page has the talk as it was when it asked last. Each comment counts by itself (`fixes.ts` has their form).
 */
function withTalk(record, other) {
  const [mine, theirs] = [record.fix?.comments ?? [], other?.fix?.comments]
  if (!record.fix || !Array.isArray(theirs) || !Array.isArray(mine)) return record
  const talk = new Map(mine.map((one) => [one?.id, one]))
  const more = theirs.filter((one) => one?.id && (!talk.has(one.id) || said(one) > said(talk.get(one.id))))
  if (!more.length) return record
  for (const one of more) talk.set(one.id, one)
  const comments = [...talk.values()].sort((a, b) => String(a.at ?? '').localeCompare(String(b.at ?? '')))
  return { ...record, fix: { ...record.fix, comments } }
}

/** One project's records in memory, written after every change, one write at a time. */
function openProject(folder) {
  const file = path.join(folder, 'records.json')
  let loaded
  let last = Promise.resolve()
  const load = () =>
    (loaded ??= readFile(file, 'utf8').then(
      (text) => {
        const { revision, photos, things } = JSON.parse(text)
        return {
          revision,
          photos: new Map(photos.map((p) => [p.id, p])),
          things: new Map(things.map((t) => [t.id, t])),
        }
      },
      (error) => {
        // Only a project that is not there yet starts empty: one that cannot be read must not be written over.
        if (error.code !== 'ENOENT') {
          loaded = undefined
          throw error
        }
        return { revision: 0, photos: new Map(), things: new Map() }
      },
    ))
  const text = ({ revision, photos, things }) =>
    JSON.stringify({ revision, photos: [...photos.values()], things: [...things.values()] })

  async function write(records) {
    await mkdir(path.join(folder, 'earlier'), { recursive: true })
    const day = path.join(folder, 'earlier', `records-${new Date().toISOString().slice(0, 10)}.json`)
    const today = await stat(day).catch(() => undefined)
    if (!today) {
      await copyFile(file, day).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
      const days = (await readdir(path.join(folder, 'earlier'))).filter((name) => name.startsWith('records-')).sort()
      for (const old of days.slice(0, -DAYS_KEPT)) await rm(path.join(folder, 'earlier', old), { force: true })
    }
    await writeWhole(file, (handle) => handle.writeFile(text(records)))
  }

  /** What a page changed: the later of two changes to a record is the one kept. */
  function change(sent) {
    const work = async () => {
      const records = await load()
      const next = { revision: records.revision + 1, photos: new Map(records.photos), things: new Map(records.things) }
      const kept = { photos: [], things: [] }
      for (const list of ['photos', 'things']) {
        for (const id of sent.gone?.[list] ?? []) next[list].delete(id)
        for (const record of sent[list] ?? []) {
          if (!record || typeof record !== 'object' || typeof record.id !== 'string' || !record.id)
            throw new Refused(400, 'A record has no id.')
          const was = next[list].get(record.id)
          const is = newer(was, record) ? withTalk(record, was) : withTalk(was, record)
          next[list].set(record.id, is)
          // The page has what it sent. It is told where that is not what is kept.
          if (is !== record) kept[list].push(is)
        }
      }
      await write(next)
      loaded = Promise.resolve(next)
      return { revision: next.revision, kept }
    }
    const result = last.then(work, work)
    last = result.catch(() => undefined)
    return result
  }
  /** All records, or only their revision to a page that has that one. */
  const read = async (after) => {
    const records = await load()
    return after === String(records.revision) ? JSON.stringify({ revision: records.revision }) : text(records)
  }
  return { change, read, count: async () => (await load()).photos.size }
}

const send = (response, status, body, headers = {}) => {
  const json = typeof body !== 'string' && !Buffer.isBuffer(body)
  response.writeHead(status, {
    'content-type': json ? 'application/json' : 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  })
  response.end(json ? JSON.stringify(body) : body)
}

/** A picture's type from its first bytes, never from what was said of it. */
export function typeOf(head) {
  if (head[0] === 0xff && head[1] === 0xd8) return 'image/jpeg'
  if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  if (head.toString('latin1', 1, 4) === 'PNG') return 'image/png'
}

async function sendFile(request, response, file, headers) {
  const info = await stat(file).catch(() => undefined)
  if (!info?.isFile()) return false
  const etag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`
  if (request.headers['if-none-match'] === etag) {
    response.writeHead(304, { etag, ...headers })
    response.end()
    return true
  }
  response.writeHead(200, { 'content-length': info.size, etag, ...headers })
  if (request.method === 'HEAD') response.end()
  else await pipeline(createReadStream(file), response)
  return true
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
}

/** Tells the page, before it runs, that photos are kept here. */
export const withLibrary = (html) =>
  html.replace(/<head>/i, `<head>\n    <meta name="pgmaps-photo-library" content="${PREFIX}" />`)

/** Where the pages of all projects find Immich. No project can have this name. */
const IMMICH = '-/immich'
const ASSET = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const PICTURES = { small: 'thumbnail?size=thumbnail', large: 'thumbnail?size=preview', original: 'original' }
const PAGE = 1000

/**
 * A way to an Immich (immich.app) for a page of ours, which its own server lets no other site's page ask. It only reads,
 * and only what is written here. Whoever asks sends their own key each time, in `x-immich-key`: this server has no
 * sign-in, so a key kept here would show those photos to everyone on the network.
 *
 * `notes` is a file that says what photos show, made beforehand: `[{ id, building, level, where, use }]`.
 */
export function immichDoor({ address, notes }) {
  const api = `${address.replace(/\/+$/, '').replace(/\/api$/, '')}/api/`
  async function ask(request, to, body) {
    const key = request.headers['x-immich-key']
    if (typeof key !== 'string' || !/^[\w-]{16,200}$/.test(key)) throw new Refused(401, 'Immich needs a key.')
    const answer = await fetch(api + to, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-api-key': key, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    }).catch(() => {
      throw new Refused(502, 'Immich did not answer.')
    })
    if (answer.ok) return answer
    if (answer.status === 401) throw new Refused(401, 'Immich did not take this key.')
    if (answer.status === 403)
      throw new Refused(403, 'This key may not do that. It needs asset.read, asset.view and asset.download.')
    throw new Refused(
      answer.status === 404 ? 404 : 502,
      answer.status === 404 ? 'It is not in Immich.' : 'Immich could not do that.',
    )
  }
  const found = async (request, how, body) => (await (await ask(request, `search/${how}`, body)).json()).assets
  /** Only what is needed to choose by: not who is in it, nor where its file lies. */
  const about = ({ id, originalFileName, originalMimeType, localDateTime, width, height, exifInfo }) => ({
    id,
    name: originalFileName,
    type: originalMimeType,
    time: localDateTime,
    width,
    height,
    size: exifInfo?.fileSizeInByte ?? undefined,
    camera: exifInfo?.model ?? undefined,
    lat: exifInfo?.latitude ?? undefined,
    lng: exifInfo?.longitude ?? undefined,
  })
  return async (request, response, [kind, id, size, ...more], query) => {
    if (request.method !== 'GET') throw new Refused(405, 'Immich is only read.')
    if (!kind) return send(response, 200, { service: 'immich' })
    if (kind === 'notes' && !id) {
      // They say which photos a person has, so only somebody with a key may read them.
      await ask(request, 'search/metadata', { size: 1 })
      const text = notes && (await readFile(notes, 'utf8').catch(() => undefined))
      return send(response, 200, text ?? '[]', { 'content-type': 'application/json' })
    }
    if (kind === 'photos' && !id) {
      const page = Number(query.get('page') ?? 1)
      if (!Number.isInteger(page) || page < 1) throw new Refused(400, 'There is no such page.')
      const { items, nextPage } = await found(request, 'metadata', { type: 'IMAGE', withExif: true, size: PAGE, page })
      const photos = items.filter(({ visibility = 'timeline' }) => visibility === 'timeline').map(about)
      return send(response, 200, { photos, next: nextPage ? Number(nextPage) : undefined })
    }
    if (kind === 'search' && !id) {
      const words = (query.get('words') ?? '').trim().slice(0, 200)
      if (!words) throw new Refused(400, 'Say what to look for.')
      const { items } = await found(request, 'smart', { type: 'IMAGE', query: words, size: 250 })
      return send(response, 200, { ids: items.map((item) => item.id) })
    }
    if (kind !== 'photos' || more.length || !ASSET.test(id) || !Object.hasOwn(PICTURES, size ?? ''))
      throw new Refused(404, 'There is nothing here.')
    const picture = await ask(request, `assets/${id}/${PICTURES[size]}`)
    response.writeHead(200, {
      'content-type': picture.headers.get('content-type') ?? 'application/octet-stream',
      'cache-control': size === 'original' ? 'no-store' : 'private, max-age=86400',
      vary: 'Origin, x-immich-key',
      'x-content-type-options': 'nosniff',
    })
    await pipeline(Readable.fromWeb(picture.body), response)
  }
}

/** Tells what went wrong, where nothing was sent yet. */
export function refuse(request, response, error) {
  if (response.headersSent) return void response.destroy()
  const status = error instanceof Refused ? error.status : 500
  if (status === 500) console.error(request.method, request.url, error)
  send(response, status, { error: error instanceof Refused ? error.message : 'The server could not do that.' })
}

export function photoLibraryServer({ data, site, upstream = 'https://pgmaps.ahmadjalil.com', origins = [], immich }) {
  const toImmich = immich && immichDoor({ address: immich, notes: path.join(data, 'immich-notes.json') })
  const welcome = new Set([new URL(upstream).origin, ...origins])
  const projects = new Map()
  const folderOf = (project) => path.join(data, project)
  const projectOf = (name) => {
    let project = projects.get(name)
    if (!project) projects.set(name, (project = openProject(folderOf(name))))
    return project
  }

  /** Any page a person has open could ask an address on their network. Only the PGMaps page may, wherever it came from. */
  function mayAsk(request) {
    const { origin, host } = request.headers
    if (!origin) return !['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])
    const url = URL.parse(origin)
    const onThisComputer = url?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
    return url?.host === host || onThisComputer || welcome.has(origin)
  }

  /**
   * 3D views kept beside the photos: a folder each, with a page and all it needs (`<view>/view.json` names both). They
   * come with `deploy.mjs --view`, never from a page: they run as this site.
   */
  async function views(request, response, folder, [name, ...rest]) {
    if (!name) {
      const names = (await readdir(folder).catch(() => [])).filter((one) => PROJECT.test(one)).sort()
      const list = await Promise.all(
        names.map(async (one) => {
          const about = await readFile(path.join(folder, one, 'view.json'), 'utf8').then(JSON.parse, () => undefined)
          return about ? [{ title: about.title, path: `${one}/${about.page}` }] : []
        }),
      )
      return send(response, 200, { views: list.flat() })
    }
    const file = path.join(folder, name, ...rest.map(decodeURIComponent))
    if (!PROJECT.test(name) || !file.startsWith(path.join(folder, name) + path.sep))
      throw new Refused(404, 'There is no such view.')
    const headers = {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
      // It asks nothing of any other site. What draws splats is WebAssembly.
      'content-security-policy':
        "default-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' data: blob:; connect-src 'self' data: blob:",
    }
    if (!(await sendFile(request, response, file, headers))) throw new Refused(404, 'There is no such view.')
  }

  async function library(request, response, url) {
    const parts = url.pathname.slice(PREFIX.length).split('/').filter(Boolean)
    const reading = request.method === 'GET' || request.method === 'HEAD'
    // An <img> or a link on another site gets nothing either: only what a page of ours fetches is given.
    response.setHeader('cross-origin-resource-policy', 'same-origin')
    response.setHeader('vary', 'Origin')
    // A view is a page of its own, opened by a link on any PGMaps page.
    const opened = parts[1] === 'views' && parts.length > 2 && request.headers['sec-fetch-mode'] === 'navigate'
    if (!opened && !mayAsk(request)) throw new Refused(403, 'Only a PGMaps page can use this photo library.')
    if (request.headers.origin) response.setHeader('access-control-allow-origin', request.headers.origin)
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'access-control-allow-methods': 'GET, HEAD, POST, PUT, DELETE',
        'access-control-allow-headers': 'content-type, x-immich-key',
        'access-control-allow-private-network': 'true',
        'access-control-max-age': '600',
      })
      return response.end()
    }
    if (!parts.length && reading) {
      const names = (await readdir(data, { withFileTypes: true }).catch(() => []))
        .filter((entry) => entry.isDirectory() && PROJECT.test(entry.name))
        .map(({ name }) => name)
      const list = await Promise.all(names.map(async (name) => ({ name, photos: await projectOf(name).count() })))
      const build = site && (await readFile(path.join(site, 'build.json'), 'utf8').then(JSON.parse, () => undefined))
      return send(response, 200, {
        service: 'pgmaps-photo-library',
        version: 1,
        projects: list,
        page: build ?? 'public',
      })
    }
    if (toImmich && `${parts[0]}/${parts[1]}` === IMMICH)
      return toImmich(request, response, parts.slice(2), url.searchParams)
    const [name, kind, id] = parts
    if (!PROJECT.test(name ?? '')) throw new Refused(404, 'There is no such project.')
    const folder = folderOf(name)

    if (kind === 'records' && parts.length === 2) {
      if (reading)
        return send(response, 200, await projectOf(name).read(url.searchParams.get('after')), {
          'content-type': 'application/json',
        })
      if (request.method !== 'POST') throw new Refused(405, 'Records are read or posted.')
      let sent
      try {
        sent = JSON.parse((await readBody(request, LARGEST_RECORDS)).toString('utf8'))
      } catch (error) {
        throw error instanceof Refused ? error : new Refused(400, 'These records do not read.')
      }
      await mkdir(folder, { recursive: true })
      return send(response, 200, await projectOf(name).change(sent ?? {}))
    }

    if (kind === 'views' && reading) return views(request, response, path.join(folder, kind), parts.slice(2))
    if (!KINDS.has(kind) || parts.length !== 3 || !ID.test(id)) throw new Refused(404, 'There is nothing here.')
    const file = path.join(folder, kind, id)
    if (reading) {
      const handle = await open(file).catch(() => undefined)
      if (!handle) throw new Refused(404, 'This photo is not kept here.')
      const head = Buffer.alloc(16)
      await handle.read(head, 0, 16, 0).finally(() => handle.close())
      // A photo keeps its id for good, but its picture may be added again.
      const headers = {
        'content-type': typeOf(head) ?? 'application/octet-stream',
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
      }
      await sendFile(request, response, file, headers)
      return
    }
    if (request.method === 'PUT') {
      const body = await readBody(request, LARGEST_FILE)
      if (!typeOf(body.subarray(0, 16))) throw new Refused(415, 'That is not a JPEG, PNG or WebP picture.')
      await mkdir(path.dirname(file), { recursive: true })
      await writeWhole(file, (handle) => handle.writeFile(body))
      return send(response, 200, { sha256: createHash('sha256').update(body).digest('hex') })
    }
    if (request.method === 'DELETE') {
      // Without a sign-in anyone here can remove a photo, so it is put aside and not deleted.
      const aside = path.join(folder, 'removed', kind)
      await mkdir(aside, { recursive: true })
      await rename(file, path.join(aside, id)).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
      return send(response, 200, {})
    }
    throw new Refused(405, 'That cannot be done with a photo.')
  }

  /** A file of the build kept here, if there is one. */
  async function ownSite(request, response, url) {
    if (!site) return false
    const wanted = path.normalize(path.join(site, decodeURIComponent(url.pathname)))
    if (wanted !== site && !wanted.startsWith(site + path.sep)) return false
    const kind = path.extname(wanted)
    if (!kind || kind === '.html') return false
    const forever = url.pathname.startsWith('/assets/')
    return sendFile(request, response, wanted, {
      'content-type': TYPES[kind] ?? 'application/octet-stream',
      'cache-control': forever ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
  }

  const isPage = (request, url) =>
    !path.extname(url.pathname) || url.pathname.endsWith('.html')
      ? request.headers['sec-fetch-dest'] === 'document' ||
        /text\/html/.test(request.headers.accept ?? '') ||
        url.pathname === '/' ||
        url.pathname === '/index.html'
      : false

  const get = new URL(upstream).protocol === 'http:' ? http : https
  /** The public site's answer, passed on as it is. */
  const passed = (request, url, headers) =>
    new Promise((resolve, reject) => {
      const asked = get.request(
        new URL(url.pathname + url.search, upstream),
        { method: request.method, headers },
        resolve,
      )
      asked.setTimeout(30_000, () => asked.destroy(Error('The public site did not answer.')))
      asked.on('error', reject)
      asked.end()
    })

  const DROPPED = new Set(['connection', 'keep-alive', 'transfer-encoding', 'strict-transport-security', 'alt-svc'])
  async function theSite(request, response, url) {
    if (request.method !== 'GET' && request.method !== 'HEAD') throw new Refused(405, 'The site is only read.')
    if (await ownSite(request, response, url)) return
    if (isPage(request, url)) {
      let html = site && (await readFile(path.join(site, 'index.html'), 'utf8').catch(() => undefined))
      if (!html) {
        const answer = await passed(request, new URL('/', url), { accept: 'text/html', 'accept-encoding': 'identity' })
        const parts = []
        for await (const part of answer) parts.push(part)
        if (answer.statusCode !== 200) throw new Refused(502, 'The public site did not answer.')
        html = Buffer.concat(parts).toString('utf8')
      }
      return send(response, 200, request.method === 'HEAD' ? '' : withLibrary(html), {
        'content-type': TYPES['.html'],
        'cache-control': 'no-cache',
      })
    }
    // Nothing of the person asking goes on but what the file itself needs.
    const headers = {}
    for (const name of ['accept', 'accept-encoding', 'range', 'if-none-match', 'if-modified-since', 'if-range'])
      if (request.headers[name]) headers[name] = request.headers[name]
    const answer = await passed(request, url, headers)
    response.writeHead(
      answer.statusCode,
      Object.fromEntries(Object.entries(answer.headers).filter(([name]) => !DROPPED.has(name))),
    )
    await pipeline(answer, response)
  }

  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://here')
      if (url.pathname === '/photo-library' || url.pathname.startsWith(PREFIX)) await library(request, response, url)
      else await theSite(request, response, url)
    } catch (error) {
      refuse(request, response, error)
    }
  })
}

// Kubernetes mounts the file as a link, so the names are compared once followed.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { DATA_DIR = 'data', SITE_DIR, UPSTREAM, ORIGINS = '', IMMICH: immich, PORT = '8080' } = process.env
  const server = photoLibraryServer({
    data: path.resolve(DATA_DIR),
    site: SITE_DIR && path.resolve(SITE_DIR),
    upstream: UPSTREAM,
    origins: ORIGINS.split(',').filter(Boolean),
    immich,
  })
  server.listen(Number(PORT), () => console.log(`Photo library on port ${PORT}`))
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)))
}
