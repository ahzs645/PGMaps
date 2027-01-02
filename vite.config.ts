import { emptyTile } from './scripts/carrier-worker/emptyTile'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import { webUpdateNotice } from '@plugin-web-update-notification/vite'
import path from 'path'
import fs from 'fs'
import type { IncomingMessage, ServerResponse } from 'http'
import { aqmapApiPlugin } from './src/maps/aqmap/server/aqmapApiPlugin'
import { remediationDevDataPlugin } from './scripts/remediation-dev-data'
import { waterTempDevDataPlugin } from './scripts/water-temp-dev-data'
import { ieaDevDataPlugin } from './scripts/iea-data-centres/devData'
import { sourceRevisions } from './scripts/source-revisions-plugin'
import { copcRangePlugin } from './scripts/lidar/copc-range-plugin'
import { offlinePrecache } from './scripts/offline-precache-plugin'
import { appSiteAssociation } from './scripts/app-site-association-plugin'
import { indoorDirectoryPlugin } from './scripts/indoor-directory-plugin'
import { indoorLogosPlugin } from './scripts/indoor-logos-plugin'
import { indoorMarksPlugin } from './scripts/indoor-marks-plugin'
import { indoorSignsPlugin } from './scripts/indoor-signs-plugin'
import { roadSignArt } from './scripts/road-sign-art-plugin'
import { indoorPathsPlugin } from './scripts/indoor-paths-plugin'
import { indoorPlanPlugin } from './scripts/indoor-plan-plugin'
import { photoImmichPlugin } from './scripts/photo-immich-plugin'
import { libraryPlugin } from './scripts/library-plugin'
import { indoorAccessPlugin } from './scripts/indoor-access-plugin'
import { pinnedVisitor } from './scripts/indoor-maps/visitor.mjs'
import { localReview } from './scripts/local-review'

// The sibling visitor build owns its workers and their same-origin, checksum-verified drawings.
// Without that build, the pinned package that the site publishes is served.
// Never expose a checkout, its public directory, source models or arbitrary paths through Vite.
function indoorVisitorPlugin(): Plugin {
  return {
    name: 'indoor-visitor',
    apply: 'serve',
    configureServer(server) {
      const root = path.resolve(__dirname, process.env.OPENINDOORMAPS_DIR || '../openindoormaps', 'build/campus')
      let pinned: ReturnType<typeof pinnedVisitor>['files'] | undefined
      server.middlewares.use(`${server.config.base}__indoor`, (req, res) => {
        const file = (req.url ?? '').split('?')[0]
        // Optional private reference. Even a LAN-bound dev server cannot serve
        // this packet. Do not add it to the visitor whitelist or the Vite build.
        if (
          file === '/sport-plans.json' ||
          file === '/campus-interiors.json' ||
          file === '/building-details.json' ||
          file === '/floor-review.bin' ||
          file === '/vestibule-review.bin' ||
          file === '/surface-review.bin'
        ) {
          const address = server.httpServer?.address()
          const local = (ip?: string) => ip === '127.0.0.1' || ip === '::1'
          if (
            req.method !== 'GET' ||
            !address ||
            typeof address === 'string' ||
            !local(address.address) ||
            !local(req.socket.remoteAddress) ||
            !/^(?:127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host ?? '') ||
            req.headers['sec-fetch-site'] !== 'same-origin' ||
            req.headers.forwarded ||
            req.headers['x-forwarded-for'] ||
            req.headers['x-forwarded-host']
          ) {
            res.writeHead(404).end()
            return
          }
          res.setHeader('Cache-Control', 'private, no-store')
          res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
          res.setHeader('Content-Type', file.endsWith('.bin') ? 'application/octet-stream' : 'application/json')
          const packet = fs.createReadStream(path.resolve(__dirname, '../UNBC-private' + file))
          packet.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(404).end()))
          packet.on('open', () => packet.pipe(res))
          return
        }
        if (
          !/^\/(?:campus\.js|assets\/(?:(?:scene|route)\.worker-[\w-]+\.js|(?:campus|[1-4B])-[\w-]+\.bin))$/.test(file)
        ) {
          res.writeHead(404).end()
          return
        }
        const head = () => {
          res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
          res.setHeader('Cache-Control', 'no-store')
        }
        if (!fs.existsSync(root)) {
          pinned ??= pinnedVisitor().files
          const bytes = pinned[file.slice(1)]
          if (!bytes) {
            res.writeHead(404).end('Build the OpenIndoorMaps visitor with npm run build:campus.')
            return
          }
          head()
          res.end(bytes)
          return
        }
        const stream = fs.createReadStream(path.join(root, file))
        stream.on('error', () => {
          if (res.headersSent) res.destroy()
          else res.writeHead(404).end('Build the OpenIndoorMaps visitor with npm run build:campus.')
        })
        stream.on('open', () => {
          head()
          stream.pipe(res)
        })
      })
    },
  }
}

// Local review only: restricted EDI caches never enter public/ or the build.
function earlyLearningDevDataPlugin(): Plugin {
  const root = path.resolve(__dirname, 'vendor/bcdatamapper/datascrapers/bc/early-learning/cache/products')
  return {
    name: 'early-learning-local-review',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(server.config.base + '__dev_early_learning', (req, res) => {
        if (!localReview(req)) {
          res.writeHead(404).end()
          return
        }
        res.setHeader('Cache-Control', 'private, no-store')
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        const filename = (req.url ?? '').split('?')[0].replace(/^\//, '')
        if (filename === 'districts.geojson') {
          const districts = fs.createReadStream(
            path.resolve(root, '../../../early-learning-boundaries/output/BCSchoolDistricts/school_districts.geojson'),
          )
          districts.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(404).end()))
          districts.on('open', () => {
            res.setHeader('Content-Type', 'application/geo+json')
            districts.pipe(res)
          })
          return
        }
        if (!/^(latest\.json|releases\/[a-f0-9]{64}\.json|blobs\/[a-f0-9]{64}\.json\.gz)$/.test(filename)) {
          res.statusCode = 404
          res.end('Unknown EDI product')
          return
        }
        const stream = fs.createReadStream(path.join(root, filename))
        stream.on('error', (error: NodeJS.ErrnoException) => {
          if (res.headersSent) return res.destroy()
          if (filename === 'latest.json' && error.code === 'ENOENT') {
            res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
            res.end(JSON.stringify({ referenceOnly: true }))
            return
          }
          res.statusCode = 404
          res.end('Run the local EDI normalizer first.')
        })
        stream.on('open', () => {
          res.setHeader('content-type', 'application/json')
          res.setHeader('cache-control', 'no-store')
          if (filename.endsWith('.gz')) res.setHeader('content-encoding', 'gzip')
          stream.pipe(res)
        })
      })
    },
  }
}

function networkDevDataPlugin(): Plugin {
  const root = path.resolve(__dirname, 'vendor/bcdatamapper/datascrapers/network')
  return {
    name: 'network-dev-data',
    configureServer(server: ViteDevServer) {
      const cache = path.resolve(__dirname, '.vite/pgmaps-network')
      const folder = (provider: string) => (fs.existsSync(path.join(cache, provider)) ? cache : root)
      server.middlewares.use(server.config.base + '__dev_network_data', (req: IncomingMessage, res: ServerResponse) => {
        const rawUrl = req.url ?? '/'
        const relativePath = rawUrl.split('?')[0].replace(/^\/+/, '')
        const provider = relativePath.split('/')[0]
        const allowCache = localReview(req)
        const baseFor = (id: string) => (allowCache ? folder(id) : root)
        if (relativePath === 'catalog.json') {
          const providers = ['bell', 'telus', 'rogers'].filter((id) =>
            fs.existsSync(path.join(baseFor(id), id, 'output/tiles')),
          )
          res
            .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(JSON.stringify(providers))
          return
        }
        if (
          !/^(bell|telus|rogers|crtc-network-availability)\/output\/(?:[\w-]+\/)*[\w-]+\.(?:json|mvt|png|geojson\.gz)$/.test(
            relativePath,
          )
        ) {
          res.writeHead(404).end()
          return
        }
        const filePath = path.join(baseFor(provider), relativePath)
        fs.stat(filePath, (statError, stats) => {
          if (statError || !stats.isFile()) {
            // No coverage outside the capture. Never pass a tile request to the SPA fallback.
            if (filePath.endsWith('.png'))
              res.writeHead(200, { 'Content-Type': 'image/png' }).end(Buffer.from(emptyTile, 'base64'))
            else if (filePath.endsWith('.mvt')) res.writeHead(204).end()
            else if (relativePath === 'crtc-network-availability/output/manifest.json')
              res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"cartovistaResources":[]}')
            else res.writeHead(404).end()
            return
          }
          if (filePath.endsWith('.mvt')) {
            res.setHeader('content-type', 'application/vnd.mapbox-vector-tile')
          } else if (filePath.endsWith('.png')) {
            res.setHeader('content-type', 'image/png')
          } else if (filePath.endsWith('.geojson.gz')) {
            res.setHeader('content-type', 'application/json')
          } else if (filePath.endsWith('.json')) {
            res.setHeader('content-type', 'application/json')
          }
          res.setHeader('cache-control', 'no-store')
          const stream = fs.createReadStream(filePath)
          stream.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(404).end()))
          res.on('close', () => stream.destroy())
          stream.pipe(res)
        })
      })
    },
  }
}

/** Larger files a tool can reach (the terrain toolbox's WebAssembly) are cached on first use instead. */
const OFFLINE_MAX_FILE_BYTES = 6 * 1024 * 1024
/**
 * What every page downloads before it draws: JavaScript and CSS reached statically from index.html.
 * Measured 0.97 MB raw, 0.25 MB gzipped on 18 November 2026; the budget leaves room to grow, not to
 * take in a mapping or PDF library.
 */
const SHELL_BUDGET = { rawBytes: 1.5 * 1024 * 1024, gzipBytes: 420 * 1024 }

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  plugins: [
    react(),
    copcRangePlugin(),
    sourceRevisions(),
    webUpdateNotice({
      versionType: 'git_commit_hash',
      checkInterval: 5 * 60 * 1000,
      checkOnWindowFocus: true,
      checkImmediately: true,
      checkOnLoadFileError: true,
      hiddenDefaultNotification: true,
      logVersion: true,
    }),
    aqmapApiPlugin(),
    networkDevDataPlugin(),
    earlyLearningDevDataPlugin(),
    {
      name: 'nordic-local-review',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use(server.config.base + '__dev_otway', (req, res) => {
          const { origin, host } = req.headers
          const otherSite = origin && origin !== 'http://' + host && origin !== 'https://' + host
          if (req.method !== 'GET' || !localReview(req) || otherSite) return res.writeHead(404).end()
          res.setHeader('Cache-Control', 'private, no-store')
          res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
          res.setHeader('Content-Type', 'application/json')
          // Only the allowlisted fields made by ski:otway-demo. An ordinary checkout has no private file.
          fs.readFile(path.resolve(__dirname, '.vite/pgmaps-ski/otway.json'), (error, data) => {
            if (error && error.code !== 'ENOENT') return res.writeHead(500).end()
            res.end(data ?? 'null')
          })
        })
      },
    },
    indoorVisitorPlugin(),
    indoorDirectoryPlugin(),
    indoorPathsPlugin(),
    libraryPlugin(),
    indoorMarksPlugin(),
    indoorSignsPlugin(),
    roadSignArt(),
    indoorLogosPlugin(),
    photoImmichPlugin(),
    indoorAccessPlugin(),
    indoorPlanPlugin(),
    remediationDevDataPlugin(),
    waterTempDevDataPlugin(),
    ieaDevDataPlugin(),
    // iOS universal links for share links, from src/config/site.json (docs/library-and-sharing.md).
    appSiteAssociation(),
    // The files the service worker keeps for offline use, and the shell's size budget
    // (docs/app-updates-and-caching.md, **Offline tools**). A new offline tool is one group here
    // and one `useOfflineTool` call in its page.
    offlinePrecache({
      groups: [
        {
          id: 'forestry',
          roots: /^DevForestry-/,
        },
        {
          id: 'road-design',
          roots: /^(ForestryRoadWorkspace|DevForestryRoads)-/,
          // Read by address at run time (`scripts/road-design/manifest.mjs`, `PUBLIC`).
          extras: ['workspace-layouts.json', 'brand/', 'interface-previews/'],
        },
        {
          id: 'block-planning',
          roots: /^(BlockPlanningWorkspace|BlockPlanner)-/,
          extras: ['block-planning-layouts.json'],
        },
        {
          id: 'cutblocks',
          roots: /^DevCutblocks-/,
          extras: ['cutblock-layouts.json'],
        },
        {
          id: 'visual-quality',
          roots: /^(ForestryVisualsWorkspace|DevForestryVisuals)-/,
          // Read by address at run time: its workspace layouts and their chooser pictures.
          extras: ['visuals-layouts.json', 'interface-previews/'],
        },
        {
          id: 'library',
          roots: /^Library-/,
        },
        {
          id: 'trips',
          roots: /^(Trips|SharedLink)-/,
        },
        {
          id: 'site-diagram',
          // Both URLs need the router. Only keep the diagram and its own lazy tools offline.
          router: /^DevCorridor-/,
          roots: /^SiteDiagram-/,
        },
      ],
      maxFileBytes: OFFLINE_MAX_FILE_BYTES,
      shellExtras: ['favicon.svg', 'manifest.json'],
      shellBudget: SHELL_BUDGET,
    }),
  ],
  resolve: {
    dedupe: ['react', 'react-dom', 'react-native-web', 'three'],
    alias: [
      { find: /^brandkit\/consumer$/, replacement: path.resolve(__dirname, 'vendor/brandkit/src/engine/consumer.js') },
      { find: /^brandkit\/artwork$/, replacement: path.resolve(__dirname, 'vendor/brandkit/src/engine/artwork.js') },
      { find: /^brandkit\/fonts$/, replacement: path.resolve(__dirname, 'vendor/brandkit/src/fonts/provider.js') },
      { find: /^brandkit\/pack\/host$/, replacement: path.resolve(__dirname, 'vendor/brandkit/src/pack/host.js') },
      // The roulette wheel is compiled from its submodule's source, so its JSX uses this app's React.
      // Its published build bundles React 18's JSX runtime, which crashes under React 19.
      {
        find: /^@firstform\/spinnerwheel$/,
        replacement: path.resolve(__dirname, 'vendor/spinnerwheel/packages/spinner-wheel/src/index.ts'),
      },
      { find: /^@hart-ski-hill$/, replacement: path.resolve(__dirname, 'vendor/hart-ski-hill/src/index.ts') },
      {
        find: /^@hart-ski-hill\/(map|ride)\.css$/,
        replacement: path.resolve(__dirname, 'vendor/hart-ski-hill/src/$1.css'),
      },
      {
        find: /^@hart-ski-hill\/ride$/,
        replacement: path.resolve(__dirname, 'vendor/hart-ski-hill/src/game/rideView.ts'),
      },
      // British Columbia's road signs, for the campus signs (docs/indoor-maps.md, "The signs"). It has no package build.
      { find: /^signforge\/bc$/, replacement: path.resolve(__dirname, 'vendor/signforge/src/embed/bc.js') },
      // The city poster page draws and exports with the toolkit's own studio (docs/city-poster.md).
      {
        find: /^@pgmaps\/poster-studio\/(.*)$/,
        replacement: path.resolve(__dirname, 'packages/geo-toolkit/examples/toolkit-consumer/src/poster/$1'),
      },
      { find: '@', replacement: path.resolve(__dirname, './src') },
      // MapLibre 6 locates its worker at run time in a way Vite cannot follow;
      // the entry sets the worker URL first (see src/lib/maplibre-gl-entry.ts).
      // Exact match only, so `maplibre-gl/dist/...` still reaches the package.
      { find: /^maplibre-gl$/, replacement: path.resolve(__dirname, './src/lib/maplibre-gl-entry.ts') },
    ],
  },
  // Pre-bundle libraries used by lazy imports and workers so a first field calculation, LAZ or PDF
  // import does not reload a plan in the middle of a drawing.
  optimizeDeps: {
    include: [
      // The LiDAR adapter imports this by itself. Left out, a second deck.gl and luma.gl load beside the bundled one.
      '@deck.gl/core',
      'whitebox-wasm',
      'whitebox-wasm/tools',
      'laz-perf',
      'pdfjs-dist',
      'pdf-lib',
      // The first planning overlay runs in a worker after a site may already have been edited.
      '@turf/bbox-clip',
      'jsts/org/locationtech/jts/operation/relate/RelateOp.js',
      'jsts/org/locationtech/jts/algorithm/InteriorPointLine.js',
      'svg2pdf.js',
      // Loaded only on demand (`import()`), so the scan can miss them: found at first use instead, Vite re-bundles
      // every dependency and the open page fails its next dynamic import ("Outdated Optimize Dep", a 504).
      'html2canvas',
      'exceljs',
      'exifr',
      'tesseract.js',
      'h5wasm',
      '@cornerstonejs/codec-openjpeg/decodewasmjs',
      'mediabunny',
      '@openpgp/unbzip2-stream',
      'three',
      'three/addons/controls/OrbitControls.js',
    ],
    // Vite scans every HTML file for imports to pre-bundle. The visual tools
    // trial bench is a separate project with its own packages (EZ-Tree,
    // maplibre-gl-three, Giro3D); scanned from here they fail to resolve and
    // stop the dev server. So do the road view's engines' demo pages
    // (vendor/threejs-*), which PGMaps only ever runs as built workers.
    entries: [
      '**/*.html',
      '!docs/forestry-visual-tools-trial/**',
      '!vendor/brandkit/**',
      '!vendor/spinnerwheel/**',
      '!vendor/threejs-nanites/**',
      '!vendor/threejs-worldgen/**',
      '!vendor/smartimposter-webgpu/**',
      '!vendor/hart-ski-hill/**',
      '!vendor/signforge/**',
    ],
    // Finds its WebAssembly with `new URL('./zstd.wasm', import.meta.url)`, which pre-bundling moves away
    // from the file; served as it is, the address holds in dev, and the build copies the file.
    // The LiDAR adapter goes through copcRangePlugin in dev just as it does in production.
    exclude: ['@bokuweb/zstd-wasm', 'maplibre-gl-lidar'],
  },
  build: {
    rollupOptions: {
      input: { app: 'index.html' },
      output: {
        manualChunks(id) {
          // Keep the LiDAR plugin out of the base map chunk. Both renderers share
          // the same deck.gl and luma.gl runtime when loaded in one tab.
          // MapLibre as text, for a map saved as a web page (`docs/map-html.md`), loads only when one is saved.
          if (id.includes('node_modules/maplibre-gl/') && !id.includes('?raw')) return 'maplibre'
          if (id.includes('node_modules/@turf')) return 'turf'
        },
      },
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    // Prevent static and /@fs/ access from bypassing the local review handlers.
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.vite/pgmaps-network/**',
        '**/.vite/pgmaps-ski/**',
        '**/.vite/carrier-releases/**',
        '**/scripts/carrier-worker/.wrangler/**',
        '**/early-learning/cache/**',
        '**/early-learning-boundaries/cache/**',
      ],
    },
    // Optional local GDAL service; start with python3 scripts/nechako-server/converter.py.
    proxy: {
      '/api/nechako-portal': 'http://127.0.0.1:42175',
      '/api/nechako': 'http://127.0.0.1:42174',
    },
    // Network snapshots contain thousands of static tiles served by middleware.
    watch: { ignored: ['**/vendor/bcdatamapper/datascrapers/network/*/output/**'] },
  },
})
