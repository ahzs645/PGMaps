#!/usr/bin/env node
/**
 * Exports the forestry road designer to a repository of its own: its code, the shared code it
 * reaches, its public files, guides, the cable optimizer's source and the submodules it builds
 * against, with a package.json, configs, README and AGENTS.md of its own. PGMaps stays where it is
 * developed; the export is a one-way snapshot taken whenever you choose.
 *
 *   node scripts/road-design/export.mjs --out <dir> [--name <name>] [--commit] [--push <remote>] [--branch <name>] [--allow-dirty]
 *
 * Nothing about the target is written here: `--out`, `--push` and `--branch` (or
 * ROAD_DESIGN_EXPORT_DIR, ROAD_DESIGN_EXPORT_REMOTE and ROAD_DESIGN_EXPORT_BRANCH) name it, and
 * `--name` (ROAD_DESIGN_EXPORT_NAME) names its package and Cloudflare Worker. The target
 * is a git working tree (one is initialised when the folder is new or empty). Files the export wrote
 * last time are listed in its EXPORTED-FROM.json: those it no longer produces are deleted, and any
 * other file in the target (your own workflow, a local .env) is left alone. Its package-lock.json is
 * PGMaps' lockfile pruned to the exported packages (`--no-lock` skips it), so it installs the versions
 * PGMaps tested. Guide:
 * docs/forestry-road-design/standalone-build.md.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as manifest from './manifest.mjs'
import * as graph from './graph.mjs'
import {
  RECORD,
  agentSections,
  exportOptions,
  packageVersions,
  selectFiles,
  sourceRevision,
  submodulePins,
  writeExport,
} from '../standalone/export.mjs'

const { AGENT_SECTIONS, CLOUDFLARE, PACKAGE_SCRIPTS, SUBMODULES } = manifest
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SCHEMA = 'pgmaps-road-design-export-v1'

const options = exportOptions(root, { envPrefix: 'ROAD_DESIGN_EXPORT', defaultName: 'forestry-road-design' })

// --- What PGMaps is at ---------------------------------------------------------------------------

const { revision, dirty } = sourceRevision(root, options['allow-dirty'])

// --- Which files go ------------------------------------------------------------------------------

const { files, packages, sharedTests, dependencies } = selectFiles(root, manifest, graph, {
  name: 'The road designer',
  checkCommand: 'npm run road-design:check-boundary',
})

// --- What is generated ---------------------------------------------------------------------------

const rootPackage = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const { runtime, development } = packageVersions(root, packages, dependencies, manifest)

const generated = new Map()
generated.set(
  'package.json',
  `${JSON.stringify(
    {
      name: options.name,
      version: rootPackage.version,
      private: true,
      type: 'module',
      description: 'The forestry road designer, exported from PGMaps.',
      scripts: {
        prepare:
          'npm run toolkit:build && node scripts/ensure-tourkit.mjs && node scripts/ensure-document-kit.mjs && npm run legalkit:build',
        dev: 'vite --config vite.road-design.config.ts',
        build:
          'vite build --config vite.road-design.config.ts && node standalone/forestry-road-design/verify-build.mjs',
        preview: 'vite preview --config vite.road-design.config.ts',
        typecheck: 'tsc -b',
        deploy: `npm run build && npx --yes wrangler@${CLOUDFLARE.wrangler} deploy`,
        test: 'vitest run',
        'check-boundary': 'node scripts/road-design/check-boundary.mjs',
        ...Object.fromEntries(PACKAGE_SCRIPTS.map((name) => [name, rootPackage.scripts[name]])),
      },
      engines: rootPackage.engines,
      workspaces: ['packages/geo-toolkit'],
      dependencies: { '@pgmaps/geo-toolkit': 'file:packages/geo-toolkit', ...runtime },
      devDependencies: development,
      overrides: rootPackage.overrides,
    },
    null,
    2,
  )}\n`,
)

const rootTsconfig = JSON.parse(fs.readFileSync(path.join(root, 'tsconfig.json'), 'utf8'))
generated.set(
  'tsconfig.json',
  `${JSON.stringify({ ...rootTsconfig, include: ['src', 'standalone/forestry-road-design/main.tsx'] }, null, 2)}\n`,
)
const nodeTsconfig = JSON.parse(fs.readFileSync(path.join(root, 'tsconfig.node.json'), 'utf8'))
generated.set(
  'tsconfig.node.json',
  `${JSON.stringify({ ...nodeTsconfig, include: ['vite.road-design.config.ts'] }, null, 2)}\n`,
)
files.delete('tsconfig.node.json')

generated.set(
  'vitest.config.ts',
  `import path from 'node:path'
import { defineConfig } from 'vitest/config'

// As PGMaps' vitest.config.ts, for the exported files only.
export default defineConfig({
  resolve: {
    alias: {
      'brandkit/consumer': path.resolve(__dirname, 'vendor/brandkit/src/engine/consumer.js'),
      'brandkit/artwork': path.resolve(__dirname, 'vendor/brandkit/src/engine/artwork.js'),
      'brandkit/fonts': path.resolve(__dirname, 'vendor/brandkit/src/fonts/provider.js'),
      'brandkit/pack/host': path.resolve(__dirname, 'vendor/brandkit/src/pack/host.js'),
      '@': path.resolve(__dirname, 'src'),
      '@pgmaps/geo-toolkit': path.resolve(__dirname, 'packages/geo-toolkit/src'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['src/lib/testing/reactAct.setup.ts'],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/*.test.mjs'],
  },
})
`,
)

generated.set(
  '.gitignore',
  `node_modules
dist
.env.local
.env.*.local
*.tsbuildinfo
`,
)

const { pins, gitmodules } = submodulePins(root, SUBMODULES)
generated.set('.gitmodules', gitmodules)

generated.set(
  'wrangler.jsonc',
  `// Cloudflare Workers static assets: the built site, no server code. \`npm run deploy\` builds and
// deploys it; so does .github/workflows/build.yml when ROAD_DESIGN_DEPLOY_CLOUDFLARE is "true".
// Build with ROAD_DESIGN_BASE "/" for a Worker: it serves the site from its domain's root.
// Generated by PGMaps' scripts/road-design/export.mjs.
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "${options.name}",
  "compatibility_date": "${CLOUDFLARE.compatibilityDate}",
  "assets": {
    "directory": "./standalone/forestry-road-design/dist",
    // An address the build has no file for (/help/sketch-road) opens the page, and the router shows it.
    "not_found_handling": "single-page-application"
  }
}
`,
)

generated.set(
  '.github/workflows/build.yml',
  `name: Build

# Builds the standalone road designer and deploys it from main: to Cloudflare when the repository
# variable ROAD_DESIGN_DEPLOY_CLOUDFLARE is "true" (with the secrets CLOUDFLARE_API_TOKEN and
# CLOUDFLARE_ACCOUNT_ID), to GitHub Pages when ROAD_DESIGN_DEPLOY_PAGES is "true". Where it is served
# comes from repository variables, never this
# file: ROAD_DESIGN_BASE ("/" at a domain's root, "/<repo>/" for a project site) and any
# VITE_ROAD_DESIGN_* or VITE_DATA_HOSTS value that should differ from standalone/forestry-road-design/.env.
# Generated by PGMaps' scripts/road-design/export.mjs: a change made here is replaced by the next export.
on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: build-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    env:
      ROAD_DESIGN_BASE: \${{ vars.ROAD_DESIGN_BASE || '/' }}
      VITE_ROAD_DESIGN_PATH: \${{ vars.VITE_ROAD_DESIGN_PATH }}
      VITE_ROAD_DESIGN_GALLERY_URL: \${{ vars.VITE_ROAD_DESIGN_GALLERY_URL }}
      VITE_ROAD_DESIGN_LIDAR_MIRROR: \${{ vars.VITE_ROAD_DESIGN_LIDAR_MIRROR }}
      VITE_ROAD_DESIGN_WAYBACK_TIMELINE: \${{ vars.VITE_ROAD_DESIGN_WAYBACK_TIMELINE }}
      VITE_DATA_HOSTS: \${{ vars.VITE_DATA_HOSTS }}
    steps:
      - uses: actions/checkout@v4
        with:
          submodules: recursive
      - uses: actions/setup-node@v4
        with:
          node-version-file: '.nvmrc'
          cache: npm
      - run: npm ci --ignore-scripts
      - run: npm run prepare
      - run: npm run check-boundary
      - run: npx tsc -b
      - run: npx vitest run
      - name: Build
        # A repository variable left unset arrives empty, and an empty value would replace .env's default.
        run: |
          for name in VITE_ROAD_DESIGN_PATH VITE_ROAD_DESIGN_GALLERY_URL VITE_ROAD_DESIGN_LIDAR_MIRROR VITE_ROAD_DESIGN_WAYBACK_TIMELINE VITE_DATA_HOSTS; do
            if [ -z "\${!name}" ]; then unset "$name"; fi
          done
          npm run build
      - name: Deploy to Cloudflare
        if: vars.ROAD_DESIGN_DEPLOY_CLOUDFLARE == 'true' && github.ref == 'refs/heads/main'
        env:
          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: npx --yes wrangler@${CLOUDFLARE.wrangler} deploy
      - uses: actions/upload-pages-artifact@v3
        if: vars.ROAD_DESIGN_DEPLOY_PAGES == 'true'
        with:
          path: standalone/forestry-road-design/dist

  deploy:
    needs: build
    if: vars.ROAD_DESIGN_DEPLOY_PAGES == 'true' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-24.04
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
`,
)

generated.set(
  'AGENTS.md',
  `# Forestry road designer: agent instructions

This repository is exported from PGMaps (\`ahzs645/PGMaps\`, \`scripts/road-design/export.mjs\`) and is
replaced file by file at each export. Make lasting changes in PGMaps; a change made only here is
overwritten. Files the export does not list in \`${RECORD}\` are this repository's own and are kept.
These sections are PGMaps' own instructions for the files exported here; paths are the same.

${agentSections(root, AGENT_SECTIONS)}
`,
)

generated.set(
  'README.md',
  `# Forestry road designer

The forestry road designer and its help, exported from
[PGMaps](https://github.com/ahzs645/PGMaps) at \`${revision.slice(0, 12)}\`${dirty ? ' (with uncommitted changes)' : ''}.
PGMaps is where it is developed; this repository is a snapshot of it, replaced at each export.

## Build

\`\`\`bash
git submodule update --init --recursive
\`\`\`

\`\`\`bash
npm ci
\`\`\`

\`\`\`bash
npm run build
\`\`\`

The site is \`standalone/forestry-road-design/dist/\`. \`npm run dev\` serves it locally.

## Where it is deployed

Nothing about the deployment is written into the code. \`standalone/forestry-road-design/.env\`
holds the defaults; override them in \`.env.production.local\` beside it, in the build's environment,
or as repository variables for \`.github/workflows/build.yml\`:

| Variable | Default | What it sets |
| --- | --- | --- |
| \`ROAD_DESIGN_BASE\` | \`/\` | The path the site is served from (\`/road-design/\` under a subpath) |
| \`VITE_ROAD_DESIGN_PATH\` | \`/\` | The designer's route below that path; the help is at \`help\` |
| \`VITE_ROAD_DESIGN_GALLERY_URL\` | PGMaps' gallery | *Symbol gallery*'s link, or empty for none |
| \`VITE_ROAD_DESIGN_LIDAR_MIRROR\` | PGMaps' copy | Where the LiDAR sample terrain is read when the site has none |
| \`VITE_ROAD_DESIGN_WAYBACK_TIMELINE\` | \`true\` | \`false\` hides the plan's Esri Wayback imagery timeline |
| \`VITE_DATA_HOSTS\` | PGMaps' data | Hosts for the data folders the designer reads |

## Deploying to Cloudflare

The site is static: \`wrangler.jsonc\` deploys \`standalone/forestry-road-design/dist/\` as a Cloudflare
Worker named \`${options.name}\` with static assets, served from its domain's root (keep
\`ROAD_DESIGN_BASE\` at \`/\`). Any address the build has no file for opens the page, so links such as
\`/help/sketch-road\` work.

**From GitHub Actions** (recommended: it checks out the submodules and runs the checks first). In the
repository's settings, add the secrets \`CLOUDFLARE_API_TOKEN\` (a token with *Workers Scripts: Edit*)
and \`CLOUDFLARE_ACCOUNT_ID\`, and the variable \`ROAD_DESIGN_DEPLOY_CLOUDFLARE\` = \`true\`. Every push to
\`main\` then deploys.

**From your computer**, once logged in with \`npx wrangler login\`:

\`\`\`bash
npm run deploy
\`\`\`

**From Cloudflare's dashboard** (Workers & Pages → Create → Import a repository): build command
\`npm run build\`, deploy command \`npx wrangler deploy\`. The build needs the submodules
(\`packages/geo-toolkit\`, \`vendor/brandkit\`, \`vendor/legalkit\` and \`vendor/document-kit\`); if the dashboard build cannot find them, use
GitHub Actions instead. Set the variables above under the Worker's build variables to change them.

Set \`ROAD_DESIGN_DEPLOY_PAGES\` to \`true\` to deploy to GitHub Pages from \`main\` as well.

## Checks

\`npm run check-boundary\`, \`npm run typecheck\` and \`npm test\` run here as in PGMaps. Browser
(Playwright) suites stay in PGMaps.

Full guide: \`docs/forestry-road-design/standalone-build.md\`.
`,
)

// --- Writing ---------------------------------------------------------------------------------------

writeExport({
  root,
  options,
  schema: SCHEMA,
  source: { revision, dirty },
  files,
  generated,
  pins,
  lockSubmodules: ['packages/geo-toolkit', 'vendor/legalkit', 'vendor/document-kit'],
  sharedTests,
  packageCount: Object.keys(runtime).length,
  message: 'Export the road designer from PGMaps',
})
