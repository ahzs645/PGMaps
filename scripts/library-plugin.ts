import type { Plugin } from 'vite'
import { localReview } from './local-review.ts'

/** Answers for `scripts/library-worker` while developing. The build has no such address. */
export function libraryPlugin(): Plugin {
  let kept: { until: number; answer: Promise<unknown> } | undefined
  return {
    name: 'library-study-rooms',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(server.config.base + '__dev_library', (req, res) => {
        if (!localReview(req) || req.method !== 'GET') {
          res.writeHead(404).end()
          return
        }
        if (!kept || kept.until < Date.now()) {
          const answer = import('./library-worker/worker.mjs').then(({ askLibrary }) => askLibrary())
          kept = { until: Date.now() + 300_000, answer }
          // Ask again soon after a failure, but not at once.
          answer.catch(() => (kept = { until: Date.now() + 15_000, answer }))
        }
        kept.answer.then(
          (times) =>
            res
              .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
              .end(JSON.stringify(times)),
          (error: Error) => {
            server.config.logger.warn('The library’s times were not read. ' + error.message)
            res.writeHead(502, { 'Content-Type': 'application/json' }).end('{}')
          },
        )
      })
    },
  }
}
