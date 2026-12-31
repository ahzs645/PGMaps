import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Plugin } from 'vite'
import { localReview } from '../local-review'

// Bootstrap a missing local snapshot only on first opening this project. Other
// PGMaps pages and production builds do not need Python or these external hosts.
export function ieaDevDataPlugin(): Plugin {
  const hubs = 'data/projects/iea-data-centres/hubs.json.gz'
  return {
    name: 'iea-local-snapshot',
    config(config, { command }) {
      const bundled = existsSync(path.resolve(config.root ?? '.', config.publicDir || 'public', hubs))
      return { define: { 'import.meta.env.IEA_PICK_LOCAL_FILES': JSON.stringify(command === 'build' && !bundled) } }
    },
    configureServer(server) {
      const { base, root, publicDir } = server.config
      const file = path.join(publicDir, hubs)
      let pending: Promise<unknown> | undefined
      server.middlewares.use(async (req, res, next) => {
        if (req.method !== 'GET' || req.url?.split('?')[0] !== base + hubs || existsSync(file) || !localReview(req))
          return next()
        pending ??= promisify(execFile)('python3', ['scripts/iea-data-centres/refresh.py', '--snapshot-only'], {
          cwd: root,
          timeout: 180_000,
        }).finally(() => {
          pending = undefined
        })
        try {
          await pending
          next()
        } catch (error) {
          server.config.logger.error(String(error))
          res.statusCode = 503
          res.end('IEA snapshot unavailable. Run npm run projects:iea to retry.')
        }
      })
    },
  }
}
