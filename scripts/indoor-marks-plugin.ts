import { createHash } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import type { Plugin } from 'vite'
import { formatMarks, readMarks, type CampusMark } from '../src/pages/dev-indoor-maps/campusMarks.ts'
import { localReview } from './local-review.ts'

const maxBytes = 1024 * 1024
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')

/**
 * Saves the places from the campus editor (docs/indoor-maps.md, "Edit the places") into this checkout.
 * Only for a browser on this computer, and only ever this file. The build has no such address.
 * Every place is checked again here, and the unit tests check the file.
 */
export function indoorMarksPlugin({
  file = path.join(process.cwd(), 'src/pages/dev-indoor-maps/campus-marks.json'),
}: { file?: string } = {}): Plugin {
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
      return answer(res, 415, { error: 'Send the places as JSON.' })
    }
    const chunks: Buffer[] = []
    let size = 0
    // Read to the end even when it is too long. A browser that is still sending would not see the answer.
    for await (const chunk of req) {
      size += chunk.length
      if (size <= maxBytes) chunks.push(chunk)
      else chunks.length = 0
    }
    if (size > maxBytes) return answer(res, 413, { error: 'The places are over 1 MB.' })
    let body: { hash?: unknown; marks?: unknown } | null
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return answer(res, 400, { error: 'The places could not be read as JSON.' })
    }
    // From here on nothing waits, so two saves cannot both start from the same file.
    const current = readFileSync(file, 'utf8')
    if (body?.hash !== sha256(current))
      return answer(res, 409, { error: 'campus-marks.json has changed since it was opened. Load it again.' })
    let marks: CampusMark[]
    try {
      marks = readMarks({ format: 'campus-marks', version: 1, marks: body.marks })
    } catch (error) {
      return answer(res, 422, { error: (error as Error).message })
    }
    const text = formatMarks(marks)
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
    answer(res, 200, { hash: sha256(text), marks })
  }

  return {
    name: 'indoor-marks-editor',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(server.config.base + '__dev_indoor_marks', (req, res) => {
        const asked = ['', '/'].includes((req.url ?? '').split('?')[0]) && localReview(req)
        if (!asked || req.method !== 'PUT' || req.headers['sec-fetch-site'] !== 'same-origin') {
          req.resume()
          res.writeHead(404).end()
          return
        }
        put(req, res).catch((error: Error) => {
          server.config.logger.error('The campus places were not saved. ' + error.message)
          if (res.headersSent || !req.complete) res.destroy()
          else answer(res, 500, { error: 'The places were not saved. The file is as it was.' })
        })
      })
    },
    // The editor has the new places already. Loading the page again would close it.
    async handleHotUpdate({ file: changed, read }) {
      if (saved !== undefined && path.normalize(changed) === file && saved === (await read())) return []
    },
  }
}
