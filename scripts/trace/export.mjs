#!/usr/bin/env node
/**
 * Exports Trace to a repository of its own: its code, the shared code it reaches, its public files,
 * its guide and the submodules it builds against, with a package.json, configs, README and AGENTS.md
 * of its own. PGMaps stays where it is developed; the export is a one-way snapshot taken whenever you
 * choose.
 *
 *   node scripts/trace/export.mjs --out <dir> [--name <name>] [--commit] [--push <remote>] [--branch <name>] [--allow-dirty]
 *
 * Nothing about the target is written here: `--out`, `--push` and `--branch` (or TRACE_EXPORT_DIR,
 * TRACE_EXPORT_REMOTE and TRACE_EXPORT_BRANCH) name it, and `--name` (TRACE_EXPORT_NAME) names its
 * package and Cloudflare Worker. The writing, the record of what was written and the pruned lockfile
 * are shared with the road designer's export (`scripts/standalone/export.mjs`). Guide:
 * docs/trace.md#standalone-build-and-export.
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
const SCHEMA = 'pgmaps-trace-export-v1'

const options = exportOptions(root, { envPrefix: 'TRACE_EXPORT', defaultName: 'trace' })
const { revision, dirty } = sourceRevision(root, options['allow-dirty'])
const { files, packages, sharedTests, dependencies } = selectFiles(root, manifest, graph, {
  name: 'Trace',
  checkCommand: 'npm run trace:check-boundary',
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
      description: 'Trace, exported from PGMaps.',
      scripts: {
        prepare: 'npm run toolkit:build',
        dev: 'vite --config vite.trace.config.ts',
        build: 'vite build --config vite.trace.config.ts && node standalone/trace/verify-build.mjs',
        preview: 'vite preview --config vite.trace.config.ts',
        typecheck: 'tsc -b',
        deploy: `npm run build && npx --yes wrangler@${CLOUDFLARE.wrangler} deploy`,
        test: 'vitest run',
        'check-boundary': 'node scripts/trace/check-boundary.mjs',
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
  `${JSON.stringify(
    {
      ...rootTsconfig,
      compilerOptions: {
        ...rootTsconfig.compilerOptions,
        // Only the paths whose targets the export carries.
        paths: Object.fromEntries(
          Object.entries(rootTsconfig.compilerOptions.paths).filter(
            ([alias]) => alias.startsWith('@/') || alias.startsWith('@pgmaps/'),
          ),
        ),
      },
      include: ['src', 'standalone/trace/main.tsx'],
    },
    null,
    2,
  )}\n`,
)
const nodeTsconfig = JSON.parse(fs.readFileSync(path.join(root, 'tsconfig.node.json'), 'utf8'))
generated.set(
  'tsconfig.node.json',
  `${JSON.stringify({ ...nodeTsconfig, include: ['vite.trace.config.ts'] }, null, 2)}\n`,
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
// deploys it; so does .github/workflows/build.yml when TRACE_DEPLOY_CLOUDFLARE is "true".
// Build with TRACE_BASE "/" for a Worker: it serves the site from its domain's root.
// Generated by PGMaps' scripts/trace/export.mjs.
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "${options.name}",
  "compatibility_date": "${CLOUDFLARE.compatibilityDate}",
  "assets": {
    "directory": "./standalone/trace/dist",
    // An address the build has no file for opens the page, and the router shows Trace.
    "not_found_handling": "single-page-application"
  }
}
`,
)

generated.set(
  '.github/workflows/build.yml',
  `name: Build

# Builds the standalone Trace and deploys it from main: to Cloudflare when the repository variable
# TRACE_DEPLOY_CLOUDFLARE is "true" (with the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID),
# to GitHub Pages when TRACE_DEPLOY_PAGES is "true". Where it is served comes from repository
# variables, never this file: TRACE_BASE ("/" at a domain's root, "/<repo>/" for a project site) and
# any VITE_TRACE_* value that should differ from standalone/trace/.env.
# Generated by PGMaps' scripts/trace/export.mjs: a change made here is replaced by the next export.
on:
  push:
    branches: [main]
  pull_request:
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
    timeout-minutes: 20
    env:
      TRACE_BASE: \${{ vars.TRACE_BASE || '/' }}
      VITE_TRACE_BACK_URL: \${{ vars.VITE_TRACE_BACK_URL }}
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
          for name in VITE_TRACE_BACK_URL; do
            if [ -z "\${!name}" ]; then unset "$name"; fi
          done
          npm run build
      - name: Deploy to Cloudflare
        if: vars.TRACE_DEPLOY_CLOUDFLARE == 'true' && github.ref == 'refs/heads/main'
        env:
          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
        run: npx --yes wrangler@${CLOUDFLARE.wrangler} deploy
      - uses: actions/upload-pages-artifact@v3
        if: vars.TRACE_DEPLOY_PAGES == 'true' && github.ref == 'refs/heads/main'
        with:
          path: standalone/trace/dist

  deploy:
    needs: build
    if: vars.TRACE_DEPLOY_PAGES == 'true' && github.ref == 'refs/heads/main'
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
  `# Trace: agent instructions

This repository is exported from PGMaps (\`ahzs645/PGMaps\`, \`scripts/trace/export.mjs\`) and is replaced
file by file at each export. Make lasting changes in PGMaps; a change made only here is overwritten.
Files the export does not list in \`${RECORD}\` are this repository's own and are kept. Trace's own code
is \`src/pages/DevTrace.tsx\` and \`src/pages/dev-trace/\`; the rest of \`src/\` is PGMaps' shared code.
These sections are PGMaps' own instructions for the files exported here; paths are the same.

${agentSections(root, AGENT_SECTIONS)}
`,
)

generated.set(
  'README.md',
  `# Trace

Trace, the recycling collection, evidence and reporting demo for São Paulo and Porto Alegre, exported
from [PGMaps](https://github.com/ahzs645/PGMaps) at \`${revision.slice(0, 12)}\`${dirty ? ' (with uncommitted changes)' : ''}.
PGMaps is where it is developed; this repository is a snapshot of it, replaced at each export.
How to present it and what it does: \`docs/trace.md\`.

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

The site is \`standalone/trace/dist/\`. \`npm run dev\` serves it locally. Open \`/?lang=pt&tour=1\` for the
Portuguese walkthrough, \`/?tour=1\` for English and \`/?load=glass\` for a Porto Alegre load.

## Where it is deployed

Nothing about the deployment is written into the code. \`standalone/trace/.env\` holds the defaults;
override them in \`.env.production.local\` beside it, in the build's environment, or as repository
variables for \`.github/workflows/build.yml\`:

| Variable | Default | What it sets |
| --- | --- | --- |
| \`TRACE_BASE\` | \`/\` | The path the site is served from (\`/trace/\` under a subpath) |
| \`VITE_TRACE_BACK_URL\` | empty | Where the header's back arrow goes (a route or https URL), or empty for none |

## Deploying to Cloudflare

The site is static: \`wrangler.jsonc\` deploys \`standalone/trace/dist/\` as a Cloudflare Worker named
\`${options.name}\` with static assets, served from its domain's root (keep \`TRACE_BASE\` at \`/\`).

**From GitHub Actions** (recommended: it checks out the submodules and runs the checks first). In the
repository's settings, add the secrets \`CLOUDFLARE_API_TOKEN\` (a token with *Workers Scripts: Edit*)
and \`CLOUDFLARE_ACCOUNT_ID\`, and the variable \`TRACE_DEPLOY_CLOUDFLARE\` = \`true\`. Every push to \`main\`
then deploys.

**From your computer**, once logged in with \`npx wrangler login\`:

\`\`\`bash
npm run deploy
\`\`\`

Set \`TRACE_DEPLOY_PAGES\` to \`true\` to deploy to GitHub Pages from \`main\` as well.

## Checks

\`npm run check-boundary\`, \`npm run typecheck\` and \`npm test\` run here as in PGMaps. The browser
(Playwright) walkthrough, \`tests/e2e/trace.spec.ts\`, stays in PGMaps.

## Data and brand

The sample operation is fictional. The public atlas uses a GeoSampa snapshot
(\`src/pages/dev-trace/DATA-LICENSE.md\`); the Porto Alegre routes use OpenStreetMap data under ODbL.
The DDC mark and type are subject to \`public/brand/LICENSE.md\`.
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
  lockSubmodules: ['packages/geo-toolkit'],
  sharedTests,
  packageCount: Object.keys(runtime).length,
  message: 'Export Trace from PGMaps',
})
