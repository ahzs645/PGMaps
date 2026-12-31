import path from 'node:path'
import { loadEnv, type Plugin } from 'vite'
import { localReview } from './local-review.ts'
import { immichDoor, PREFIX, refuse } from './photo-library-server/server.mjs'

/**
 * The way to an Immich that a photo server has (`docs/photo-library-server.md`), for the page as it runs on one's own
 * computer: `IMMICH_URL` in `.env.local` names it, and `IMMICH_NOTES` a file that says what its photos show. Only a
 * browser on this computer gets it, and it asks for the person's own key there too. The build has no such address.
 */
export function photoImmichPlugin(): Plugin {
  return {
    name: 'photo-immich',
    apply: 'serve',
    configureServer(server) {
      const { IMMICH_URL: address, IMMICH_NOTES } = loadEnv(
        server.config.mode,
        server.config.envDir || process.cwd(),
        'IMMICH_',
      )
      if (!address) return
      const door = immichDoor({ address, notes: IMMICH_NOTES && path.resolve(IMMICH_NOTES) })
      server.middlewares.use(`${PREFIX}-/immich`, (req, res) => {
        if (!localReview(req)) return void res.writeHead(404).end()
        const url = new URL(req.url ?? '/', 'http://here')
        door(req, res, url.pathname.split('/').filter(Boolean), url.searchParams).catch((error: unknown) =>
          refuse(req, res, error),
        )
      })
    },
  }
}
