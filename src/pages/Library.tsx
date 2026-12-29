/**
 * The library page (`/library`) and where share links open (`SITE_CONFIG.sharePath`, `/s`): the
 * shared `LibraryPanel` beside a map that shows what it hands over. A share link's envelope sits in
 * the fragment, which never reaches a server; it is read here, previewed on the map, and kept only
 * if the person chooses (docs/library-and-sharing.md).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { TrailDrawing, useTrailWorkspace } from '@/components/ui/library-trails'
import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { textColumn } from '@/components/map/tableColumns'
import { useOfflineTool } from '@/lib/offline/offlineTools'
import { LIBRARY_KIND_LABELS, itemLabel } from '@/lib/library/model'
import { LibraryPanel } from '@/components/ui/library-panel'
import { Map, MapControls, type MapRef } from '@/components/ui/map'
import { MapLibraryLayer, type MapLibraryItem } from '@/components/ui/map-library-layer'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { BC_CENTER, PG_CENTER } from '@/components/ui/map-styles'
import { geometryBounds, geometryCentre, unionBounds } from '@/lib/library/geometry'
import { planListImport } from '@/lib/library/share'
import { readShareAsList } from '@/lib/trips/share'
import { shareOrigins, useLibraryRecords, type PendingImport } from '@/lib/library/web/useLibrary'
import { webLibrary } from '@/lib/library/web/indexedDbBackend'
import { SHARE_FRAGMENT, readShareLink } from '@/lib/share/envelope'

function readOpenedShare(): { shared: ReturnType<typeof readShareAsList> | null; error: string | null } {
  const hash = window.location.hash
  if (!hash.startsWith(SHARE_FRAGMENT)) return { shared: null, error: null }
  try {
    return { shared: readShareAsList(readShareLink(hash, shareOrigins())), error: null }
  } catch (error) {
    return { shared: null, error: error instanceof Error ? error.message : String(error) }
  }
}

export default function Library() {
  useOfflineTool('library')
  const store = useMemo(() => webLibrary(), [])
  const [startOnTrails] = useState(() => new URLSearchParams(window.location.search).get('view') === 'trails')
  const { records } = useLibraryRecords(store)
  const mapRef = useRef<MapRef>(null)
  const [shown, setShown] = useState<{ items: MapLibraryItem[]; label: string }>({ items: [], label: '' })
  const [centre, setCentre] = useState<[number, number]>(startOnTrails ? PG_CENTER : BC_CENTER)
  // A share link opens here. The fragment is read once, as the page starts, and dropped from the
  // address so a reload or a copied address does not carry the share on.
  const [opened, setOpened] = useState(readOpenedShare)
  const centreTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(centreTimer.current), [])

  const fit = useCallback((items: MapLibraryItem[]) => {
    const b = unionBounds(items.map((item) => geometryBounds(item.geometry)))
    const map = mapRef.current
    if (!b || !map) return
    if (b[0] === b[2] && b[1] === b[3])
      map.flyTo({
        center: [b[0], b[1]],
        zoom: Math.max(map.getZoom(), 13),
        offset: [0, window.innerWidth < 768 ? -window.innerHeight * 0.22 : 0],
      })
    else
      map.fitBounds(
        [
          [b[0], b[1]],
          [b[2], b[3]],
        ],
        {
          // On a phone the sheet covers the lower half: frame the items above it.
          padding: window.innerWidth < 768 ? { top: 70, left: 30, right: 30, bottom: window.innerHeight * 0.55 } : 60,
          maxZoom: 14,
        },
      )
  }, [])

  const show = useCallback(
    (items: MapLibraryItem[], label: string) => {
      setShown({ items, label })
      fit(items)
    },
    [fit],
  )

  const shared = opened.shared
  useEffect(() => {
    const clear = () => {
      if (window.location.hash.startsWith(SHARE_FRAGMENT))
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
    clear()
    // A link opened while the page is already here changes only the fragment: read it too.
    const onHashChange = () => {
      if (!window.location.hash.startsWith(SHARE_FRAGMENT)) return
      const next = readOpenedShare()
      clear()
      setOpened(next)
      setShown({ items: [], label: '' })
      if (next.shared) fit(next.shared.list.items.map((item, index) => ({ id: `preview-${index}`, ...item })))
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [fit])
  const incoming = useMemo<PendingImport | null>(
    () => (shared && records ? { kind: 'share', from: 'link', plan: planListImport(records, shared) } : null),
    [shared, records],
  )
  const previewItems = useMemo<MapLibraryItem[]>(
    () =>
      (shared?.list.items ?? []).map((item, index) => ({
        id: `preview-${index}`,
        kind: item.kind,
        title: item.title,
        geometry: item.geometry,
        ...(item.colour ? { colour: item.colour } : {}),
      })),
    [shared],
  )
  const shownItems = shown.items.length || !shared ? shown.items : previewItems

  const tools = useTrailWorkspace(shownItems, fit, async () => {
    const b = mapRef.current?.getBounds()
    return b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : undefined
  })
  const pointCount = tools.sketch.state.points.length
  const sources = useMemo(
    () =>
      !shownItems.length || tools.active
        ? []
        : [
            defineTableSource<MapLibraryItem>({
              id: 'library',
              label: 'Shown on map',
              rows: shownItems,
              columns: [
                textColumn<MapLibraryItem>('name', 'Name', itemLabel),
                textColumn<MapLibraryItem>('kind', 'Kind', (row) => LIBRARY_KIND_LABELS[row.kind]),
              ],
              getRowId: (row) => row.id,
              getRowCenter: (row) => geometryCentre(row.geometry),
              getRowBounds: (row) => geometryBounds(row.geometry),
            }),
          ],
    [shownItems, tools.active],
  )
  const table = useMapTable({
    sources,
    url: false,
    flyOnSelect: false,
    onSelectRow: (row: MapLibraryItem) => fit([row]),
  })

  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      titleClassName="text-base"
      title="Library"
      subtitle="Your saved routes, tracks, areas, waypoints and notes"
    >
      <SidebarSection>
        {opened.error && (
          <InlineAlert tone="error" title="This share link could not be opened" className="mb-3">
            {opened.error}
          </InlineAlert>
        )}
        <LibraryPanel
          store={store}
          trailTools={tools}
          startOnTrails={startOnTrails}
          near={centre}
          onShow={show}
          incoming={incoming}
          onIncomingDone={() => setOpened({ shared: null, error: null })}
        />
        <p className="mt-4 text-2xs leading-4 text-muted-foreground">
          Saved in this browser. Sharing sends a copy. Send a new link or file to share later changes.
        </p>
      </SidebarSection>
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      table={table}
      mobileSnapKey={tools.active ? 'drawing' : tools.expanded ? 'guide' : 'viewing'}
      mobileSnapTo={tools.active ? 'half' : tools.expanded ? 'full' : undefined}
      desktopSidebarWidth={380}
      mobileInitialSheetState="half"
      mobilePeekTitle={tools.active ? tools.name.trim() || tools.kind : shown.label || 'Library'}
      mobilePeekSubtitle={
        tools.active
          ? `${pointCount} ${pointCount === 1 ? 'point' : 'points'} · Open panel to undo or save`
          : 'Saved places and routes'
      }
      selectedFeatureMobilePeek={{ title: 'Library', subtitle: shown.label || 'Saved places and routes' }}
    >
      <Map
        ref={mapRef}
        styles={tools.styles}
        center={startOnTrails ? PG_CENTER : BC_CENTER}
        zoom={startOnTrails ? 11 : 5}
        onViewportChange={(viewport) => {
          // The Nearest sort follows the map once it settles, not every frame of a drag.
          window.clearTimeout(centreTimer.current)
          centreTimer.current = window.setTimeout(() => setCentre(viewport.center), 500)
        }}
        controls={<MapControls position="top-right" />}
        onMapCreate={(map) => {
          // Frame an opened share once the map is ready.
          if (previewItems.length) map.once('load', () => fit(previewItems))
        }}
      >
        <MapTableBridge table={table} />
        <MapLibraryLayer items={shownItems} />
        {tools.active && <TrailDrawing tools={tools} />}
      </Map>
    </MapSectionLayout>
  )
}
