import { createHash } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import {
  accessFiles,
  accessLists,
  accessProblems,
  formatList,
  noAccess,
  readAccess,
  type AccessRules,
} from '../src/pages/dev-indoor-maps/accessFiles.ts'
import { localReview } from './local-review.ts'

const maxBytes = 1024 * 1024
/** One digest for the four files, in the order of `accessLists`. The page makes the same one. */
const digest = (texts: string[]) => {
  const hash = createHash('sha256')
  for (const text of texts) hash.update(text)
  return hash.digest('hex')
}

/**
 * Saves door times, blocked areas, lifts out of service and hallway links (docs/indoor-maps.md, "Edit access") into
 * this checkout. Only for a browser on this computer, and only ever these four files. The build has no such address.
 */
export function indoorAccessPlugin({
  folder = path.join(process.cwd(), 'src/pages/dev-indoor-maps'),
}: { folder?: string } = {}): Plugin {
  const files = accessLists.map((list) => path.join(folder, accessFiles[list]))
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
      return answer(res, 415, { error: 'Send the rules as JSON.' })
    }
    const chunks: Buffer[] = []
    let size = 0
    // Read to the end even when it is too long. A browser that is still sending would not see the answer.
    for await (const chunk of req) {
      size += chunk.length
      if (size <= maxBytes) chunks.push(chunk)
      else chunks.length = 0
    }
    if (size > maxBytes) return answer(res, 413, { error: 'The rules are over 1 MB.' })
    let body: { hash?: unknown; rules?: unknown } | null
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return answer(res, 400, { error: 'The rules could not be read as JSON.' })
    }
    // From here on nothing waits, so two saves cannot both start from the same files.
    const current = files.map((file) => readFileSync(file, 'utf8'))
    if (body?.hash !== digest(current))
      return answer(res, 409, { error: 'The files have changed since they were opened. Load them again.' })
    let rules: AccessRules
    try {
      rules = { ...noAccess, ...readAccess(body.rules) }
      const [wrong] = accessProblems(rules)
      if (wrong) throw Error(wrong.message)
    } catch (error) {
      return answer(res, 422, { error: error instanceof Error ? error.message : 'The rules could not be read.' })
    }
    // A file whose list is the same as before keeps its own layout.
    const same = (text: string, i: number) => {
      const list = accessLists[i]
      return formatList(list, { ...noAccess, ...readAccess(JSON.parse(text)) }) === formatList(list, rules)
    }
    const texts = current.map((text, i) => (same(text, i) ? text : formatList(accessLists[i], rules)))
    const beside = files.map((file) => path.join(path.dirname(file), '.' + path.basename(file) + '.saving'))
    const changed = files.flatMap((_, i) => (texts[i] === current[i] ? [] : [i]))
    try {
      for (const i of changed) writeFileSync(beside[i], texts[i])
      for (const i of changed) {
        saved.set(files[i], texts[i])
        renameSync(beside[i], files[i])
      }
    } catch (error) {
      for (const i of changed) rmSync(beside[i], { force: true })
      throw error
    }
    answer(res, 200, { hash: digest(texts), rules })
  }

  return {
    name: 'indoor-access-editor',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(server.config.base + '__dev_indoor_access', (req, res) => {
        const asked = ['', '/'].includes((req.url ?? '').split('?')[0]) && localReview(req)
        if (!asked || req.method !== 'PUT' || req.headers['sec-fetch-site'] !== 'same-origin') {
          req.resume()
          res.writeHead(404).end()
          return
        }
        put(req, res).catch((error: Error) => {
          server.config.logger.error('The access rules were not saved. ' + error.message)
          if (res.headersSent || !req.complete) res.destroy()
          else answer(res, 500, { error: 'Not everything was saved. Load the page again to see what was.' })
        })
      })
    },
    // The editor has the new rules already. Loading the page again would close it.
    async handleHotUpdate({ file: changed, read }) {
      const own = saved.get(path.normalize(changed))
      if (own !== undefined && own === (await read())) return []
    },
  }
}
