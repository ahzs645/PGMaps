// Writes `/.well-known/apple-app-site-association` into the build and serves it in development,
// from src/config/site.json (src/lib/share/appLinks.ts). GitHub Pages publishes the dot-folder from
// the Pages artifact as is (no Jekyll), and serves the extension-less file as
// application/octet-stream, which iOS accepts (docs/library-and-sharing.md, Universal links).
import type { Plugin } from 'vite'
import { APP_SITE_ASSOCIATION_PATH, appleAppSiteAssociation } from '../src/lib/share/appLinks'

export function appSiteAssociation(): Plugin {
  const body = () => JSON.stringify(appleAppSiteAssociation(), null, 2) + '\n'
  return {
    name: 'pgmaps-app-site-association',
    configureServer(server) {
      server.middlewares.use('/' + APP_SITE_ASSOCIATION_PATH, (_req, res) => {
        res.setHeader('Content-Type', 'application/json')
        res.end(body())
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: APP_SITE_ASSOCIATION_PATH, source: body() })
    },
  }
}
