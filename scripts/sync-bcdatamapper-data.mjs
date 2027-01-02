import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { beginDataBuild, createIncrementalCopier } from './lib/incremental-data.mjs'
import {
  contentMappings,
  publicPathMappings,
  radioMappings,
  optionalPathMappings,
  skippedSourcePaths,
  skippedSourcePrefixes,
  releaseMapping,
} from './lib/bcdatamapper-mappings.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const vendorRoot = join(root, 'vendor', 'bcdatamapper')
// National scrapers live in their own submodule; same snapshot ownership rules.
const canadaVendorRoot = join(root, 'vendor', 'canadadatamapper')
const target = join(root, 'public', 'data')
if (process.argv.includes('--road-radio')) {
  for (const [source, dest] of radioMappings) {
    mkdirSync(dirname(join(target, dest)), { recursive: true })
    cpSync(join(vendorRoot, source), join(target, dest))
  }
  process.exit(0)
}
const clean = process.argv.includes('--clean')
const copier = createIncrementalCopier(root)
const includeRestrictedEarlyLearning = process.env.PGMAPS_INCLUDE_RESTRICTED_EARLY_LEARNING === '1'

// Folders src/config/data-hosts.json serves from another host are fetched
// from there (src/lib/dataHosts.ts), so they stay out of public/data and the
// Pages build. VITE_DATA_HOSTS_LOCAL=1 copies them anyway, matching the app,
// which then reads them locally. src/lib/dataHosts.test.ts validates the file.
const remoteDataFolders =
  process.env.VITE_DATA_HOSTS_LOCAL === '1'
    ? []
    : JSON.parse(readFileSync(join(root, 'src', 'config', 'data-hosts.json'), 'utf8')).hosts.flatMap(
        (host) => host.folders,
      )
const isRemoteDataPath = (targetPath) => {
  const path = targetPath
    .split(/[\\/]+/)
    .filter((part) => part && part !== '.')
    .join('/')
  return remoteDataFolders.some((folder) => path === folder || path.startsWith(`${folder}/`))
}

const appOwnedDataPaths = [
  'projects',
  // Built from Statistics Canada's CIMD table by scripts/build-cimd-snapshot.mjs.
  'cimd',
  // Versioned forDRAT reference data owned by the forestry browser tool.
  'forest-drought',
  // Pinned published study tables and story assets, not scraper snapshots.
  'bec-representation',
  // Upstream illustrative Castor database and attribution, owned by the browser model.
  'forestry-castor',
  'forestry-shrubs',
  'forestry-units',
  // Public Nechako metadata captured for the app-owned dev showcase.
  'nechako-showcase',
  // The two prepared comparison squares for /dev/sentinel-lab (scripts/sentinel-lab/build.py).
  'sentinel-lab',
  // Story documents committed here. The Prague story is not one: it is served
  // from its own repository (vendor/pgmaps-story-prague).
  'story-documents/native-example',
  'story-documents/bc-rule-of-road',
  'story-documents/unbc',
  // User-supplied Flatten SF graph and hillshade, owned by this dev page.
  'flatten-sf',
  'flatten-pg',
  // App-owned USGS repeat surveys for /dev/lidar/change.
  'lidar/plumas',
  // One-hectare returns of the same surveys for /dev/lidar/walk (scripts/lidar/plumas_walk.py).
  'lidar/walk',
  // Stable demo/AQMap fallback snapshots owned by PGMaps.
  'smoke',
  // The trip planner's road network and highway cameras (docs/trip-planner.md).
  'trip-planner',
  // Brazil's power day: a dated snapshot packed by scripts/brazil-infrastructure/build.mjs (docs/brazil-infrastructure.md).
  'brazil-infrastructure',
  // BC magnetic and gravity grids (docs/geophysics-rasters.md).
  'geophysics',
  // Access to services and the order of cycle links, by scripts/city-access/build.ts (docs/city-access.md).
  'city-access',
  // Sites for secure bike parking, by scripts/bike-parking/build.ts (docs/bike-parking.md).
  'bike-parking',
  // Slope and width of each sidewalk, by scripts/sidewalks/build.ts (docs/sidewalks.md).
  'sidewalks',
  // Trees in two LiDAR surveys, by scripts/trees/build.ts (docs/tree-change.md).
  'trees',
]

// App-owned data is not published by a scraper host, so a remote folder that
// covers any of it would send the app to a file that host never has.
for (const path of appOwnedDataPaths) {
  if (isRemoteDataPath(path)) {
    console.error(
      `[data] src/config/data-hosts.json sends app-owned public/data/${path} to another host; list a narrower folder`,
    )
    process.exit(1)
  }
}

const pathMappings = [...publicPathMappings]
const canadaPathMappings = [['datascrapers/ised/cell-sites/output', 'canada/cell-sites']]

const restrictedEarlyLearningMappings = [
  [
    'datascrapers/bc/early-learning-boundaries/cache/help_neighbourhoods.geojson',
    'boundaries/BCHELP/help_neighbourhoods.geojson',
  ],
  ['datascrapers/bc/early-learning-boundaries/cache/mcfd_regions.geojson', 'boundaries/BCMCFD/mcfd_regions.geojson'],
  [
    'datascrapers/bc/early-learning-boundaries/cache/mcfd_service_delivery_areas.geojson',
    'boundaries/BCMCFD/mcfd_service_delivery_areas.geojson',
  ],
  [
    'datascrapers/bc/early-learning-boundaries/cache/mcfd_local_service_areas.geojson',
    'boundaries/BCMCFD/mcfd_local_service_areas.geojson',
  ],
  [
    'datascrapers/bc/early-learning-boundaries/cache/dashboard_mcfd_local_service_areas.geojson',
    'boundaries/BCMCFD/dashboard_historical_mcfd_local_service_areas.geojson',
  ],
  [
    'datascrapers/bc/early-learning-boundaries/cache/dashboard_mcfd_local_service_areas.geojson.gz',
    'boundaries/BCMCFD/dashboard_historical_mcfd_local_service_areas.geojson.gz',
  ],
  [
    'datascrapers/bc/early-learning-boundaries/cache/dashboard_mcfd_service_delivery_areas.geojson',
    'boundaries/BCMCFD/dashboard_historical_mcfd_service_delivery_areas.geojson',
  ],
  [
    'datascrapers/bc/early-learning-boundaries/cache/dashboard_mcfd_service_delivery_areas.geojson.gz',
    'boundaries/BCMCFD/dashboard_historical_mcfd_service_delivery_areas.geojson.gz',
  ],
  [
    'datascrapers/bc/early-learning-boundaries/cache/dashboard_mcfd_regions.geojson',
    'boundaries/BCMCFD/dashboard_historical_mcfd_regions.geojson',
  ],
  [
    'datascrapers/bc/early-learning-boundaries/cache/dashboard_mcfd_regions.geojson.gz',
    'boundaries/BCMCFD/dashboard_historical_mcfd_regions.geojson.gz',
  ],
  [
    'datascrapers/bc/early-learning-boundaries/cache/dashboard_mcfd_boundary_index.json',
    'boundaries/BCMCFD/index.json',
  ],
]

if (includeRestrictedEarlyLearning) {
  pathMappings.push(...restrictedEarlyLearningMappings)
}

// The folders bcdatamapper publishes on its own Pages site are mapped once,
// in its pages/site.json. They are copied only when VITE_DATA_HOSTS_LOCAL=1
// keeps every folder local; otherwise isRemoteDataPath skips them.
const pagesSiteModule = join(vendorRoot, 'pages', 'site.mjs')
if (!existsSync(pagesSiteModule)) {
  console.error(`[data] Missing ${relative(root, pagesSiteModule)}; update the bcdatamapper submodule`)
  process.exit(1)
}
const { readSite } = await import(pathToFileURL(pagesSiteModule).href)
pathMappings.push(...readSite(vendorRoot).mappings)

// Story documents kept in repositories of their own, each serving them on its
// own Pages site through the same pages/site.mjs interface. Also copied only
// when VITE_DATA_HOSTS_LOCAL=1.
const storyVendorRoots = [join(root, 'vendor', 'pgmaps-story-prague')]
const storyPathMappings = []
for (const storyRoot of storyVendorRoots) {
  const siteModule = join(storyRoot, 'pages', 'site.mjs')
  if (!existsSync(siteModule)) {
    console.error(
      `[data] Missing ${relative(root, siteModule)}; run git submodule update --init ${relative(root, storyRoot)}`,
    )
    process.exit(1)
  }
  const { readSite: readStorySite } = await import(pathToFileURL(siteModule).href)
  for (const [source, destination] of readStorySite(storyRoot).mappings) {
    storyPathMappings.push([source, destination, storyRoot])
  }
}

if (process.env.PGMAPS_SKIP_VENDOR_DATA_SYNC === '1') {
  console.log('[data] skipped bcdatamapper data sync')
  process.exit(0)
}

let cleanPreserveRoot = null
const preservedCleanPaths = []

if (clean && existsSync(target)) {
  cleanPreserveRoot = mkdtempSync(join(tmpdir(), 'pgmaps-data-preserve-'))
  for (const preservePath of appOwnedDataPaths) {
    const source = join(target, preservePath)
    if (!existsSync(source)) continue
    const destination = join(cleanPreserveRoot, preservePath)
    mkdirSync(dirname(destination), { recursive: true })
    cpSync(source, destination, { recursive: true, force: true })
    preservedCleanPaths.push(preservePath)
  }
  rmSync(target, { recursive: true, force: true })
}

function restorePreservedCleanPaths() {
  if (!cleanPreserveRoot) return
  for (const preservePath of preservedCleanPaths) {
    const source = join(cleanPreserveRoot, preservePath)
    const destination = join(target, preservePath)
    mkdirSync(dirname(destination), { recursive: true })
    cpSync(source, destination, { recursive: true, force: true })
  }
  rmSync(cleanPreserveRoot, { recursive: true, force: true })
}

function copyPath(sourceRelative, targetRelative, sourceRoot = vendorRoot) {
  const source = join(sourceRoot, sourceRelative)
  const destination = join(target, targetRelative)

  if (!existsSync(source)) {
    console.error(`[data] Missing ${relative(root, source)}`)
    process.exit(1)
  }

  if (isRemoteDataPath(targetRelative)) return
  mkdirSync(dirname(destination), { recursive: true })
  copier.copy(source, destination, (sourcePath) => {
    const relativeSource = relative(sourceRoot, sourcePath)
    return (
      !skippedSourcePaths.has(relativeSource) &&
      !skippedSourcePrefixes.some((prefix) => relativeSource.startsWith(prefix)) &&
      !isRemoteDataPath(join(targetRelative, relative(source, sourcePath)))
    )
  })
}

function copyContents(sourceRelative, targetRelative) {
  const source = join(vendorRoot, sourceRelative)
  const destination = join(target, targetRelative)

  if (!existsSync(source)) {
    console.error(`[data] Missing ${relative(root, source)}`)
    process.exit(1)
  }

  mkdirSync(destination, { recursive: true })
  for (const entry of readdirSync(source)) {
    copyPath(join(sourceRelative, entry), join(targetRelative, entry))
  }
}

for (const [sourceRelative, targetRelative] of contentMappings) {
  copyContents(sourceRelative, targetRelative)
}

for (const [sourceRelative, targetRelative] of pathMappings) {
  copyPath(sourceRelative, targetRelative)
}

for (const [sourceRelative, targetRelative] of optionalPathMappings) {
  if (!existsSync(join(vendorRoot, sourceRelative))) {
    console.warn(`[data] Skipping optional ${sourceRelative}`)
    continue
  }
  copyPath(sourceRelative, targetRelative)
}

for (const [sourceRelative, targetRelative] of canadaPathMappings) {
  copyPath(sourceRelative, targetRelative, canadaVendorRoot)
}

for (const [sourceRelative, targetRelative, storyRoot] of storyPathMappings) {
  copyPath(sourceRelative, targetRelative, storyRoot)
}

// The compact tracked release is authoritative for the development fallback.
// Copy it after the optional ignored working output so a stale local build
// cannot replace latest.json during PGMaps assembly.
copyPath(...releaseMapping)

const copyCounts = copier.complete()

// A folder that moved to another host since the last sync leaves its old copy
// behind unless the run used --clean.
for (const folder of remoteDataFolders) {
  if (existsSync(join(target, folder))) {
    rmSync(join(target, folder), { recursive: true, force: true })
    console.log(`[data] removed public/data/${folder}: served from another host (src/config/data-hosts.json)`)
  }
}
console.log(`[data] copied ${copyCounts.copied} files; reused ${copyCounts.skipped} unchanged files`)

if (!includeRestrictedEarlyLearning) {
  for (const [, targetRelative] of restrictedEarlyLearningMappings) {
    rmSync(join(target, targetRelative), { force: true })
  }
  for (const restrictedDirectory of ['boundaries/BCHELP', 'boundaries/BCMCFD']) {
    const directory = join(target, restrictedDirectory)
    if (existsSync(directory) && readdirSync(directory).length === 0) {
      rmSync(directory, { recursive: true, force: true })
    }
  }
}

// Environmental Reporting map geometry now lives once in the shared boundary
// namespace. Remove the former deploy paths when assembling without --clean.
for (const stalePath of [
  'bc/environmental-reporting/grizzly_bear_population_units_2018.geojson',
  'bc/environmental-reporting/aquatic_invasive_species_by_edu.geojson',
  'bc/environmental-reporting/regional_district_environmental_indicators.geojson',
  'boundaries/StatCan/bc_census_divisions_environmental_indicators.geojson',
]) {
  rmSync(join(target, stalePath), { force: true })
}

const staleAqmapExperimentPaths = [
  'modelled-pm25-example.geojson.gz',
  'modelled-pm25-example.grid.json.gz',
  'modelled-pm25-wms-stitch-vector.geojson.gz',
  'modelled-pm25-vector-tiles',
]
for (const stalePath of staleAqmapExperimentPaths) {
  rmSync(join(target, 'aqmap', stalePath), { recursive: true, force: true })
}

const staleOpenLitterMapPaths = [
  'open_litter_map_pg.geojson',
  'open_litter_map_pg_hex.geojson',
  'open_litter_map_pg_hex.geojson.gz',
]
for (const stalePath of staleOpenLitterMapPaths) {
  rmSync(join(target, 'open-litter-map', stalePath), { recursive: true, force: true })
}

// The tile archive is a build input, not a second deployment copy of the tiles.
const pm25RasterArchive = join(vendorRoot, 'datascrapers/eccc/output/modelled-pm25-raster-tiles.tar.gz')
const pm25RasterTiles = join(target, 'aqmap', 'modelled-pm25-raster-tiles')
if (existsSync(pm25RasterArchive)) {
  const tilesBuild = beginDataBuild(root, 'pm25-tiles', [pm25RasterArchive], [pm25RasterTiles], clean)
  if (tilesBuild.needsBuild) {
    rmSync(pm25RasterTiles, { recursive: true, force: true })
    mkdirSync(pm25RasterTiles, { recursive: true })
    execFileSync('tar', ['-xzf', pm25RasterArchive, '-C', pm25RasterTiles], { stdio: 'inherit' })
    tilesBuild.complete()
  }
}
for (const staleInput of ['aqmap/modelled-pm25-raster-tiles.tar.gz']) rmSync(join(target, staleInput), { force: true })
restorePreservedCleanPaths()

console.log(`[data] assembled bcdatamapper scraper outputs -> ${relative(root, target)}`)
