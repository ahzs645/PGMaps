import { miniMapMatches } from '@/lib/mapApps/miniMapPresentation'
import { useSavedMaps } from '@/components/map/mini-apps/savedMaps'
import { mapDestination } from '@/components/map/mini-apps/mapPresentation'
import { findMaps, type MapAppId } from '@/lib/mapApps/catalogue'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Search,
  ShieldAlert,
  MapPin,
  Database,
  LayoutGrid,
  PackageOpen,
  Handshake,
  Route,
  Trees,
  BookOpen,
} from 'lucide-react'
import { fetchJson } from '@/lib/fetchJson'
import { requestMapSearch } from '@/lib/mapSearch'
import { CANUE_V2_CATALOG_URL, type CanueV2Catalog } from '@/maps/pgdata/canueV2'
import { cn } from '@/lib/utils'
import { DATASETS } from '@/lib/dataCatalog'
import { collectionHref, collectionMembers, PROJECT_COLLECTIONS } from '@/lib/projectCollections'
import { KIND_LABELS } from '@/maps/project-workspace/projectPresentation'
import { SearchResultContent } from '@/components/ui/search-combobox'
import { SearchPalette } from '@/components/ui/search-palette'

interface SearchItem {
  id: string
  label: string
  sublabel: string
  section: string
  sectionPath: string
  icon: React.ElementType
  iconColor: string
  params?: Record<string, string>
  savedMiniMap?: number
  miniMapSearch?: string
}

interface GlobalSearchProps {
  className?: string
}

const mapSearchPaths = new Set([
  '/airquality',
  '/bc-assessment',
  '/dev/aqmap',
  '/dev/interact',
  '/explorer',
  '/foodmap',
  '/misc',
  '/mini-maps',
  '/pgdata',
  '/score-builder',
  '/density-lab',
  '/correlation-lab',
])

function staticSearchIndex(): SearchItem[] {
  const items: SearchItem[] = []
  const addDatasetItem = (id: string, label: string, datasetKey: keyof typeof DATASETS, mapId: MapAppId) => {
    const dataset = DATASETS[datasetKey]
    items.push({
      id,
      label,
      sublabel: `${dataset.source} | ${dataset.coverage} | ${dataset.formats.join(', ')}`,
      section: 'Open Data',
      ...mapDestination(mapId),
    })
  }

  addDatasetItem('dataset-food', 'Food safety inspections dataset', 'foodSafety', 'food')
  addDatasetItem('dataset-air', 'Air monitoring stations dataset', 'airQuality', 'air')
  addDatasetItem('dataset-census', '2021 Census variables catalogue', 'census', 'census')
  addDatasetItem('dataset-parks', 'Parks, trails, and amenities datasets', 'parks', 'parks')
  addDatasetItem('dataset-crime', 'Property crime incidents API', 'crime', 'crime')
  addDatasetItem('dataset-canue', 'CANUE BC annual extracts', 'canue', 'canue')
  addDatasetItem('dataset-heat-shade', 'Heat and shade proxy layers', 'heatShade', 'heatShade')
  addDatasetItem('dataset-wars', 'Wildlife accident records', 'wars', 'wars')
  addDatasetItem('dataset-water', 'Drinking water facilities, samples, and notices', 'water', 'water')
  addDatasetItem('dataset-assessment', 'BC Assessment parcels dataset', 'bcAssessment', 'assessment')
  addDatasetItem('dataset-drought', 'B.C. drought levels time lapse', 'drought', 'drought')

  // Browser collection pages sit alongside the shared, individually addressable maps.
  const sections: SearchItem[] = [
    {
      id: 'nav-reports',
      label: 'Research reports',
      sublabel: 'Browse studies, view charts and download observations',
      section: 'Reports',
      sectionPath: '/dev/reports',
      icon: BookOpen,
      iconColor: 'text-teal-600',
    },
    {
      id: 'nav-tree-turnover',
      label: 'BC tree turnover report',
      sublabel: 'Forest mortality, recruitment and climate in British Columbia',
      section: 'Reports',
      sectionPath: '/dev/reports/tree-turnover',
      icon: Trees,
      iconColor: 'text-teal-600',
    },
    {
      id: 'nav-mini-maps',
      label: 'Mini maps',
      sublabel: 'Open a ZIP, a map link or a saved map',
      section: 'Maps',
      sectionPath: '/mini-maps',
      icon: PackageOpen,
      iconColor: 'text-teal-600',
    },
    {
      id: 'nav-trips',
      label: 'Trips',
      sublabel: 'Plan days and stops on a map, tick them off and share a link',
      section: 'Maps',
      sectionPath: '/trips',
      icon: Route,
      iconColor: 'text-blue-600',
    },
    {
      id: 'nav-census-atlas',
      label: 'Prince George Census Atlas',
      sublabel: 'Compare income, age, housing and travel from the 2021 Census',
      section: 'Maps',
      sectionPath: '/projects/prince-george-census',
      icon: LayoutGrid,
      iconColor: 'text-cyan-600',
    },
    {
      id: 'nav-boundaries',
      label: 'Boundaries',
      sublabel: 'Search and compare study areas',
      section: 'Maps',
      sectionPath: '/misc?tab=boundaries',
      icon: MapPin,
      iconColor: 'text-teal-600',
    },
    {
      id: 'nav-acknowledgement',
      label: 'Territorial acknowledgment builder',
      sublabel: 'Land acknowledgement wording and the Nations named for a B.C. address',
      section: 'Tools',
      sectionPath: '/dev/acknowledgement',
      icon: Handshake,
      iconColor: 'text-teal-600',
    },
    {
      id: 'nav-pgdata',
      label: 'PG Data',
      sublabel: 'City PG crime, parks, trails, and amenities',
      section: 'Maps',
      sectionPath: '/pgdata',
      icon: ShieldAlert,
      iconColor: 'text-red-500',
    },
    {
      id: 'nav-misc',
      label: 'MISC Data',
      sublabel: 'Canopy, heat-shade, CANUE, WARS, water, and other non-City PG datasets',
      section: 'Maps',
      sectionPath: '/misc',
      icon: Database,
      iconColor: 'text-violet-600',
    },
    {
      id: 'nav-labs',
      label: 'Labs',
      sublabel: 'Index, Density, and Correlation labs',
      section: 'Maps',
      sectionPath: '/labs',
      icon: MapPin,
      iconColor: 'text-cyan-600',
    },
  ]
  items.push(...sections)

  return items
}

const STATIC_INDEX = staticSearchIndex()
/** Rows may name their own path when one source spans many routes (e.g. project pages). */
type SearchRow = Pick<SearchItem, 'id' | 'label' | 'sublabel' | 'params'> & Partial<Pick<SearchItem, 'sectionPath'>>
type SearchSource = {
  key: string
  section: string
  sectionPath: string
  icon: React.ElementType
  iconColor: string
  load: (signal: AbortSignal) => Promise<SearchRow[]>
}
const localIndex = (name: string) => (signal: AbortSignal) =>
  fetchJson<SearchRow[]>(`/data/ui/search/${name}.json.gz`, signal)
const SEARCH_SOURCES: SearchSource[] = [
  {
    key: 'restaurants',
    section: 'Food Safety',
    ...mapDestination('food'),
    load: localIndex('restaurants'),
  },
  {
    key: 'parks',
    section: 'Parks & Trails',
    ...mapDestination('parks'),
    load: localIndex('parks'),
  },
  {
    key: 'census',
    section: 'Census Variables',
    ...mapDestination('census'),
    load: localIndex('census'),
  },
  {
    key: 'properties',
    section: 'Properties',
    ...mapDestination('assessment'),
    load: localIndex('properties'),
  },
  {
    key: 'projects',
    section: 'Projects',
    ...mapDestination('projects'),
    load: async () => {
      // Metadata-only catalog summaries (one index fetch); the package module
      // is loaded on demand so the navbar bundle stays small.
      const { loadProjectCatalogSummaries } = await import('@/lib/projectPackages')
      const projects = await loadProjectCatalogSummaries()
      const folders: SearchRow[] = PROJECT_COLLECTIONS.map((collection) => {
        const total = collectionMembers(collection, projects).length
        return {
          id: `folder-${collection.slug}`,
          label: collection.title,
          sublabel: `Project folder | ${total} ${total === 1 ? 'project' : 'projects'} | ${collection.description}`,
          sectionPath: collectionHref(collection.slug),
        }
      })
      return [
        ...folders,
        ...projects.map((project) => ({
          id: `project-${project.slug}`,
          label: project.title,
          sublabel: `${KIND_LABELS[project.kind]} | ${project.summary}`,
          sectionPath: `/projects/${encodeURIComponent(project.slug)}`,
        })),
      ]
    },
  },
  {
    key: 'canue',
    section: 'Open Data',
    ...mapDestination('canue'),
    load: async (signal) => {
      const catalog = await fetchJson<CanueV2Catalog>(CANUE_V2_CATALOG_URL, signal)
      return catalog.families.map((family) => ({
        id: `canue-${family.id}`,
        label: family.label,
        sublabel: `CANUE | ${family.variableCount} variables`,
        params: { tab: 'canue', family: family.id },
      }))
    },
  },
  {
    key: 'crime',
    section: 'Crime Incidents',
    ...mapDestination('crime'),
    load: async (signal) => {
      const params = new URLSearchParams({
        where: '1=1',
        outFields: 'OBJECTID,CrimeType,CommunityName,Address,File_Number',
        returnGeometry: 'false',
        resultRecordCount: '200',
        f: 'json',
      })
      const data = await fetchJson<{ features: { attributes: Record<string, string> }[] }>(
        `https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/PGCrime/FeatureServer/0/query?${params}`,
        signal,
      )
      if (!Array.isArray(data.features)) throw new Error('Crime search unavailable')
      return data.features.map(({ attributes: p }) => ({
        id: `crime-${p.OBJECTID}`,
        label: p.CrimeType || 'Property crime incident',
        sublabel: `${p.CommunityName || 'Prince George'} | ${p.Address || 'No address'}`,
        params: { tab: 'crime', q: p.Address || p.CrimeType || '' },
      }))
    },
  },
]
const sourceRequests = new Map<string, Promise<SearchItem[]>>()
function loadSearchSource(source: SearchSource): Promise<SearchItem[]> {
  const cached = sourceRequests.get(source.key)
  if (cached) return cached
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8_000)
  const request = source
    .load(controller.signal)
    .then((rows) =>
      rows.map((row) => ({
        ...row,
        section: source.section,
        sectionPath: row.sectionPath ?? source.sectionPath,
        icon: source.icon,
        iconColor: source.iconColor,
      })),
    )
    .catch((error: unknown) => {
      sourceRequests.delete(source.key)
      throw error
    })
    .finally(() => clearTimeout(timeout))
  sourceRequests.set(source.key, request)
  return request
}

export function GlobalSearch({ className }: GlobalSearchProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [sourceItems, setSourceItems] = useState<Record<string, SearchItem[]>>({})
  const [sourceStatus, setSourceStatus] = useState<Record<string, 'loading' | 'ready' | 'error'>>({})
  const [retry, setRetry] = useState(0)
  const mountedRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  const { maps: savedMaps } = useSavedMaps(open)
  const index = useMemo(
    () => [
      ...savedMaps.map(
        ({ key, title, search }): SearchItem => ({
          id: 'mini-map-' + key,
          label: title,
          sublabel: 'Mini map saved in this browser',
          section: 'Maps',
          sectionPath: '/mini-maps',
          savedMiniMap: key,
          miniMapSearch: search,
          icon: PackageOpen,
          iconColor: 'text-teal-600',
        }),
      ),
      ...STATIC_INDEX,
      ...SEARCH_SOURCES.flatMap((source) => sourceItems[source.key] ?? []),
    ],
    [sourceItems, savedMaps],
  )
  const includeProperties = query.trim().length >= 2
  const includeCrime = /crime|theft|break|mischief/i.test(query)
  const loading = Object.values(sourceStatus).includes('loading')
  const failed = Object.values(sourceStatus).includes('error')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const navigate = useNavigate()
  // GitHub Pages redirects direct map visits to the directory URL.
  const pathname = useLocation().pathname.replace(/\/+$/, '')

  const openSearch = useCallback(() => {
    if (pathname === '/dev/interact') {
      window.dispatchEvent(new CustomEvent('pgmaps:open-map-search'))
      return
    }
    if (mapSearchPaths.has(pathname) && requestMapSearch()) return
    setOpen(true)
  }, [pathname])

  // Sources publish independently. Static navigation never waits on data or live APIs.
  useEffect(() => {
    if (!open) return
    const sources = SEARCH_SOURCES.filter((source) =>
      source.key === 'properties' ? includeProperties : source.key === 'crime' ? includeCrime : true,
    )
    // Marked loading from a callback, not the effect body: a synchronous setState here re-renders
    // the dialog once per source before the first fetch starts.
    void Promise.resolve().then(() => {
      if (!mountedRef.current) return
      setSourceStatus((current) => ({
        ...current,
        ...Object.fromEntries(sources.map((source) => [source.key, 'loading' as const])),
      }))
    })
    for (const source of sources) {
      loadSearchSource(source)
        .then((items) => {
          if (!mountedRef.current) return
          setSourceItems((current) => ({ ...current, [source.key]: items }))
          setSourceStatus((current) => ({ ...current, [source.key]: 'ready' }))
        })
        .catch(() => {
          if (mountedRef.current) setSourceStatus((current) => ({ ...current, [source.key]: 'error' }))
        })
    }
  }, [open, includeProperties, includeCrime, retry])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault()
        if (open) setOpen(false)
        else openSearch()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [open, openSearch])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    const maps = findMaps(q).map(
      (app): SearchItem => ({
        id: 'nav-' + app.id,
        label: app.title + (app.id === 'air' || app.id === 'food' ? ' Map' : app.id === 'census' ? ' Data' : ''),
        sublabel: app.summary,
        section: 'Maps',
        ...mapDestination(app.id),
      }),
    )
    if (!q) return [...maps, ...index.filter((i) => i.section === 'Maps')]
    const matches = [
      ...maps,
      ...index.filter((i) =>
        i.miniMapSearch
          ? miniMapMatches(i.miniMapSearch, q)
          : i.label.toLowerCase().includes(q) || i.sublabel.toLowerCase().includes(q),
      ),
    ].slice(0, 20)
    // Render order and keyboard selection must agree when sections interleave.
    const groups = new Map<string, SearchItem[]>()
    for (const item of matches) groups.set(item.section, [...(groups.get(item.section) ?? []), item])
    return [...groups.values()].flat()
  }, [query, index])

  const navigateTo = useCallback(
    (item: SearchItem) => {
      // A section path may carry its own query (e.g. a MISC tab); item params join it.
      const [pathname, sectionQuery = ''] = item.sectionPath.split('?')
      const params = new URLSearchParams(sectionQuery)
      for (const [key, value] of Object.entries(item.params ?? {})) params.set(key, value)
      const query = params.toString()
      navigate(
        query ? `${pathname}?${query}` : pathname,
        item.savedMiniMap ? { state: { savedMiniMap: item.savedMiniMap } } : undefined,
      )
      setQuery('')
    },
    [navigate],
  )

  const searchOverlay = (
    <SearchPalette
      open={open}
      onOpenChange={setOpen}
      title="Search PGMaps"
      description="Search maps, projects, datasets, restaurants, parks, and properties."
      inputId="global-search-input"
      placeholder="Search projects, restaurants, parks, maps..."
      query={query}
      onQueryChange={setQuery}
      items={results}
      onPick={navigateTo}
      getKey={(item) => item.id}
      getGroup={(item) => item.section}
      combobox={{ id: 'global-search-results', resetKey: results, loop: false, activateOnHover: true }}
      returnFocus={triggerRef}
      // The palette keeps its keys from the page, so the shortcut that opened it closes it here.
      onKeyDown={(event) => {
        if (!(event.metaKey || event.ctrlKey) || event.key !== 'k') return
        event.preventDefault()
        setOpen(false)
      }}
      status={
        (loading || failed) && (
          <div
            role="status"
            className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2 text-xs text-muted-foreground"
          >
            <span>{loading ? 'Loading more results…' : 'Some search sources are unavailable.'}</span>
            {failed && !loading && (
              <button type="button" className="min-h-9 px-2 underline" onClick={() => setRetry((value) => value + 1)}>
                Retry
              </button>
            )}
          </div>
        )
      }
      empty={loading ? 'Searching…' : failed ? 'Search is partially unavailable.' : 'No results found.'}
      renderOption={(item) => {
        const Icon = item.icon
        return (
          <SearchResultContent
            icon={<Icon className={cn('fixed-palette h-4 w-4 shrink-0', item.iconColor)} aria-hidden="true" />}
            title={item.label}
            detail={item.sublabel}
          />
        )
      }}
    />
  )

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Open search"
        title="Search (⌘K)"
        onClick={openSearch}
        className={cn(
          'inline-flex h-9 w-9 items-center justify-center rounded-lg border border-input bg-background/80 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
          className,
          // The open viewer has its own search button. Keep the shell shortcut
          // active and the normal search button available in the ZIP library.
          pathname === '/mini-maps' && '[body:has([data-mini-map-viewer])_&]:hidden',
        )}
      >
        <Search className="h-4 w-4" />
      </button>

      {searchOverlay}
    </>
  )
}
