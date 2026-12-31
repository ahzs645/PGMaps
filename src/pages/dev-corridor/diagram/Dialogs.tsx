import { lazy, Suspense, useState } from 'react'
import { ArrowDownToLine, FilePlus2, FolderOpen, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SearchPalette } from '@/components/ui/search-palette'
import { ToggleRow } from '@/components/ui/toggle-row'
import { SearchResultContent } from '@/components/ui/search-combobox'
import { titleFileStem } from '@/lib/documentTitle'
import { downloadText } from '@/lib/download'
import { DRAG_HELP } from '@/lib/three/stage'
import { NameField, FileButton, Hint, Section } from './Fields'
import { panels, type Diagram, type Panel } from './useDiagram'
import { LocationPicker } from './LocationPicker'
import { StylesDialog } from './StylesDialog'
import { presets } from './palettes'
import { itemNames, symbolGroups } from './items'
import { examples } from './examples'
import { layerNames, type Layer } from './model'
import { editable } from './state/project'
const ChooseMap = lazy(() => import('./ChooseMap'))
const ExportDialog = lazy(() => import('./ExportDialog').then((module) => ({ default: module.ExportDialog })))

const topics: Partial<Record<Panel, string>> = {
  site: 'location context map style data satellite imagery zoom terrain base north contours interval elevation radius boundary square circle thickness cut face opacity feather grid distance rings dash',
  context:
    '3D building height scale building edges land use colour color tree scale density park green water streets roads width hide unhide opacity foundation depth floodplain utilities zoning',
  sun: 'solar schedule date time zone daylight saving DST shadow analysis faces ground quality intensity opacity sky dome dash monthly path hours compass thickness equinox solstice',
  wind: 'temperature humidity model weather climate direction speed arrows automatic primary secondary animation',
  objects:
    'draw shape material edges animation textures mask import library 3D symbol text note opacity layers position size scale shadow properties',
  layers: 'manage hide isolate lock group visible',
  views: 'camera orbit zoom fit plan projection',
  settings:
    'global scale text size notes HUD defaults background image units imperial metric feet meters metres axes grid',
  style: 'theme palette colour color',
}
function Find({ d }: { d: Diagram }) {
  const [q, search] = useState('')
  const tools: { label: string; group: string; tags?: string; act: () => void }[] = [
    ...Object.entries(panels).map(([key, label]) => ({
      label,
      group: 'Editing tools',
      tags: topics[key as Panel],
      act: () => d.panelAt(key as Panel),
    })),
    ...(
      [
        ['project', 'Project files', 'save open autosave recovery download new example'],
        ['styles', 'Style library', 'save load reset colours'],
        ['location', 'Change location', 'coordinates address city search'],
        ['map', 'Pick on map', 'locate centre'],
        [
          'export',
          'Export',
          'presentation board PDF PNG JPEG orbit video time shadows analysis OBJ GLB STL DXF 3D aspect ratio resolution scale batch months compression quality',
        ],
        [
          'board',
          'A3 shadow study',
          'smart export presentation board PDF sequence seasonal comparison composite analysis three nine frames',
        ],
        ['help', 'Help & shortcuts', 'keyboard controls'],
      ] as const
    )
      .filter(([key]) => d.available || (key !== 'export' && key !== 'board'))
      .map(([key, label, tags]) => ({ label, group: 'Workspace', tags, act: () => d.dialog(key) })),
    ...examples.map(({ label, build }) => ({
      label,
      group: 'Example projects',
      tags: 'sample example project',
      act: () => d.openExample(build),
    })),
    {
      label: 'Import model or image',
      tags: '3D GLB glTF PNG JPG SVG',
      group: 'Workspace',
      act: () => {
        d.setCollection('import')
        d.panelAt('objects')
      },
    },
    ...(['line', 'area'] as const).map((key) => ({
      label: 'Draw ' + key,
      group: 'Workspace',
      act: () => {
        d.mode(key)
        d.panelAt('objects')
      },
    })),
    ...(
      [
        ['fit', 'Fit site'],
        ['top', 'Plan view'],
        ['iso', 'Isometric view'],
        ['front', 'Elevation view'],
        ['projection', 'Change projection'],
      ] as const
    )
      .filter(([id]) => !d.flat || id === 'top' || id === 'fit')
      .map(([id, label]) => ({ label, group: 'Camera', act: () => d.viewer.current?.action(id) })),
    ...d.p.views.map((view) => ({
      label: view.name,
      group: 'Saved views',
      act: () => d.viewer.current?.setPose(view.pose),
    })),
    ...d.p.items
      .filter((i) => editable(d.p, i))
      .map((i) => ({
        label: i.name,
        group: 'Select object',
        act: () => {
          d.mode('select')
          d.pick({ kind: 'items', ids: [i.id] })
        },
      })),
    ...symbolGroups.flatMap((g) =>
      g.kinds.map((kind) => ({ label: 'Add ' + itemNames[kind], group: g.name, act: () => d.insert(kind) })),
    ),
    ...(Object.keys(layerNames) as Layer[])
      .filter((key) => d.p.site.source === 'city' || !['flood', 'zones', 'mains', 'lights'].includes(key))
      .map((key) => ({
        label: (d.p.style.show[key] ? 'Hide ' : 'Show ') + layerNames[key],
        group: 'Toggle layers',
        act: () => d.toggle(key),
      })),
    ...presets.map((p) => ({ label: p.name, group: 'Palettes', act: () => d.pickPreset(p.id) })),
  ]
  const words = q.toLowerCase().trim().split(/\s+/)
  const items = tools.filter((t) =>
    words.every((word) => [t.label, t.group, t.tags].join(' ').toLowerCase().includes(word)),
  )
  return (
    <SearchPalette
      open
      onOpenChange={(open) => {
        if (!open) d.dialog(null)
      }}
      title="Find a tool"
      description="Search this diagram’s editing tools and presets"
      query={q}
      onQueryChange={search}
      placeholder="Find tools, objects, layers or styles"
      items={items}
      getKey={(_, i) => i}
      getGroup={(v) => v.group}
      onPick={(v) => v.act()}
      renderOption={(v) => <SearchResultContent title={v.label} />}
    />
  )
}
function Recovery({ d }: { d: Diagram }) {
  const [action, confirm] = useState<'enable' | 'delete' | null>(null)
  const hasCopy = d.library.data?.hasDraft
  const disabled = d.busy || !!d.library.error || d.library.loading
  function toggle() {
    if (!d.autosave && hasCopy) {
      confirm('enable')
      return
    }
    d.recover(!d.autosave)
  }
  return (
    <Section title="Recovery">
      <ToggleRow
        label="Autosave a recovery copy"
        active={d.autosave}
        disabled={!d.autosave && disabled}
        onClick={toggle}
      />
      <Hint>
        Keep one local copy after edits. Autosave turns off when you open another project or leave this page. Your named
        saves stay separate.
      </Hint>
      {d.autosave &&
        (d.recoveryError ? (
          <p role="alert">{d.recoveryError}</p>
        ) : (
          <span role="status">
            {d.savedDraft ? 'Recovery copy saved for ' + d.savedDraft + '.' : 'Saving recovery copy…'}
          </span>
        ))}
      {hasCopy &&
        !d.autosave &&
        (action ? (
          <div className="sd-buttons">
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                if (action === 'enable') d.recover(true)
                else void d.deleteDraft()
                confirm(null)
              }}
            >
              {action === 'enable' ? 'Replace recovery copy' : 'Confirm deletion'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => confirm(null)}>
              Cancel
            </Button>
          </div>
        ) : (
          <div className="sd-buttons">
            <Button size="sm" variant="outline" disabled={disabled} onClick={() => d.openSaved(null)}>
              <FolderOpen />
              Restore recovery copy
            </Button>
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => confirm('delete')}>
              <Trash2 />
              Delete recovery copy
            </Button>
          </div>
        ))}
    </Section>
  )
}
function ProjectDialog({ d }: { d: Diagram }) {
  const { p } = d
  const projects = d.library.data?.projects ?? []
  const [remove, confirm] = useState('')
  const [saved, setSaved] = useState('')
  const [replace, overwrite] = useState(false)
  const exists = projects.includes(p.name)
  function save() {
    if (exists && !replace) {
      overwrite(true)
      return
    }
    void d.run(async () => {
      await d.save(p.name, d.snapshot())
      setSaved(p.name)
      overwrite(false)
    })
  }
  return (
    <DialogShell
      title="Project and files"
      subtitle="Save a copy on this device or take a portable PGMaps file with you."
      onClose={() => d.dialog(null)}
    >
      <div className="sd-dialog">
        <Section title="Project name">
          <NameField
            label="Project name"
            name={p.name}
            change={(name) => {
              d.patch({ name })
              overwrite(false)
              setSaved('')
            }}
          />
          <div className="sd-buttons">
            <Button size="sm" onClick={save} disabled={d.busy || !!d.library.error || d.library.loading}>
              <Save />
              {replace ? 'Confirm overwrite' : 'Save on this device'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={d.busy}
              onClick={() =>
                downloadText(
                  JSON.stringify(d.snapshot()),
                  titleFileStem(p.name, 'diagram') + '.pgmaps.json',
                  'application/json',
                )
              }
            >
              <ArrowDownToLine /> Download project
            </Button>
            <FileButton accept=".json" choose={d.openFile} disabled={d.busy}>
              <FolderOpen /> Open file
            </FileButton>
          </div>
          {replace && <Hint>A project named {p.name} already exists. Confirm to replace the saved copy.</Hint>}
          {saved && <span role="status">Saved {saved} on this device.</span>}
          <Hint>
            Files include the selected site, camera, settings, edits and embedded media. The map is loaded again from
            its source. No sign-in is needed.
          </Hint>
          {d.message && <p role="alert">{d.message}</p>}
        </Section>
        <Section title="This device">
          {d.library.error ? <Hint>{d.library.error}</Hint> : !projects.length && <Hint>No saved projects yet.</Hint>}
          {projects.map((name) => (
            <div key={name} className="sd-row">
              <Button size="sm" variant="outline" className="min-w-0" onClick={() => d.openSaved(name)}>
                <FolderOpen />
                <span className="truncate">{name}</span>
              </Button>
              {remove === name ? (
                <div className="sd-buttons">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      d.run(async () => {
                        await d.save(name)
                        confirm('')
                      })
                    }
                  >
                    Confirm delete
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => confirm('')}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button size="icon-sm" variant="ghost" aria-label={'Delete ' + name} onClick={() => confirm(name)}>
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
        </Section>
        <Recovery d={d} />
        <Section title="New project">
          <div className="sd-buttons">
            <Button variant="outline" size="sm" onClick={() => d.newPage(false)}>
              <FilePlus2 /> Prince George
            </Button>
            <Button variant="outline" size="sm" onClick={() => d.newPage(true)}>
              Blank studio
            </Button>
            <Button size="sm" variant="ghost" onClick={() => d.dialog('help')}>
              Help & shortcuts
            </Button>
          </div>
          <Hint>Undo restores your last working diagram after you open another project.</Hint>
        </Section>
        <Section title="Example projects">
          <div className="sd-buttons">
            {examples.map(({ id, label, build }) => (
              <Button key={id} variant="outline" size="sm" disabled={d.busy} onClick={() => d.openExample(build)}>
                {label}
              </Button>
            ))}
          </div>
          <Hint>
            The riverfront uses city data with exaggerated heights. The courtyard and symbol sheet work offline. Open
            any example to edit a fresh copy.
          </Hint>
        </Section>
      </div>
    </DialogShell>
  )
}
function Help({ d }: { d: Diagram }) {
  return (
    <DialogShell
      title="Site diagram"
      subtitle="Study a place in three dimensions, compare shadows and prepare presentation sheets."
      onClose={() => d.dialog(null)}
    >
      <div className="sd-dialog">
        <Section title="Explore">
          <p>
            {DRAG_HELP} Scroll or pinch to zoom. Use Home to fit the site, T for a plan and + or − to zoom. Right-click
            a point or press Shift + F10 on the diagram for quick actions.
          </p>
          <p>
            Scrub the clock to compare shadows. The start, noon and end of the daylight period are clickable. Use Studio
            for month paths, terrain, layers and custom objects.
          </p>
        </Section>
        <Section title="Edit">
          <p>
            Select a building or tree for its details. Select an object to move, rotate or scale it. Shift-click to
            extend the selection. Hold Ctrl or ⌘ while dragging to duplicate.
          </p>
          <p>
            Enter finishes a drawing. Escape cancels or deselects. Delete hides a mapped feature or removes an object.
            Ctrl or ⌘ with Z undoes, Shift + Z redoes, K finds tools, and S opens project files.
          </p>
        </Section>
        <Section title="Sources and limits">
          <p>
            {d.source.data.source}. Prince George uses the same eight-kilometre sheet as Live city. Outside the city,
            OpenFreeMap and OpenStreetMap coverage varies. Tree sizes, building classes and road widths are indicative.
          </p>
          <p>
            GeoToolkit calculates the sun position and solar events for the site. The diagram does not model reflected
            light, clouds or terrain beyond the site. Wind is a directional illustration.
          </p>
          <p>
            Use this for early design and communication. Confirm elevations, structures and services against survey data
            for engineering work.
          </p>
        </Section>
      </div>
    </DialogShell>
  )
}
export function Dialogs({ d }: { d: Diagram }) {
  switch (d.modal) {
    case 'map':
      return (
        <Suspense fallback={<span role="status">Preparing map…</span>}>
          <ChooseMap d={d} />
        </Suspense>
      )
    case 'location':
      return <LocationPicker d={d} />
    case 'find':
      return <Find d={d} />
    case 'project':
      return <ProjectDialog d={d} />
    case 'help':
      return <Help d={d} />
    case 'styles':
      return <StylesDialog d={d} />
    case 'board':
    case 'export':
      return (
        <Suspense fallback={<span role="status">Preparing export…</span>}>
          <ExportDialog d={d} />
        </Suspense>
      )
    default:
      return null
  }
}
