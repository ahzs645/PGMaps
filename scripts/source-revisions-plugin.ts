import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { contentRevision, revisionPath, revisionSources } from '../src/lib/mapApps/sourceRevisions'

export function sourceRevisions(): Plugin {
  let root: string
  function manifest() {
    const revisions: Record<string, string> = {}
    for (const path of revisionSources) {
      const file = join(root, path)
      if (existsSync(file)) revisions[path] = contentRevision(readFileSync(file, 'utf8'))
    }
    return JSON.stringify(revisions)
  }
  return {
    name: 'pgmaps-source-revisions',
    configResolved(config) {
      root = config.publicDir
    },
    configureServer(server) {
      server.middlewares.use(revisionPath, (_request, response) => {
        response.setHeader('Content-Type', 'application/json')
        response.end(manifest())
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: revisionPath.slice(1), source: manifest() })
    },
  }
}
