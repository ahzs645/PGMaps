import { createHash } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import { localReview } from './local-review.ts'

const maxBytes = 1024 * 1024
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

/** One file of the project that a page edits: a list, which the page sends whole. */
export interface EditedList<T> {
  /** The plugin's own name. */
  name: string
  /** Where the page sends it, such as `__dev_indoor_marks`. */
  address: string
  file: string
  /** What the list is called in what the page sends, and in a message. */
  list: string
  words: string
  /** Checks every item again, and throws at the first that is wrong. */
  read: (items: unknown) => T[]
  format: (items: T[]) => string
}
/**
 * Saves a list from a page of the campus into this checkout. Only for a browser on this computer, and only ever this
 * file. The build has no such address.
 */
export function editedListPlugin<T>({ name, address, file, list, words, read, format }: EditedList<T>): Plugin {
  let saved: string | undefined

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
      return answer(res, 415, { error: `Send the ${words} as JSON.` })
    }
    const chunks: Buffer[] = []
    let size = 0
    // Read to the end even when it is too long. A browser that is still sending would not see the answer.
    for await (const chunk of req) {
      size += chunk.length
      if (size <= maxBytes) chunks.push(chunk)
      else chunks.length = 0
    }
    if (size > maxBytes) return answer(res, 413, { error: `The ${words} are over 1 MB.` })
    let body: Record<string, unknown> | null
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return answer(res, 400, { error: `The ${words} could not be read as JSON.` })
    }
    // From here on nothing waits, so two saves cannot both start from the same file.
    const current = readFileSync(file, 'utf8')
    if (body?.hash !== sha256(current))
      return answer(res, 409, { error: `${path.basename(file)} has changed since it was opened. Load it again.` })
    let items: T[]
    try {
      items = read(body[list])
    } catch (error) {
      return answer(res, 422, { error: (error as Error).message })
    }
    const text = format(items)
    const beside = path.join(path.dirname(file), '.' + path.basename(file) + '.saving')
    try {
      writeFileSync(beside, text)
      saved = text
      renameSync(beside, file)
    } catch (error) {
      saved = undefined
      rmSync(beside, { force: true })
      throw error
    }
    answer(res, 200, { hash: sha256(text), [list]: items })
  }

  return {
    name,
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(server.config.base + address, (req, res) => {
        const asked = ['', '/'].includes((req.url ?? '').split('?')[0]) && localReview(req)
        if (!asked || req.method !== 'PUT' || req.headers['sec-fetch-site'] !== 'same-origin') {
          req.resume()
          res.writeHead(404).end()
          return
        }
        put(req, res).catch((error: Error) => {
          server.config.logger.error(`The campus ${words} were not saved. ${error.message}`)
          if (res.headersSent || !req.complete) res.destroy()
          else answer(res, 500, { error: `The ${words} were not saved. The file is as it was.` })
        })
      })
    },
    // The page has the new list already. Loading the page again would close it.
    async handleHotUpdate({ file: changed, read: text }) {
      if (saved !== undefined && path.normalize(changed) === file && saved === (await text())) return []
    },
  }
}
