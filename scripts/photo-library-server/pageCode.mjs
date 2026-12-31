/** The page's own code for a command: TypeScript, with the page's short names for its folders, which Node cannot read by itself. */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const REPOSITORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** What a file exports, named from the root of the repository: `/src/lib/…`. */
export async function pageCode(file) {
  const server = await createServer({
    root: REPOSITORY,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    resolve: {
      alias: {
        '@pgmaps/geo-toolkit': path.join(REPOSITORY, 'packages/geo-toolkit/src'),
        '@': path.join(REPOSITORY, 'src'),
      },
    },
  })
  try {
    return await server.ssrLoadModule(file)
  } finally {
    await server.close()
  }
}
