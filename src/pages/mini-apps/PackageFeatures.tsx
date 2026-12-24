import type { RatingId } from '@/lib/mapApps/trailRatings'
import { useDeferredValue, useEffect, useMemo, useState, type RefObject } from 'react'
import { Search } from 'lucide-react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable, useMapTableState } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { SearchResultContent } from '@/components/ui/search-combobox'
import { SearchPalette } from '@/components/ui/search-palette'
import { useIsMobile } from '@/hooks/useIsMobile'
import { usePagination } from '@/hooks/usePagination'
import { formatNumber } from '@/lib/format'
import { MAP_SEARCH_REQUEST } from '@/lib/mapSearch'
import {
  miniMapDifficulty,
  miniMapProfile,
  miniMapSearchRow,
  miniMapRowTitle,
  searchMiniMap,
  type MiniMapRow,
} from '@/lib/mapApps/miniMapIndex'
import { miniMapRowColour } from '@/lib/mapApps/miniMapStyle'
import { terrainRows, type TerrainCache } from '@/lib/mapApps/trailTerrain'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { indexAtom, type OpenedMap } from './state/web'

const empty: MiniMapRow[] = []
// Search every record but mount only one page in the palette.
const pageSize = 60

interface Options {
  rating: RatingId
  app: OpenedMap
  terrain: TerrainCache
  hidden: string[]
  selected?: number
  select: (row: MiniMapRow) => void
  host: RefObject<HTMLDivElement | null>
}

export function usePackageFeatures({ app, hidden, selected, select, host, terrain, rating }: Options) {
  const { manifest } = app
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const mobile = useIsMobile()
  const state = useMapTableState({ url: false })
  const [read, load] = useOwnedRun(indexAtom)
  const requested = !!state.activeId || searching
  const records = settledSuccess(read)
  const rows = useMemo(() => records && terrainRows(records, terrain), [records, terrain])
  const error = !app.index
    ? 'Open a newer ZIP with a search index to search this map or browse its table.'
    : failureText(read, 'Could not open the map index.')
  useEffect(() => {
    if (requested && !rows && !error && !read.waiting) load(app)
  }, [requested, app, rows, error, read.waiting, load])

  useEffect(() => {
    const layout = host.current?.querySelector('[data-map-layout-root="true"]')
    function show(event: Event) {
      event.preventDefault()
      setSearching(true)
    }
    layout?.addEventListener(MAP_SEARCH_REQUEST, show)
    return () => layout?.removeEventListener(MAP_SEARCH_REQUEST, show)
  }, [host])

  const visible = useMemo(() => {
    if (!rows) return empty
    if (!hidden.length) return rows
    const disabled = new Set(hidden)
    return rows.filter((r) => !disabled.has(r.layer))
  }, [rows, hidden])

  const layerNames = useMemo(() => new Map(manifest.layers.map((layer) => [layer.id, layer.label])), [manifest])
  const swatch = useMemo(() => {
    const layers = new Map(manifest.layers.map((layer) => [layer.id, layer]))
    return (row: MiniMapRow) => {
      const color = miniMapRowColour(layers.get(row.layer), row, rating)
      return color ? (
        <span
          aria-hidden
          className="inline-block size-2.5 shrink-0 rounded-full border"
          style={{ backgroundColor: color }}
        />
      ) : null
    }
  }, [manifest, rating])
  const difficulty = useMemo(() => (row: MiniMapRow) => miniMapDifficulty(row, rating), [rating])
  const columns = useMemo(
    () => [
      textColumn<MiniMapRow>('name', 'Name', (row) => miniMapRowTitle(row, manifest), { width: 220 }),
      textColumn<MiniMapRow>('layer', 'Layer', (row) => layerNames.get(row.layer)),
      textColumn<MiniMapRow>('difficulty', 'Difficulty', difficulty, {
        width: 222,
        getSearchValue: difficulty,
        getValue: (row) => (
          <span className="inline-flex items-center gap-1.5">
            {swatch(row)}
            {difficulty(row)}
          </span>
        ),
      }),
      numberColumn<MiniMapRow>('length', 'Length (m)', (row) => row.trail?.distance || row.lengthM || null, {
        width: 145,
      }),
      ...(rows?.some((row) => row.trail?.profile)
        ? [textColumn<MiniMapRow>('profile', 'Profile', miniMapProfile, { width: 155 })]
        : []),
      textColumn<MiniMapRow>('activities', 'Activities', (row) => row.activities),
      textColumn<MiniMapRow>('region', 'Region', (row) => row.region),
      textColumn<MiniMapRow>('source', 'Source', (row) => row.source),
      textColumn<MiniMapRow>('quality', 'Quality', (row) => row.quality),
    ],
    [manifest, layerNames, rows, swatch, difficulty],
  )
  const sources = useMemo(
    () => [
      defineTableSource<MiniMapRow>({
        id: 'features',
        label: manifest.title,
        exportFileName: manifest.id,
        rows: visible,
        columns,
        getRowId: (row) => String(row.id),
        getRowBounds: (row) => row.bounds,
        status: error ? 'error' : rows ? 'ready' : 'loading',
        emptyMessage: error || 'Turn on a layer in the legend to see its features.',
      }),
    ],
    [columns, manifest, rows, visible, error],
  )
  function choose(row: MiniMapRow) {
    if (mobile) state.close()
    select(row)
  }
  const table = useMapTable({
    sources,
    state,
    url: false,
    inlineButton: true,
    flyOnSelect: false,
    selectedRowId: selected === undefined ? null : String(selected),
    onSelectRow: choose,
  })
  const matches = useMemo(
    () => (!searching || !rows ? empty : deferred.trim() ? searchMiniMap(rows, deferred, rating) : visible),
    [rows, visible, deferred, searching, rating],
  )
  const results = usePagination(matches, pageSize, deferred)
  return {
    table,
    controls: (
      <>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Search this map"
          title="Search this map"
          onClick={() => setSearching(true)}
        >
          <Search />
        </Button>
        {table.button}
        <SearchPalette
          open={searching}
          onOpenChange={setSearching}
          title="Search this map"
          description="Find features anywhere in this map, including hidden layers."
          placeholder="Search names, regions, activities…"
          query={query}
          onQueryChange={setQuery}
          items={results.items}
          isDisabled={() => deferred !== query}
          combobox={{ resetKey: JSON.stringify([deferred, results.page]), scrollIntoView: 'always' }}
          status={
            results.pageCount > 1 && (
              <PaginationControls
                page={results.page}
                pageCount={results.pageCount}
                onPageChange={results.setPage}
                label="Search result pages"
                className="shrink-0 border-b border-t-0 px-4 py-1"
              />
            )
          }
          getKey={(row) => row.id}
          empty={
            error ||
            (!rows ? 'Reading map index…' : deferred.trim() ? 'No matching features.' : 'Type to search hidden layers.')
          }
          countLabel={() => formatNumber(matches.length) + (matches.length === 1 ? ' result' : ' results')}
          renderOption={(row) => {
            const { detail, distance } = miniMapSearchRow(row, layerNames.get(row.layer), hidden.includes(row.layer))
            return (
              <SearchResultContent
                icon={swatch(row)}
                title={miniMapRowTitle(row, manifest)}
                detail={detail}
                trailing={
                  distance ? (
                    <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{distance}</span>
                  ) : undefined
                }
              />
            )
          }}
          onPick={choose}
        />
      </>
    ),
  }
}
