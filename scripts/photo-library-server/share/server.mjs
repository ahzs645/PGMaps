import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import sharp from 'sharp'

sharp.cache(false)
sharp.concurrency(1)
const digest = (data) => createHash('sha256').update(data).digest()
const version = (p) => digest(JSON.stringify(p)).toString('hex').slice(0, 24)
const idPattern = /^[a-z0-9-]{1,64}$/i
const floors = ['', 'outdoors', 'indoors', 'B', '1', '2', '3', '4', '14-1', '14-2', '14-3', '11-1', '11-2']
const heights = {
  B: 758.7,
  1: 759.9,
  2: 765.3,
  3: 768.3,
  4: 771.3,
  '14-1': 762.92,
  '14-2': 766.92,
  '14-3': 770.92,
  '11-1': 775.45,
  '11-2': 778.35,
}
const inRange = (x, a, b) => Number.isFinite(x) && x >= a && x <= b
const validPoint = (p) => inRange(p?.lat, 53.853, 53.933) && inRange(p?.lng, -122.874, -122.754)
// The private server already follows the published PGMaps build. Only request its page and static files.
// Never send the incoming query, cookies or other request headers to the library.
const asset =
  /^\/(?:(?:assets|data|engines|brand|map-styles|pluginWebUpdateNotice)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.[a-z0-9]+|favicon\.svg|manifest\.json|version\.json|[\w-]+-layouts\.json)$/i
// Published by scripts/indoor-maps/visitor.mjs outside Vite's assets directory.
const visitor =
  /^\/unbc-visitor\/[a-f0-9]{64}\/(?:campus\.js|NOTICE\.txt|assets\/(?:(?:scene|route)\.worker-[\w-]+\.js|(?:campus|[1-4B])-[\w-]+\.bin))$/
async function site(origin, path, req, res, send) {
  if (path === '/') {
    res.writeHead(302, { location: '/dev/indoor-maps?view=photos' })
    return res.end()
  }
  const page = path === '/dev/indoor-maps' || path === '/dev/indoor-maps/'
  if (!page && !asset.test(path) && !visitor.test(path)) fail(404, 'Page not found.')
  const headers = { 'accept-encoding': 'identity', accept: page ? 'text/html' : '*/*' }
  if (!page && /^bytes=\d+-\d*$/.test(req.headers.range)) headers.range = req.headers.range
  const reply = await fetch(new URL(page ? '/' : path, origin), {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
  })
  const type = reply.headers.get('content-type') ?? 'application/octet-stream'
  if (!reply.ok || (!page && type.includes('text/html'))) {
    await reply.body?.cancel()
    fail(reply.status === 404 ? 404 : 502, 'PGMaps could not serve this file.')
  }
  if (page) {
    const marker = '<meta name="pgmaps-public-photos" content="off"'
    const html = await reply.text()
    if (!html.includes(marker)) fail(503, 'This PGMaps build does not support sharing.')
    const nonce = randomBytes(18).toString('base64')
    const publicPage = html
      .replace(/<meta name="pgmaps-photo-library"[^>]*>/g, '')
      .replace(marker, '<meta name="pgmaps-public-photos" content="1"')
      .replaceAll('<script>', '<script nonce="' + nonce + '">')
    if (publicPage.includes('pgmaps-photo-library')) fail(503, 'Unexpected library configuration.')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self' 'nonce-" +
        nonce +
        "' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data: https:; img-src 'self' data: blob: https:; connect-src 'self' blob: data: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    return send(200, Buffer.from(publicPage), 'text/html; charset=utf-8')
  }
  res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  res.removeHeader('Content-Security-Policy')
  res.setHeader('Content-Type', type)
  for (const key of ['content-range', 'accept-ranges'])
    if (reply.headers.has(key)) res.setHeader(key, reply.headers.get(key))
  res.statusCode = reply.status
  if (req.method === 'HEAD' || !reply.body) {
    await reply.body?.cancel()
    return res.end()
  }
  await pipeline(reply.body, res)
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}
async function body(req, limit) {
  const chunks = []
  let n = 0
  for await (const c of req) {
    if ((n += c.length) > limit) fail(413, 'File is too large.')
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}
async function json(req) {
  if (req.headers['content-type'] !== 'application/json') fail(415, 'Expected JSON.')
  const bytes = await body(req, 4096)
  try {
    const data = JSON.parse(bytes)
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch {}
  fail(400, 'Invalid request.')
}
function project(p) {
  const point = p.camera ?? p.spot
  return {
    id: p.id,
    version: version(p),
    level: floors.includes(p.level) ? p.level : '',
    pano: p.pano === true,
    // How far its place can be relied on. Without it every photo would be called a rough match.
    ...(p.camera && ['checked', 'good'].includes(p.check) ? { check: p.check } : {}),
    ...(inRange(p.width, 1, 100000) && inRange(p.height, 1, 100000) ? { width: p.width, height: p.height } : {}),
    ...Object.fromEntries(
      ['altitudeMeters', 'roll', 'hfov', 'shiftX', 'shiftY']
        .filter((key) => Number.isFinite(p.camera?.[key]))
        .map((key) => [key, p.camera[key]]),
    ),
    ...(validPoint(point) ? { lat: point.lat, lng: point.lng } : {}),
    ...(inRange(p.camera?.bearing, 0, 360) ? { bearing: p.camera.bearing } : {}),
    ...(inRange(p.camera?.pitch, -90, 90) ? { pitch: p.camera.pitch } : {}),
  }
}
function edit(p, d) {
  const allowed = ['version', 'lat', 'lng', 'pitch', 'bearing', 'level', 'title', 'building']
  if (Object.keys(d).some((k) => !allowed.includes(k)) || !floors.includes(d.level))
    fail(400, 'Check the fields and floor.')
  const next = { ...p, level: d.level || undefined, changed: new Date().toISOString() }
  for (const k of ['title', 'building']) {
    if (typeof d[k] !== 'string' || d[k].length > 240) fail(400, 'Check the title and building.')
    next[k] = d[k].trim() || undefined
  }
  if (['lat', 'lng', 'pitch', 'bearing'].some((k) => k in d)) {
    if (!validPoint(d) || !inRange(d.pitch, -90, 90) || !inRange(d.bearing, 0, 360))
      fail(400, 'Choose a campus location and angle.')
    const camera = p.camera
    if (
      !camera ||
      d.lng !== camera.lng ||
      d.lat !== camera.lat ||
      camera.pitch !== d.pitch ||
      camera.bearing !== d.bearing ||
      next.level !== p.level
    ) {
      const altitudeMeters =
        heights[d.level] && next.level !== p.level
          ? heights[d.level] + 1.6
          : (camera?.altitudeMeters ?? (heights[d.level] ?? heights[1]) + 1.6)
      next.camera = {
        roll: 0,
        hfov: 65,
        ...camera,
        lat: d.lat,
        lng: d.lng,
        altitudeMeters,
        bearing: d.bearing % 360,
        pitch: d.pitch,
      }
      next.spot = undefined
      next.cannotPlace = undefined
      next.check = 'rough'
      next.how = 'Placed by hand'
    }
  }
  return next
}
// Decode and re-encode only raster images. No EXIF, XMP, original filename or embedded thumbnail goes out.
async function raster(bytes, side, thumb = false) {
  try {
    const img = sharp(bytes, { limitInputPixels: 45_000_000, failOn: 'error' })
    const meta = await img.metadata()
    if (!['jpeg', 'png', 'webp'].includes(meta.format)) fail(415, 'Use a JPEG, PNG or WebP image.')
    const scaled = img.rotate().resize(side, side, { fit: 'inside', withoutEnlargement: true })
    return await (thumb ? scaled.webp({ quality: 80 }) : scaled.jpeg({ quality: 90 })).toBuffer({
      resolveWithObject: true,
    })
  } catch {
    fail(415, 'Cannot read this image. Use JPEG, PNG or WebP.')
  }
}

export function gateway({
  origin = process.env.PHOTO_LIBRARY_URL,
  host = process.env.PUBLIC_HOST,
  keys = () => JSON.parse(readFileSync(process.env.KEY_FILE || '/keys/digests.json', 'utf8')),
} = {}) {
  if (
    !host ||
    !/^[a-z0-9.-]+(:[0-9]+)?$/i.test(host) ||
    !origin ||
    !/^https?:\/\/[^/]+\/photo-library\/[a-z0-9_-]+\/$/i.test(origin)
  )
    throw Error('Set PUBLIC_HOST and PHOTO_LIBRARY_URL for a single library.')
  let snapshot = null,
    last = 0,
    pending,
    writing = false,
    rendering = 0
  const sessions = new Map(),
    attempts = new Map()
  const ttl = 4 * 60 * 60
  function limit(ip) {
    const now = Date.now()
    for (const [key, b] of attempts) if (b.until <= now) attempts.delete(key)
    if (attempts.size > 5000) fail(429, 'Try again later.')
    const bucket = attempts.get(ip) ?? { count: 0, until: now + 60000 }
    attempts.set(ip, bucket)
    if (++bucket.count > 10) fail(429, 'Try again in one minute.')
  }
  async function upstream(path, method = 'GET', payload) {
    const res = await fetch(origin + path, {
      method,
      body: payload,
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
      headers: payload
        ? { 'content-type': Buffer.isBuffer(payload) ? 'application/octet-stream' : 'application/json' }
        : {},
    })
    if (!res.ok) {
      await res.body?.cancel()
      fail(res.status === 404 ? 404 : 502, 'Library could not serve this request.')
    }
    return res
  }
  async function catalog(fresh = false) {
    if (!fresh && snapshot && Date.now() - last < 12000) return snapshot
    if (!pending)
      pending = (async () => {
        const data = await (await upstream('records' + (snapshot ? '?after=' + snapshot.rev : ''))).json()
        if (Array.isArray(data.photos)) {
          const rows = new Map(
            data.photos.filter((p) => typeof p.id === 'string' && idPattern.test(p.id)).map((p) => [p.id, p]),
          )
          snapshot = {
            rows,
            rev: data.revision,
            feed: Buffer.from(JSON.stringify([...rows.values()].map(project))),
          }
        }
        if (!snapshot || snapshot.rev !== data.revision) fail(502, 'Library unavailable.')
        last = Date.now()
        return snapshot
      })().finally(() => {
        pending = null
      })
    return pending
  }
  async function post(data) {
    const reply = await (await upstream('records', 'POST', JSON.stringify(data))).json()
    if (reply.kept?.photos?.length) fail(409, 'Photo changed. Refresh before saving.')
  }
  async function upload(req, current) {
    const bytes = await body(req, 12 * 1024 * 1024)
    const image = await raster(bytes, 4096)
    const { width, height } = image.info
    const pano = Math.abs(width / height - 2) < 0.015
    const file = pano ? image : await raster(bytes, 1800)
    const thumb = await raster(file.data, 380, true)
    const copy = digest(file.data).toString('hex').slice(0, 32)
    if ([...current.rows.values()].some((p) => p.copy === copy || p.hash === copy))
      fail(409, 'This image is already in the library.')
    const id = randomUUID()
    const photo = {
      id,
      name: 'campus-' + id + '.jpg',
      copy,
      width: file.info.width,
      height: file.info.height,
      pano,
      changed: new Date().toISOString(),
    }
    // Only server-generated IDs can be PUT. A failed upload never replaces another photo.
    await (await upstream('files/' + id, 'PUT', file.data)).json()
    await (await upstream('pictures/' + id, 'PUT', thumb.data)).json()
    await post({ photos: [photo] })
    return id
  }
  return createServer({ requestTimeout: 30000 }, async (req, res) => {
    const send = (code, data, type = 'application/json') => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data))
      res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length })
      res.end(req.method === 'HEAD' ? undefined : buf)
    }
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    try {
      const url = req.url.split('?')[0],
        method = req.method,
        reading = method === 'GET' || method === 'HEAD'
      if (url === '/ready' && reading) return send(200, { ready: true })
      if (req.headers.host !== host) fail(404, 'Unknown site.')
      if (!reading && req.headers.origin !== 'https://' + host) fail(403, 'This action requires the Campus site.')
      if (reading && url === '/api/photos') return send(200, (await catalog()).feed)
      const media = /^\/image\/(small|large)\/([a-z0-9-]{1,64})$/i.exec(url)
      if (reading && media) {
        if (!(await catalog()).rows.has(media[2])) fail(404, 'Image unavailable.')
        if (rendering >= 16) fail(503, 'Try again in a moment.')
        rendering++
        try {
          const small = media[1] === 'small'
          const src = await upstream((small ? 'pictures/' : 'files/') + media[2]).catch((e) => {
            if (!small && e.status === 404) return upstream('pictures/' + media[2])
            throw e
          })
          const { data } = await raster(Buffer.from(await src.arrayBuffer()), small ? 400 : 4096, small)
          return send(200, data, small ? 'image/webp' : 'image/jpeg')
        } finally {
          rendering--
        }
      }
      if (reading && !url.startsWith('/api/')) return await site(origin, url, req, res, send)
      if (!url.startsWith('/api/')) fail(404, 'Page not found.')
      const sid = req.headers.cookie?.match(/(?:^|;\s*)__Host-campus=([\w-]+)/)?.[1]
      for (const [id, s] of sessions) if (s.expires <= Date.now()) sessions.delete(id)
      const session = sessions.get(sid)
      const role = session && keys()[session.role] === session.digest ? session.role : 'viewer'
      const cookie = (value, age) =>
        res.setHeader(
          'Set-Cookie',
          '__Host-campus=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + age,
        )
      if (url === '/api/session') {
        if (reading) return send(200, { role })
        if (method === 'DELETE') {
          sessions.delete(sid)
          cookie('', 0)
          return send(200, { role: 'viewer' })
        }
        if (method !== 'POST') fail(405, 'Unsupported method.')
        limit(req.headers['cf-connecting-ip'] || req.socket.remoteAddress)
        const { key } = await json(req)
        if (typeof key !== 'string' || key.length < 32) fail(401, 'Check your access key.')
        const hashed = digest(key),
          allowed = keys()
        const next = ['editor', 'manager'].find(
          (r) => allowed[r] && timingSafeEqual(hashed, Buffer.from(allowed[r], 'hex')),
        )
        if (!next) fail(401, 'Check your access key.')
        sessions.delete(sid)
        if (sessions.size >= 500) sessions.delete(sessions.keys().next().value)
        const token = randomBytes(32).toString('base64url')
        sessions.set(token, { role: next, digest: allowed[next], expires: Date.now() + ttl * 1000 })
        cookie(token, ttl)
        return send(200, { role: next })
      }
      if (role === 'viewer') fail(403, 'An editing key is required.')
      const id = /^\/api\/photos\/([a-z0-9-]{1,64})$/i.exec(url)?.[1]
      const adding = url === '/api/photos' && method === 'POST'
      if (!id && !adding) fail(404, 'Page not found.')
      if (method === 'DELETE' && role !== 'manager') fail(403, 'Removal requires a manager key.')
      if (reading) {
        const p = (await catalog()).rows.get(id)
        if (!p) fail(404, 'Photo unavailable.')
        return send(200, { title: p.title || '', building: p.building || '' })
      }
      if (!adding && !['DELETE', 'PATCH'].includes(method)) fail(405, 'Unsupported method.')
      if (writing) fail(409, 'Another update is in progress. Try again.')
      writing = true
      try {
        const d = adding ? null : await json(req)
        const current = await catalog(true)
        let photoId = id
        if (adding) photoId = await upload(req, current)
        else {
          const p = current.rows.get(id)
          if (!p || version(p) !== d.version) fail(409, 'Photo changed. Reload before making another edit.')
          if (method === 'PATCH') {
            const updated = edit(p, d)
            await post({ photos: [updated] })
            const confirmed = (await catalog(true)).rows.get(id)
            if (!confirmed || confirmed.changed !== updated.changed) fail(409, 'Another edit arrived. Reload to check.')
          } else {
            if (d.confirm !== id) fail(400, 'Confirm the selected photo.')
            await post({ gone: { photos: [id] } })
            // PGMaps moves both images into its existing removed/ folder. It never overwrites the originals.
            for (const kind of ['pictures', 'files']) {
              try {
                await (await upstream(kind + '/' + id, 'DELETE')).json()
              } catch (e) {
                if (e.status !== 404) fail(502, 'Entry removed. Check recovery files on the private server.')
              }
            }
          }
        }
        const saved = (await catalog(method !== 'PATCH')).rows.get(photoId)
        if (method === 'DELETE' ? saved : !saved) fail(502, 'Could not confirm the library change. Reload to check.')
        return send(200, saved ? project(saved) : { removed: id })
      } finally {
        writing = false
        last = 0
      }
    } catch (e) {
      if (!res.headersSent) send(e.status || 502, { error: e.status ? e.message : 'Library temporarily unavailable.' })
    }
  })
}
if (process.argv[1] === fileURLToPath(import.meta.url)) gateway().listen(8080, '0.0.0.0')
