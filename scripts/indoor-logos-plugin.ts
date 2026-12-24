import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import {
  listsText,
  logoProblems,
  readDraft,
  savedLists,
  savedPictures,
  type LogoDraft,
} from '../src/pages/dev-indoor-maps/logoDraft.ts'
import { pictureTypes, readRecords } from '../src/pages/dev-indoor-maps/logoSizes.ts'
import { localReview } from './local-review.ts'

const maxBytes = 16 * 1024 * 1024
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

/**
 * Saves the logos from the campus editor (docs/indoor-maps.md, "Edit the logos") into this checkout.
 * Only for a browser on this computer, and only ever into the folder of logos. The build has no such address.
 * Every picture is checked again here: an SVG from elsewhere may hold a program.
 */
export function indoorLogosPlugin({
  folder = path.join(process.cwd(), 'src/pages/dev-indoor-maps/logos'),
}: { folder?: string } = {}): Plugin {
  /** When each file was written or removed here. */
  const saved = new Map<string, number>()

  function answer(res: ServerResponse, status: number, body: unknown) {
    res
      .writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
      })
      .end(JSON.stringify(body))
  }

  async function put(req: IncomingMessage, res: ServerResponse) {
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) {
      req.resume()
      return answer(res, 415, { error: 'Send the logos as JSON.' })
    }
    const chunks: Buffer[] = []
    let size = 0
    // Read to the end even when it is too long. A browser that is still sending would not see the answer.
    for await (const chunk of req) {
      size += chunk.length
      if (size <= maxBytes) chunks.push(chunk)
      else chunks.length = 0
    }
    if (size > maxBytes) return answer(res, 413, { error: 'The logos are over 16 MB.' })
    let body: { hash?: unknown; draft?: unknown } | null
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return answer(res, 400, { error: 'The logos could not be read as JSON.' })
    }
    // From here on nothing waits, so two saves cannot both start from the same files.
    const [records, sources] = ['sizes.json', 'sources.json'].map((name) => path.join(folder, name))
    const now = { records: readFileSync(records, 'utf8'), sources: readFileSync(sources, 'utf8') }
    if (body?.hash !== sha256(listsText(now.records, now.sources)))
      return answer(res, 409, { error: 'The logos have changed since they were opened. Load them again.' })
    let draft: LogoDraft
    try {
      draft = readDraft(body.draft)
      const [wrong] = logoProblems(draft)
      if (wrong) throw Error(wrong.name + ': ' + wrong.message)
    } catch (error) {
      return answer(res, 422, { error: (error as Error).message })
    }
    const lists = savedLists({ records: readRecords(JSON.parse(now.records)), sources: JSON.parse(now.sources) }, draft)
    const write = (file: string, data: string | Buffer) => {
      const beside = path.join(folder, '.' + path.basename(file) + '.saving')
      try {
        writeFileSync(beside, data)
        saved.set(path.normalize(file), Date.now())
        renameSync(beside, file)
      } catch (error) {
        rmSync(beside, { force: true })
        throw error
      }
    }
    // The pictures first: a list never names one that is not there.
    for (const [name, picture] of savedPictures(draft)) {
      if (picture)
        write(
          path.join(folder, name + '.' + picture.type),
          picture.type === 'svg' ? picture.data : Buffer.from(picture.data, 'base64'),
        )
      for (const type of pictureTypes) {
        const old = path.join(folder, name + '.' + type)
        if (type === picture?.type || !existsSync(old)) continue
        saved.set(path.normalize(old), Date.now())
        rmSync(old)
      }
    }
    write(records, lists.records)
    write(sources, lists.sources)
    answer(res, 200, { hash: sha256(listsText(lists.records, lists.sources)) })
  }

  return {
    name: 'indoor-logos-editor',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(server.config.base + '__dev_indoor_logos', (req, res) => {
        const asked = ['', '/'].includes((req.url ?? '').split('?')[0]) && localReview(req)
        if (!asked || req.method !== 'PUT' || req.headers['sec-fetch-site'] !== 'same-origin') {
          req.resume()
          res.writeHead(404).end()
          return
        }
        put(req, res).catch((error: Error) => {
          server.config.logger.error('The campus logos were not saved. ' + error.message)
          if (res.headersSent || !req.complete) res.destroy()
          else answer(res, 500, { error: 'The logos were not all saved. Try again.' })
        })
      })
    },
    // The editor shows the new pictures already. Loading the page again would close it. A new or a removed picture also
    // changes the list of logos, so this comes after the part of Vite that follows it.
    hotUpdate: {
      order: 'post',
      handler({ file }) {
        if (Date.now() - (saved.get(path.normalize(file)) ?? 0) < 5000) return []
      },
    },
  }
}
