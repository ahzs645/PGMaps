import { useMemo, useState, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BookOpen, Layers, MapPinned, NotebookPen, Radio, RadioTower } from 'lucide-react'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { InlineAlert, MapSidebarShell } from '@/components/ui/map-panels'
import { TabBar } from '@/components/ui/tab-bar'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useSetUrlParams } from '@/hooks/useUrlState'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import { catalogueAtom } from './dev-road-radio/state/web'
import { all, asRow, matches, type Atlas, type Filters, type RecordRow } from './dev-road-radio/model'
import { Explore } from './dev-road-radio/Explore'
import { Channels, Guide } from './dev-road-radio/Guide'
import { Notebook, loadBook } from './dev-road-radio/Notebook'
import { RadioMap, type Focus } from './dev-road-radio/RadioMap'
import { LayersPanel, useLayers } from './dev-road-radio/Layers'
import { Overlays } from './dev-road-radio/Overlays'
import { tableSource } from './dev-road-radio/tables'

const title = 'Resource road radio'
const tabs = [
  { value: 'explore', label: 'Explore', icon: MapPinned },
  { value: 'layers', label: 'Layers', icon: Layers },
  { value: 'channels', label: 'Channels', icon: RadioTower },
  { value: 'guide', label: 'Guide', icon: BookOpen },
  { value: 'notes', label: 'My notes', icon: NotebookPen },
]
function startingFocus(atlas: Atlas, f: Filters): Focus {
  const scope = f.district ? [f.district] : (atlas.sheets.get(Number(f.sheet))?.districts ?? [])
  return { areas: atlas.data.districts.filter((d) => scope.includes(d.code)) }
}

function RadioPage({ atlas }: { atlas: Atlas }) {
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const f = useMemo(() => {
    const district = params.get('district') ?? ''
    const channel = params.get('channel') ?? ''
    const sheet = atlas.sheets.get(Number(params.get('sheet')))
    const review = params.get('review') ?? ''
    return {
      district: atlas.districts.has(district) ? district : '',
      channel: atlas.channels.has(channel) && channel.startsWith('RR-') ? channel : '',
      sheet: sheet && (!district || sheet.districts.includes(district)) ? String(sheet.id) : '',
      review: ['Conflict', 'Proposed'].includes(review) ? review : '',
      q: params.get('q') ?? '',
    }
  }, [params, atlas])
  const [book, setBook] = useState(() => loadBook(atlas))
  const observations = useMemo(() => book.notes.map(asRow), [book.notes])
  const [tab, setTab] = useState('explore')
  const personal = tab === 'notes'
  const [mode, setMode] = useState('names')
  const [focus, setFocus] = useState(() => startingFocus(atlas, f))
  const [selected, select] = useState<RecordRow>()
  const top = useRef<HTMLDivElement>(null)
  function scrollUp() {
    top.current?.closest('[data-map-sidebar-scroll]')?.scrollTo(0, 0)
  }
  function switchTab(next: string) {
    if (next !== tab) {
      setTab(next)
      select(undefined)
    }
    scrollUp()
  }
  const { names, labels } = useMemo(() => {
    const accept = matches(atlas, f)
    return { names: atlas.entries.filter(accept), labels: atlas.labels.filter(accept) }
  }, [atlas, f])
  const overlays = useLayers(atlas, f, labels, book.notes)
  function change(next: Filters) {
    overlays.pick('')
    select(undefined)
    if (next.district !== f.district || next.sheet !== f.sheet || next === all) setFocus(startingFocus(atlas, next))
    if (next.q === f.q) scrollUp()
    setParams({ ...next, row: null })
  }
  function choose(r?: RecordRow) {
    if (r) {
      switchTab(r.status === 'Personal note' ? 'notes' : 'explore')
      setFocus({ areas: [atlas.districts.get(r.district)!], point: r.point })
    }
    select(r)
    scrollUp()
  }
  const sources = useMemo(
    () =>
      personal
        ? [tableSource(atlas, 'observations', 'Personal observations', observations)]
        : [
            tableSource(atlas, 'labels', 'Printed map positions', labels),
            tableSource(atlas, 'names', 'Named entries', names),
          ],
    [personal, atlas, labels, names, observations],
  )
  const table = useMapTable({
    sources,
    selectedRowId: selected?.id ?? null,
    onSelectRow: choose,
    flyOnSelect: false,
    url: !personal,
  })
  const subtitle = personal
    ? observations.length + (observations.length === 1 ? ' personal observation' : ' personal observations')
    : (atlas.districts.get(f.district)?.name ?? 'British Columbia') +
      ' · ' +
      labels.length.toLocaleString('en-CA') +
      (labels.length === 1 ? ' map label' : ' map labels')
  return (
    <MapSectionLayout
      desktopSidebarWidth={408}
      table={table}
      mobileInitialSheetState="half"
      mobileSnapTo={tab === 'explore' ? 'half' : 'full'}
      mobileSnapKey={tab}
      showMobilePeek
      mobilePeekTitle={title}
      mobilePeekSubtitle={selected ? selected.name + ' · ' + selected.channel : 'Planning only · Follow posted signs'}
      sidebar={
        <MapSidebarShell
          title={title}
          icon={Radio}
          subtitle={subtitle}
          back={<ForestryBackLink />}
          density="compact"
          className={MAP_SIDEBAR_CLASS}
          scrollClassName="text-xs leading-5"
          metadata={
            <TabBar
              value={tab}
              onChange={switchTab}
              options={tabs}
              stacked
              stretch
              variant="underline"
              label="Radio atlas"
            />
          }
        >
          <div ref={top} className="px-3 pt-3">
            <InlineAlert tone="warning">
              <strong>Follow posted signs.</strong> Planning maps can be out of date. Printed labels locate text only.
            </InlineAlert>
          </div>
          {tab === 'explore' && <Explore {...{ atlas, labels, names, f, change, choose, selected, mode, setMode }} />}
          {tab === 'layers' && (
            <LayersPanel
              {...{ atlas, change, f, choose }}
              state={overlays}
              zoom={(point) => setFocus({ areas: [], point })}
              edit={() => switchTab('notes')}
            />
          )}
          {tab === 'channels' && (
            <Channels
              atlas={atlas}
              choose={(channel) => {
                switchTab('explore')
                change({ ...all, channel })
                setMode('maps')
              }}
            />
          )}
          {tab === 'guide' && (
            <Guide
              atlas={atlas}
              conflicts={() => {
                switchTab('explore')
                change({ ...all, review: 'Conflict' })
                setMode('names')
              }}
            />
          )}
          {personal && (
            <Notebook extra={overlays.extra} {...{ atlas, book, setBook, selected, choose }} district={f.district} />
          )}
        </MapSidebarShell>
      }
    >
      <RadioMap
        {...{ atlas, personal, focus, choose, selected, observations }}
        district={personal ? '' : f.district}
        shown={personal ? observations : labels}
        visible={overlays.visible}
        chooseDistrict={(district) => {
          switchTab('explore')
          change({ ...f, district, sheet: '' })
          setMode('maps')
        }}
      >
        <MapTableBridge table={table} />
        {!personal && (
          <Overlays
            state={overlays}
            inspect={(id) => {
              const note = observations.find((n) => n.id === id)
              if (note) {
                choose(note)
                return
              }
              switchTab('layers')
              overlays.pick(id)
              scrollUp()
            }}
          />
        )}
      </RadioMap>
    </MapSectionLayout>
  )
}
function Load() {
  const { data, loading, error, retry } = useRead(catalogueAtom)
  if (data) return <RadioPage atlas={data} />
  return (
    <div className="mx-auto max-w-lg space-y-3 p-8">
      <ForestryBackLink />
      {loading ? (
        <InlineAlert loading>Loading radio maps…</InlineAlert>
      ) : (
        <InlineAlert tone="error" title="Could not open the radio catalogue">
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={retry}>
            Try again
          </Button>
        </InlineAlert>
      )}
    </div>
  )
}

export default function DevRoadRadio() {
  useDocumentTitle(title + ' · PGMaps')
  return (
    <ToolState>
      <Load />
    </ToolState>
  )
}
