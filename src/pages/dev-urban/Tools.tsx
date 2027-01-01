import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, LayoutGrid } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SearchInput } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { ExternalLink } from '@/components/ui/text-button'
import { normalizeBoundarySearchText as normalize } from '@/lib/studyArea/searchIndex'
import { studioPanels, type PanelKey } from './panels'
import { urbanViews, type UrbanView } from './views'

const descriptions: Record<UrbanView, string> = {
  plan: 'Draw buildings, adjust floors and inspect shadows.',
  scan: 'Compare buildings and explore nearby services.',
  street: 'Arrange zones and preview the street at eye level.',
  landform: 'Draw elevation profiles and export contours.',
}

const viewTerms: Record<UrbanView, string> = {
  plan: 'footprints height section 3D LiDAR roofs floor uses ranges mixed program year',
  scan: 'form use density floor area ratio FAR ground coverage trees parks CSV',
  street:
    'cross section road profile lanes sidewalk cycle parking right of way axonometric perspective print scale PDF DXF CAD',
  landform:
    'terrain slope aspect position ridge hollow TPI depression storage surface relief water level LiDAR DEM GeoTIFF 3D',
}

const groups = {
  'Land and buildings': [
    ['LiDAR buildings', '/dev/lidar/buildings/', 'roofs heights 3D models'],
    ['BC Assessment', '/bc-assessment', 'property assessed values year built'],
    ['ParcelMap', '/misc?tab=parcelmap', 'parcels public land lots'],
    ['Census', '/misc?tab=census', 'population people households'],
    ['Density Lab', '/density-lab', 'regional comparison'],
  ],
  'Travel and streets': [
    ['Walkability', '/misc?tab=walkability', 'pedestrian walking score'],
    ['Walk and cycle routes', '/dev/flatten/pg', 'flatten walking cycling bike hills grades'],
    ['Travel times', '/dev/transit', 'isochrones walking bus transit schedule'],
    ['Transit routes', '/pgdata?tab=transit', 'bus stops shelters'],
    ['Road design', '/dev/forestry/road-design', 'forestry alignment profile cross section cut fill'],
  ],
  Environment: [
    ['Parks and trails', '/pgdata?tab=parks', 'trees amenities recreation flood hazards'],
    ['Tree canopy', '/dev/lidar/canopy/', 'LiDAR heights density'],
    ['Heat and shade', '/misc?tab=heatShade', 'thermal exposure'],
    ['Wind vectors', '/dev/aqmap?windBarbs=vector', 'AQMap air quality'],
    ['Viewshed and sun', '/dev/viewshed', 'terrain visibility skyline solar'],
  ],
  'Maps and data': [
    ['Mission workbench', '/dev/mmgis', 'MMGIS GIS layers imagery globe'],
    ['Data table', '/dev/data', 'import records filters'],
    ['Index Lab', '/score-builder', 'score builder indicators services education'],
    ['Local DEM tools', '/dev/viewshed/terrain', 'GeoTIFF elevation terrain viewshed'],
    ['LiDAR transects', '/dev/lidar/transects/', 'point cloud cross sections'],
  ],
} as const

// Arrow keys move focus within the visible group without activating a tool.
function browseTools(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, a'))
  const index = items.findIndex((item) => item === event.target)
  if (index < 0) return
  const next: Record<string, number> = {
    ArrowUp: index - 1,
    ArrowLeft: index - 1,
    ArrowDown: index + 1,
    ArrowRight: index + 1,
    Home: 0,
    End: items.length - 1,
  }
  if (next[event.key] === undefined) return
  event.preventDefault()
  items[(next[event.key] + items.length) % items.length].focus()
}

export function StudioTools({
  view,
  onView,
  onPanel,
}: {
  view: UrbanView
  onView: (view: UrbanView) => void
  onPanel?: (view: UrbanView, panel: PanelKey) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const id = useId()
  const filtering = query.trim() !== ''
  const terms = normalize(query).split(' ').filter(Boolean)
  const matches = (text: string) => {
    if (!filtering) return true
    if (!terms.length) return false
    const words = normalize(text).split(' ')
    return terms.every((term) => words.some((word) => word.startsWith(term)))
  }
  const exact = urbanViews.find(({ label }) => normalize(label) === normalize(query))
  const views = urbanViews.flatMap((item) => {
    const { label, value } = item
    const panels = studioPanels.filter((panel) => panel.views.some((v) => v === value))
    const targets =
      filtering && !exact
        ? panels.filter((panel) => {
            const formats = panel.key === 'files' && value !== 'street' ? 'GeoJSON KML shapefile OBJ PNG DXF CAD' : ''
            return matches([panel.label, panel.terms, formats].join(' '))
          })
        : []
    if (exact && exact !== item) return []
    if (!targets.length && !matches([label, descriptions[value], viewTerms[value]].join(' '))) return []
    return [{ ...item, target: targets.length === 1 && onPanel ? targets[0] : undefined }]
  })
  const related = Object.entries(groups)
    .map(([title, links]) => ({ title, links: links.filter(([label, , aliases]) => matches(label + ' ' + aliases)) }))
    .filter(({ links }) => links.length)
  const count = views.length + related.reduce((sum, group) => sum + group.links.length, 0)
  function enterResults(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
    const items = results.current?.querySelectorAll<HTMLElement>('button, a')
    if (!items?.length) return
    event.preventDefault()
    if (event.key === 'Enter' && items.length === 1) items[0].click()
    else items[event.key === 'ArrowUp' ? items.length - 1 : 0].focus()
  }
  return (
    <DialogShell
      title="Urban tools"
      subtitle="Switch views in this project."
      size="md"
      className="h-[96dvh] workspace-sm:h-[45rem]"
      open={open}
      onOpenChange={(next) => {
        if (next) setQuery('')
        setOpen(next)
      }}
      trigger={
        <Button type="button" size="icon" variant="ghost" aria-label="Urban tools" title="Urban tools">
          <LayoutGrid aria-hidden />
        </Button>
      }
      toolbar={
        <SearchInput
          ref={search}
          icon
          placeholder="Find a tool"
          aria-label="Find a tool"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onClear={() => {
            setQuery('')
            search.current?.focus()
          }}
          onKeyDown={enterResults}
        />
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">Other PGMaps tools open in a new tab.</span>
          <ExternalLink variant="button" href="/dev">
            Dev library
          </ExternalLink>
        </div>
      }
    >
      <p role="status" className={count ? 'sr-only' : 'text-sm text-muted-foreground'}>
        {count ? `${count} ${count === 1 ? 'tool' : 'tools'}` : 'No tools match. Try buildings, services or elevation.'}
      </p>
      <div ref={results} className="space-y-4">
        {views.length > 0 && (
          <nav aria-label="Studio views" className="divide-y rounded-lg border bg-background" onKeyDown={browseTools}>
            {views.map(({ value, label, icon: Icon, target }) => (
              <ResultRow
                key={value}
                className="items-center py-2"
                title={label}
                aria-label={label}
                aria-describedby={id + value}
                meta={<span id={id + value}>{target ? 'Open ' + target.label : descriptions[value]}</span>}
                leading={<Icon aria-hidden className="size-4" />}
                selected={value === view}
                trailing={value === view && <Check aria-hidden className="size-4" />}
                onClick={() => {
                  setOpen(false)
                  if (target && onPanel) onPanel(value, target.key)
                  else onView(value)
                }}
              />
            ))}
          </nav>
        )}
        {!filtering && (
          <p className="text-xs leading-5 text-muted-foreground">
            In a map view, open <strong>Study area</strong> to set the boundary. Use <strong>Project files</strong> in
            any view to save or load a project.
          </p>
        )}
        {related.length > 0 && (
          <nav
            aria-label="Other PGMaps tools"
            onKeyDown={browseTools}
            className="grid grid-cols-2 gap-3 border-t pt-4 first:border-0 first:pt-0 workspace-sm:grid-cols-4"
          >
            {related.map(({ title, links }) => (
              <section key={title} className="flex min-w-0 flex-col items-start">
                <h3 className="mb-1 text-xs font-semibold">{title}</h3>
                {links.map(([label, href]) => (
                  <ExternalLink key={href} href={href} className="min-h-7 rounded py-1 touch:min-h-10">
                    {label}
                  </ExternalLink>
                ))}
              </section>
            ))}
          </nav>
        )}
      </div>
    </DialogShell>
  )
}
