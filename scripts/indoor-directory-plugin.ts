import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import {
  formatReviewed,
  problems,
  rebuildDirectory,
  serialize,
  type DirectoryPacket,
  type Problem,
  type Reviewed,
} from './indoor-maps/directory/build.mjs'
import { localReview } from './local-review.ts'

const maxBytes = 1024 * 1024
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

type Options = {
  /** organizations.json, which people edit. */
  reviewed?: string
  /** campus-directory.json, which the page reads. */
  packet?: string
  /** The folder of logos a group can name. */
  logos?: string
}

/**
 * Saves the campus directory's editor (docs/indoor-maps.md, "Offices and people") into this checkout.
 * Only for a browser on this computer, and only ever these two files. The build has no such address.
 */
export function indoorDirectoryPlugin(options: Options = {}): Plugin {
  const page = path.join(process.cwd(), 'src/pages/dev-indoor-maps')
  const {
    reviewed: reviewedFile = path.join(process.cwd(), 'scripts/indoor-maps/directory/organizations.json'),
    packet: packetFile = path.join(page, 'campus-directory.json'),
    logos = path.join(page, 'logos'),
  } = options
  /** What the editor last wrote, by file. */
  const saved = new Map<string, string>()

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
      return answer(res, 415, { error: 'Send the directory as JSON.' })
    }
    const chunks: Buffer[] = []
    let size = 0
    // Read to the end even when it is too long. A browser that is still sending would not see the answer.
    for await (const chunk of req) {
      size += chunk.length
      if (size <= maxBytes) chunks.push(chunk)
      else chunks.length = 0
    }
    if (size > maxBytes) return answer(res, 413, { error: 'The directory is over 1 MB.' })
    let body: { hash?: unknown; reviewed?: unknown } | null
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return answer(res, 400, { error: 'The directory could not be read as JSON.' })
    }
    // From here on nothing waits, so two saves cannot both start from the same file.
    const current = readFileSync(reviewedFile)
    if (body?.hash !== sha256(current))
      return answer(res, 409, { error: 'organizations.json has changed since it was opened. Load it again.' })
    // A "-mark" or a "-map" is a small form of the logo beside it.
    const named = readdirSync(logos).flatMap((file) => /^(.+)(?<!-mark|-map)\.(?:svg|webp|png)$/.exec(file)?.[1] ?? [])
    const refuse = (found: Problem[]) => answer(res, 422, { problems: found })
    const wrong = problems(body.reviewed, { logos: named })
    if (wrong.length) return refuse(wrong)
    const reviewed = body.reviewed as Reviewed
    const packet = rebuildDirectory({
      packet: JSON.parse(readFileSync(packetFile, 'utf8')) as DirectoryPacket,
      base: JSON.parse(current.toString('utf8')) as Reviewed,
      reviewed,
    })
    // Again with the directory it makes, which knows the groups and rooms that UNBC's pages give.
    const unknown = problems(reviewed, { logos: named, packet })
    if (unknown.length) return refuse(unknown)
    const text = formatReviewed(reviewed)
    writeBoth([reviewedFile, text], [packetFile, serialize(packet)], current)
    answer(res, 200, { hash: sha256(text), packet })
  }

  /** Both files or neither. Each is written beside its place and moved there whole. */
  function writeBoth(first: [string, string], second: [string, string], was: Buffer) {
    const beside = (file: string) => path.join(path.dirname(file), '.' + path.basename(file) + '.saving')
    const move = (file: string, text: string | Buffer) => {
      writeFileSync(beside(file), text)
      renameSync(beside(file), file)
    }
    try {
      writeFileSync(beside(second[0]), second[1])
      saved.set(...first).set(...second)
      move(...first)
      try {
        renameSync(beside(second[0]), second[0])
      } catch (error) {
        move(first[0], was)
        throw error
      }
    } catch (error) {
      for (const [file] of [first, second]) {
        saved.delete(file)
        rmSync(beside(file), { force: true })
      }
      throw error
    }
  }

  return {
    name: 'indoor-directory-editor',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(server.config.base + '__dev_indoor_directory', (req, res) => {
        const asked = ['', '/'].includes((req.url ?? '').split('?')[0]) && localReview(req)
        if (asked && req.method === 'GET') {
          try {
            const bytes = readFileSync(reviewedFile)
            answer(res, 200, { hash: sha256(bytes), reviewed: JSON.parse(bytes.toString('utf8')) })
          } catch {
            answer(res, 500, { error: 'organizations.json could not be read.' })
          }
          return
        }
        if (!asked || req.method !== 'PUT' || req.headers['sec-fetch-site'] !== 'same-origin') {
          req.resume()
          res.writeHead(404).end()
          return
        }
        put(req, res).catch((error: Error) => {
          server.config.logger.error('The campus directory was not saved. ' + error.message)
          if (res.headersSent || !req.complete) res.destroy()
          else answer(res, 500, { error: 'The directory was not saved. Both files are as they were.' })
        })
      })
    },
    // The editor has the new directory already. Loading the page again would close it.
    async handleHotUpdate({ file, read }) {
      const text = saved.get(path.normalize(file))
      if (text !== undefined && text === (await read())) return []
    },
  }
}
