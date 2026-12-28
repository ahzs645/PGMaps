import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, Box, Download, Focus, Printer, Route, X } from 'lucide-react'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { textColumn } from '@/components/map/tableColumns'
import { Button } from '@/components/ui/button'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ZoomablePreview } from '@/components/ui/picture-preview'
import { ResultRow } from '@/components/ui/result-list'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { useIsMobile } from '@/hooks/useIsMobile'
import { downloadBlob } from '@/lib/download'
import { useRead } from '@/lib/state/web/hooks'
import type { Campus, Place } from './campus'
import { placeDescription } from './modelNumbers'
import { entryName, entryType, findEntries, guidePlace, type GuideEntry, type GuidePacket } from './guide'
import { guideAtom, guideIdle } from './state/web'

const sheets = [
  { label: 'Directory', value: 'directory' },
  { label: 'Site plan', value: 'site' },
] as const
const columns = [
  textColumn<GuideEntry>('code', 'Key', (e) => e.code, { width: 75 }),
  textColumn('kind', 'Type', entryType),
  textColumn('name', 'Name', entryName, { width: 285 }),
]
const svgType = { mime: 'image/svg+xml', extension: 'svg', description: 'Vector campus guide' }

export function useGuide(campus: Campus, active: boolean, initial: keyof GuidePacket, collapse: () => void) {
  const { data, error, retry } = useRead(active ? guideAtom : guideIdle)
  const [page, setPage] = useState(initial)
  const [selected, setSelected] = useState('')
  const [query, setQuery] = useState('')
  const [detail, setDetail] = useState(false)
  const mobile = useIsMobile()
  const sheet = data?.[page]
  const entry = sheet?.entries.find((e) => e.id === selected)
  const place = entry && guidePlace(entry, campus.directory)
  const rows = useMemo(() => (sheet ? findEntries(sheet.entries, query) : []), [sheet, query])
  function pick(id: string) {
    setSelected(id)
    setDetail(!!id && mobile)
    if (id) collapse()
  }
  function change(next: keyof GuidePacket) {
    if (next === page) return
    setPage(next)
    setQuery('')
    if (entry?.kind !== 'building') setSelected('')
    setDetail(false)
  }
  const sources = useMemo(
    () =>
      sheet
        ? [
            defineTableSource({
              id: 'guide',
              label: 'Campus directory',
              rows,
              columns,
              getRowId: (row: GuideEntry) => row.id,
            }),
          ]
        : [],
    [rows, sheet],
  )
  const table = useMapTable({
    sources,
    inlineButton: true,
    url: false,
    flyOnSelect: false,
    selectedRowId: entry?.id,
    onSelectRow: (row: GuideEntry) => pick(row.id),
  })
  const render = campus.renderIndoorGuide
  const file = useMemo(() => (sheet && render ? render(sheet) : ''), [sheet, render])
  const blob = () => new Blob([file], { type: svgType.mime })
  return {
    page,
    change,
    sheet,
    rows,
    query,
    setQuery,
    entry,
    pick,
    detail,
    setDetail,
    place,
    table,
    render,
    file,
    blob,
    retry,
    error: !render
      ? 'Rebuild the campus viewer to enable the directory.'
      : error
        ? 'The campus guide could not be loaded.'
        : undefined,
  }
}
type Guide = ReturnType<typeof useGuide>

export function GuidePanel({ guide: g }: { guide: Guide }) {
  const name = g.page === 'directory' ? 'UNBC main building directory.svg' : 'UNBC campus overview.svg'
  return (
    <>
      <SidebarSection title="Campus guide" icon={BookOpen} actions={g.table.button} className="space-y-3">
        <SearchInput
          icon
          aria-label="Search campus guide"
          placeholder="Building, service or theatre"
          value={g.query}
          onChange={(event) => g.setQuery(event.target.value)}
          onClear={() => g.setQuery('')}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && g.rows.length === 1) g.pick(g.rows[0].id)
          }}
        />
        {g.file && (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline" size="xs" onClick={() => window.print()}>
              <Printer /> Print / PDF
            </Button>
            <Button variant="outline" size="xs" onClick={() => downloadBlob(g.blob(), name)}>
              <Download /> SVG
            </Button>
            <SaveAsButton size="xs" suggestedName={name} fileType={svgType} content={g.blob} />
          </div>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {g.sheet?.credit}. Select a number or letter on the diagram. Only matched rooms open directions.
        </p>
      </SidebarSection>
      {g.sheet && g.rows.length === 0 && (
        <p role="status" className="p-4 text-sm">
          No matches on this sheet.
        </p>
      )}
      {(['building', 'place', 'theatre'] as const).map((kind) => {
        const items = g.rows.filter((r) => r.kind === kind)
        return (
          items.length > 0 && (
            <SidebarSection
              key={kind}
              title={{ building: 'Buildings', place: 'Services', theatre: 'Lecture theatres' }[kind]}
            >
              {items.map((e) => (
                <ResultRow
                  key={e.id}
                  selected={e.id === g.entry?.id}
                  onClick={() => g.pick(e.id)}
                  title={entryName(e)}
                  leading={<span className="min-w-6 text-center text-sm font-bold tabular-nums">{e.code}</span>}
                />
              ))}
            </SidebarSection>
          )
        )
      })}
    </>
  )
}

// The only markup accepted here is the toolkit's static SVG output. A PDF,
// external SVG or user-supplied HTML is never mounted in the document.
function Drawing({ source, pick }: { source: string; pick?: (id: string) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const action = useRef(pick)
  useLayoutEffect(() => {
    action.current = pick
  })
  useLayoutEffect(() => {
    const root = host.current!
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement
    if (svg.localName !== 'svg') throw Error('Invalid guide drawing')
    const before = root.contains(document.activeElement) ? document.activeElement?.getAttribute('data-guide-id') : null
    function activate(event: Event) {
      const id = (event.target as Element).closest('[data-guide-id]')?.getAttribute('data-guide-id')
      if (id) action.current?.(id)
    }
    svg.addEventListener('click', activate)
    svg.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        activate(event)
      }
    })
    root.replaceChildren(svg)
    if (before)
      svg
        .querySelector<SVGGElement>('[role="button"][data-guide-id="' + CSS.escape(before) + '"]')
        ?.focus({ preventScroll: true })
    return () => {
      svg.removeEventListener('click', activate)
    }
  }, [source])
  return (
    <div
      ref={host}
      className="h-full w-full select-none [&>svg]:h-full [&>svg]:w-full [&_g[data-guide-id]:hover]:opacity-75"
    />
  )
}

function PrintGuide({ file }: { file: string }) {
  return createPortal(
    <div className="campus-print" aria-hidden="true">
      <style>{`
    .campus-print { display: none }
    @media print {
      @page { size: 14in 8.5in; margin: 0 }
      html, body { margin:0 !important; width:100% !important; height:100% !important; overflow:visible !important }
      body > :not(.campus-print) { display:none !important }
      .campus-print { display:block; width:100%; height:100%; print-color-adjust:exact }
    }
  `}</style>
      <Drawing source={file} />
    </div>,
    document.body,
  )
}

export function GuideDrawing({
  guide: g,
  buildings,
  available,
  openPlace,
  openBuilding,
}: {
  guide: Guide
  buildings: string[]
  available: boolean
  openPlace: (place: Place, directions: boolean) => void
  openBuilding: (id: string) => void
}) {
  const { entry, place, sheet, render, detail, page } = g
  const mobile = useIsMobile()
  const scene = useMemo(() => {
    if (!render || !sheet) return ''
    let frame: number[] | undefined
    if (detail && entry) {
      const [x, y] = entry.point
      const width = entry.kind === 'building' ? 245 : 138
      const height = mobile ? width * 1.04 : width * 0.68
      frame = [x - width / 2, y - height / 2, width, height]
    } else if (mobile) frame = page === 'directory' ? [101, 132, 748, 375] : [75, 46, 900, 521]
    return render(sheet, { interactive: true, selected: entry?.id, portrait: mobile && !detail, frame })
  }, [detail, entry, mobile, page, sheet, render])
  if (g.error)
    return (
      <div className="absolute inset-0 grid place-content-center p-4">
        <InlineAlert tone="error" title={g.error}>
          <TextButton onClick={g.retry}>Retry</TextButton>
        </InlineAlert>
      </div>
    )
  if (!scene)
    return (
      <p role="status" className="grid h-full place-items-center">
        Opening guide…
      </p>
    )
  const building = entry?.kind === 'building' ? entry.code.padStart(2, '0') : ''
  const matched = building && buildings.includes(building)
  return (
    <div className="absolute inset-x-0 bottom-0 top-16 md:top-14 flex flex-col gap-2 p-2 pt-1 md:px-3 md:pb-3">
      <PrintGuide file={g.file} />
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          label="Guide sheet"
          value={page}
          options={sheets}
          fullWidth={false}
          variant="solid"
          className="border bg-background"
          onChange={g.change}
        />
        {entry && (
          <Button variant="outline" size="sm" onClick={() => g.setDetail(!detail)}>
            <Focus />
            {detail ? 'Show all' : 'Focus'}
          </Button>
        )}
        <span className="ml-auto hidden text-xs text-muted-foreground md:inline">{sheet?.credit}</span>
      </div>
      {entry && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-background p-2 text-sm">
          <div className="min-w-40 flex-1 max-sm:basis-full" role="status">
            <strong>
              {entry.code} · {entryName(entry)}
            </strong>
            <div className="text-xs text-muted-foreground">
              {place
                ? place.name + ' · Floor ' + place.floor + ' · ' + placeDescription(place)
                : matched
                  ? building === '14'
                    ? 'CAD exterior · West entrance'
                    : 'Building ' + building
                  : 'Guide only · No confirmed indoor link'}
            </div>
          </div>
          {(matched || place) && (
            <Button
              size="sm"
              variant="outline"
              disabled={!available}
              onClick={() => (place ? openPlace(place, false) : openBuilding(building))}
            >
              <Box />
              Open 3D
            </Button>
          )}
          {place && (
            <Button size="sm" disabled={!available} onClick={() => openPlace(place, true)}>
              <Route />
              Directions
            </Button>
          )}
          <Button size="icon-xs" variant="ghost" aria-label="Clear guide selection" onClick={() => g.pick('')}>
            <X />
          </Button>
        </div>
      )}
      <ZoomablePreview
        title="UNBC campus guide"
        className="min-h-0 flex-1"
        stageClassName="bg-white"
        wheel="zoom"
        open={g.blob}
        resetKey={page + (detail ? entry?.id : '')}
        toolbarStart={
          <span className="text-xs font-medium">
            {page === 'directory' ? 'Main building directory' : 'Campus overview'}
          </span>
        }
      >
        <Drawing source={scene} pick={g.pick} />
      </ZoomablePreview>
    </div>
  )
}
