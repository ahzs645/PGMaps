/**
 * What PGMaps keeps in this browser, as a catalogue (docs/app-updates-and-caching.md,
 * **Managing what is kept**).
 *
 * Every Cache Storage cache and IndexedDB database the app opens is listed here once, with what it
 * holds and whether it is a person's work or something fetched or derived that can be thrown away.
 * The storage dialog reads only this list, and `siteStorage.test.ts` fails when the source opens a
 * cache or database that is not on it: a store nobody can see is a store nobody can clear.
 *
 * Free of DOM and network access; `browserStorage.ts` measures and clears.
 */

/** `work` is a person's own and is never cleared from here; `download` is fetched or derived. */
export type StoreRole = 'work' | 'download'

export interface StoreEntry {
  id: string
  label: string
  /** What it holds, in a line. */
  detail: string
  role: StoreRole
  /** For `download`: what clearing costs. For `work`: where it is managed. */
  note: string
  /** Cache Storage caches, by exact name. */
  caches?: readonly string[]
  /** IndexedDB databases; `stores` narrows an entry to some object stores of a shared database. */
  databases?: ReadonlyArray<{ name: string; stores?: readonly string[] }>
  /** The page where a person manages this work. */
  href?: string
}

const VISUALS_DATABASE = 'pgmaps.forestry-assessment-tools.v1'

export const STORE_CATALOGUE: readonly StoreEntry[] = [
  {
    id: 'app-files',
    label: 'App files',
    detail: 'The pages you have opened and the tools kept for offline use.',
    role: 'download',
    note: 'Fetched again the next time you are online. Until then nothing opens offline.',
    caches: ['pgmaps-shell-v3'],
  },
  {
    id: 'map-data',
    label: 'Map data',
    detail: 'Data files the maps have loaded.',
    role: 'download',
    note: 'Loaded again as you open each map.',
    caches: ['pgmaps-data-v1'],
  },
  {
    id: 'map-tiles',
    label: 'Map tiles',
    detail: 'Terrain and basemap tiles you have viewed.',
    role: 'download',
    note: 'Fetched again as you view each area. Until then those areas do not draw offline.',
    caches: ['pgmaps-tiles-v1', 'pgmaps-terrarium-png-v1', 'geo-toolkit-terrarium-png-v1'],
  },
  {
    id: 'osm-squares',
    label: 'Transit lines and places near by',
    detail: 'OpenStreetMap data that came with a trip’s zip, or that you fetched for an area.',
    role: 'download',
    note: 'Open the trip’s zip again to have its cities back, or fetch an area again from its map.',
    caches: ['pgmaps-osm-v1'],
  },
  {
    id: 'depth-models',
    label: 'Photo depth models',
    detail: 'Depth models downloaded for matching your own photos.',
    role: 'download',
    note: 'Downloaded again (27 to 105 MB) the next time a photo asks for one.',
    caches: ['pgmaps-photo-depth-v1'],
  },
  {
    id: 'depth-estimates',
    label: 'Photo depth estimates',
    detail: 'The depth worked out for each of your photos.',
    role: 'download',
    note: 'Worked out again when a photo needs it. Your photos and cameras are kept.',
    databases: [{ name: VISUALS_DATABASE, stores: ['photoDepth'] }],
  },
  {
    id: 'inventory-copies',
    label: 'Inventory copies',
    detail: 'Dated copies of what visual quality read from the BC inventories, kept only while that option is on.',
    role: 'download',
    note: 'Kept again as each is read online. Until then a read that fails offline is an error.',
    caches: ['pgmaps-inventory-copies-v1'],
  },
  {
    // docs/offline-packs.md, The web: tiles under their own addresses in the cache, one record per pack.
    id: 'offline-packs',
    label: 'Offline map packs',
    detail: 'Elevation tiles and dated forecasts kept for the areas you downloaded.',
    role: 'download',
    note: 'Downloaded again from each area’s page. Until then those areas have no terrain offline.',
    caches: ['pgmaps-packs-v1'],
    databases: [{ name: 'pgmaps-packs-v1', stores: ['packs'] }],
  },
  {
    id: 'site-diagrams',
    label: 'Site diagrams',
    detail: 'Your saved diagrams, imported objects and styles.',
    role: 'work',
    note: 'Manage saved work under Project and Styles in Site diagram.',
    databases: [{ name: 'pgmaps-site-diagrams-v1' }],
    href: '/dev/site-diagram',
  },
  {
    id: 'urban-studio',
    label: 'Urban studio',
    detail: 'Your saved studies and the recovery copies of unsaved edits.',
    role: 'work',
    note: 'Open or remove a save in Urban studio under Project files.',
    databases: [{ name: 'pgmaps-urban-studio-v1' }],
    href: '/dev/urban',
  },
  {
    id: 'design-lab',
    label: 'Design Lab',
    detail: 'Your maps, stories, styles and uploaded images.',
    role: 'work',
    note: 'Open a copy in Design Lab under Files → Recent designs.',
    databases: [{ name: 'PGMapsDesignLab' }],
    href: '/dev/design',
  },
  {
    id: 'mini-apps',
    label: 'Mini maps',
    detail: 'Map packages you opened from a ZIP file or link.',
    role: 'work',
    note: 'Remove individual copies under Mini maps.',
    databases: [{ name: 'pgmaps-mini-apps-v1' }],
    href: '/mini-maps',
  },
  {
    id: 'road-projects',
    label: 'Road projects',
    detail: 'Every project in the road designer, with its terrain.',
    role: 'work',
    note: 'Delete a project in the road designer, under Projects.',
    databases: [{ name: 'pgmaps-forestry-roads-v1' }],
    href: '/dev/forestry/road-design',
  },
  {
    id: 'road-terrain-files',
    label: 'RoadEng terrain files',
    detail: 'The original terrain file of each project opened from RoadEng.',
    role: 'work',
    note: 'Removed with the last project that names it.',
    databases: [{ name: 'pgmaps-forestry-roads-files-v1' }],
    href: '/dev/forestry/road-design',
  },
  {
    id: 'road-own-dems',
    label: 'Your own terrain files',
    detail:
      'Bare-earth GeoTIFFs too large to read whole, kept so the road designer can read the next piece when a road runs past the one read.',
    role: 'work',
    note: 'Removed with the last project that names it. A project opens without it; only reading further needs the file again.',
    databases: [{ name: 'pgmaps-forestry-roads-dems-v1' }],
    href: '/dev/forestry/road-design',
  },
  {
    id: 'ground-files',
    label: 'LiDAR added to the block maps',
    detail: 'Bare-earth GeoTIFFs added under Basemap, drawn as contours, slope and shading.',
    role: 'work',
    note: 'Remove one under Basemap, Add LiDAR.',
    databases: [{ name: 'pgmaps-ground-files-v1' }],
    href: '/dev/forestry/cutblock-editor',
  },
  {
    id: 'drillholes',
    label: 'Drillhole data package',
    detail: 'The package you opened in the BC drillhole explorer.',
    role: 'work',
    note: 'Remove it in the explorer. Keep the zip to open it again.',
    databases: [{ name: 'pgmaps-drillholes-v1' }],
    href: '/dev/drillholes',
  },
  {
    id: 'road-radio',
    label: 'Road radio planning geometry',
    detail: 'Imported road and zone candidates for the road radio atlas.',
    role: 'work',
    note: 'Reopen your local GeoJSON pack to restore these layers. Field notes are stored separately.',
    databases: [{ name: 'pgmaps-road-radio-v1' }],
    href: '/dev/forestry/road-radio',
  },
  {
    id: 'deep-wells',
    label: 'Deep oil and gas wells',
    detail: 'Formation tops read from the regulator’s file you opened in the BC drillhole explorer.',
    role: 'work',
    note: 'Open drill_csv.zip again to bring them back.',
    databases: [{ name: 'pgmaps-deep-wells-v1' }],
    href: '/dev/drillholes',
  },
  {
    id: 'visual-quality',
    label: 'Visual quality',
    detail:
      'The scene, the workspace, your field photos, the open site’s saved pictures and figures, and the previous site, kept to reopen.',
    role: 'work',
    note: 'Remove a photo in its own window; save the project file under Save & export. The previous site is replaced at the next switch of site, and the open site’s copy with it.',
    databases: [
      { name: VISUALS_DATABASE, stores: ['documents', 'scenes', 'attachments', 'ownPhotos', 'previousSites'] },
    ],
    href: '/dev/forestry/visual-quality',
  },
  {
    id: 'block-plans',
    label: 'Block planning',
    detail: 'Forestry projects with their baselines, blocks, schedules, reviews, saved checks and road copies.',
    role: 'work',
    note: 'Use Manage on the Forestry page to download a project or remove it from this browser.',
    databases: [{ name: 'pgmaps-block-planning' }],
    href: '/dev/forestry',
  },
  {
    id: 'legal-reviews',
    label: 'Legal review',
    detail: 'The review open in the legal review tool: its cases, their shapes and the answers given.',
    role: 'work',
    note: 'Start a new review in the legal review tool; save the review file under Save & export first to keep it.',
    databases: [{ name: 'pgmaps-legal-review' }],
    href: '/dev/forestry/legal-review',
  },
  {
    id: 'acknowledgement-files',
    label: 'Consultation areas file',
    detail: 'The consultation-area grid you added to the acknowledgment builder. It is never uploaded.',
    role: 'work',
    note: 'Remove it in the acknowledgment builder, under Sources.',
    databases: [{ name: 'pgmaps-acknowledgement-v1' }],
    href: '/dev/acknowledgement',
  },
  {
    id: 'campus-photos',
    label: 'Campus photos',
    detail:
      'The photos you matched to the campus model, with their cameras and paired points. They are never uploaded.',
    role: 'work',
    note: 'Remove them under Campus photos.',
    databases: [{ name: 'pgmaps-campus-photos-v1' }],
    href: '/dev/indoor-maps?view=photo',
  },
  {
    id: 'campus-photo-library',
    label: 'Campus photo map',
    detail: 'Your campus photos with where each was taken, which way it looks and your notes. They are never uploaded.',
    role: 'work',
    note: 'Save the library from the photo map. Remove photos there.',
    databases: [{ name: 'pgmaps-campus-photo-library-v1' }],
    href: '/dev/indoor-maps?view=photos',
  },
  {
    id: 'legal-packs',
    label: 'Installed rule packs',
    detail: 'Rule pack releases you installed in the legal rules workbench. The built-in releases are not stored.',
    role: 'work',
    note: 'Kept so saved plans and assessments that name these releases open again.',
    databases: [{ name: 'pgmaps-legal-pack-library-v1' }],
    href: '/dev/legal-rules',
  },
  {
    id: 'branding',
    label: 'Logo and details',
    detail: 'Your logo and the details printed on sheets and reports.',
    role: 'work',
    note: 'Change them under Branding or Your details.',
    databases: [{ name: 'pgmaps-branding' }],
  },
  {
    id: 'castor',
    label: 'Castor scenarios',
    detail: 'Scenarios kept by the Castor tool.',
    role: 'work',
    note: 'Managed in the Castor tool.',
    databases: [{ name: 'pgmaps-forestry-castor-v1' }],
    href: '/dev/forestry/castor',
  },
  {
    id: 'nechako',
    label: 'Nechako workbench',
    detail: 'Files imported into the Nechako local workbench.',
    role: 'work',
    note: 'Managed in the workbench, which has its own storage panel.',
    databases: [{ name: 'pgmaps.nechako.local-workbench.v1' }],
    href: '/dev/nechako/portal?panel=files',
  },
  {
    id: 'poster-routes',
    label: 'City poster routes',
    detail: 'Routes you imported, planned or recorded for a poster.',
    role: 'work',
    note: 'Remove a route in City poster, under Pin and routes.',
    databases: [{ name: 'geo-toolkit-poster-studio' }],
    href: '/dev/poster',
  },
  {
    id: 'illustrated-map-themes',
    label: 'Illustrated map themes',
    detail: 'Map theme ZIPs you imported, including their fonts and settings.',
    role: 'work',
    note: 'Manage imported themes in Illustrated map.',
    databases: [{ name: 'pgmaps.illustrated-map-themes.v1' }],
    href: '/dev/illustrated-map',
  },
  {
    id: 'illustrated-map-packages',
    label: 'Illustrated map packages',
    detail: 'Whole maps you imported to open in Illustrated map.',
    role: 'work',
    note: 'Remove a package in Illustrated map, under Map packages.',
    databases: [{ name: 'pgmaps.illustrated-map-packages.v1' }],
    href: '/dev/illustrated-map?view=packages',
  },
  {
    id: 'index-lab',
    label: 'Labs datasets',
    detail: 'Datasets you added in the Labs.',
    role: 'work',
    note: 'Managed in the Labs.',
    databases: [{ name: 'pgmaps-index-lab' }],
    href: '/labs',
  },
  {
    id: 'library',
    label: 'Library',
    detail: 'Routes, tracks, areas, waypoints and notes you saved, with your folders and lists.',
    role: 'work',
    note: 'Rename, move or delete items in the Library.',
    databases: [{ name: 'pgmaps-library-v1' }],
    href: '/library',
  },
  {
    id: 'trips',
    label: 'Trips',
    detail: 'Trip plans and street maps saved for offline use with trips and library trails.',
    role: 'work',
    note: 'Change or remove a trip on the Trips page.',
    databases: [{ name: 'pgmaps-trips-v1' }],
    href: '/trips',
  },
  {
    id: 'trip-options',
    label: 'Trip options',
    detail: 'Trips being decided, with your choices and notes, and the packages they were opened from.',
    role: 'work',
    note: 'Export a trip’s package before removing it on the Trip options page.',
    databases: [{ name: 'pgmaps-trip-options-v1' }],
    href: '/dev/trip-options',
  },
]

/** Bookkeeping, never listed: the service worker's own state and the inventory-copies switch. */
export const INTERNAL_CACHES: readonly string[] = ['pgmaps-offline-state-v1', 'pgmaps-inventory-option-v1']

/** Every cache and database name the catalogue knows. */
export function cataloguedNames(catalogue: readonly StoreEntry[] = STORE_CATALOGUE) {
  const caches = new Set<string>(INTERNAL_CACHES)
  const databases = new Set<string>()
  for (const entry of catalogue) {
    for (const name of entry.caches ?? []) caches.add(name)
    for (const database of entry.databases ?? []) databases.add(database.name)
  }
  return { caches, databases }
}

/**
 * The names present in the browser that the catalogue does not list: a library's own cache, or a
 * store from an older release. Shown as "Other", so nothing kept is invisible.
 */
export function uncatalogued(
  present: { caches: readonly string[]; databases: readonly string[] },
  catalogue: readonly StoreEntry[] = STORE_CATALOGUE,
) {
  const known = cataloguedNames(catalogue)
  return {
    caches: present.caches.filter((name) => !known.caches.has(name)).sort(),
    databases: present.databases.filter((name) => !known.databases.has(name)).sort(),
  }
}

const PRIMITIVE_BYTES = { number: 8, boolean: 4, bigint: 8 } as const
/** Past this many values a record is stopped and the rest is not counted: a size, not an audit. */
export const APPROXIMATE_VALUE_LIMIT = 400_000

/**
 * About how many bytes a stored value takes. IndexedDB reports no sizes, so this walks the value:
 * binary data by its length, text at two bytes a character, a long list of numbers by its length
 * times eight without visiting each. Good to a few percent for terrain grids and photos, which is
 * where the bytes are.
 */
export function approximateBytes(value: unknown, limit = APPROXIMATE_VALUE_LIMIT): number {
  let visited = 0
  const seen = new Set<object>()
  const walk = (item: unknown): number => {
    if (item === null || item === undefined) return 0
    if (typeof item === 'string') return item.length * 2
    if (typeof item === 'number' || typeof item === 'boolean' || typeof item === 'bigint')
      return PRIMITIVE_BYTES[typeof item as keyof typeof PRIMITIVE_BYTES]
    if (typeof item !== 'object') return 0
    if (typeof Blob !== 'undefined' && item instanceof Blob) return item.size
    if (item instanceof ArrayBuffer) return item.byteLength
    if (ArrayBuffer.isView(item)) return item.byteLength
    if (item instanceof Date) return 8
    if (seen.has(item) || ++visited > limit) return 0
    seen.add(item)
    if (Array.isArray(item)) {
      // A grid stored as plain numbers: its length says its size.
      if (item.length > 64 && item.slice(0, 16).every((entry) => typeof entry === 'number')) return item.length * 8
      let bytes = 0
      for (const entry of item) bytes += walk(entry)
      return bytes
    }
    if (item instanceof Map) {
      let bytes = 0
      for (const [key, entry] of item) bytes += walk(key) + walk(entry)
      return bytes
    }
    if (item instanceof Set) {
      let bytes = 0
      for (const entry of item) bytes += walk(entry)
      return bytes
    }
    let bytes = 0
    for (const key of Object.keys(item)) bytes += key.length * 2 + walk((item as Record<string, unknown>)[key])
    return bytes
  }
  return walk(value)
}

/** The share of the browser's allowance in use, 0 to 1; null when the browser does not say. */
export function usageShare(usage: number | undefined, quota: number | undefined): number | null {
  if (!Number.isFinite(usage) || !Number.isFinite(quota) || !quota || quota <= 0) return null
  return Math.min(1, Math.max(0, usage! / quota))
}

/** Above this share the service worker gives up tiles and data files to make room for work. */
export const STORAGE_PRESSURE_SHARE = 0.8
