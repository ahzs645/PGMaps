import { useLayoutEffect, useRef, useState } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { Download, FolderOpen, Save, Trash2 } from 'lucide-react'
import { downloadProjectJson, exportProjectJson, importProjectFile } from '@pgmaps/geo-toolkit/projects'
import { Button } from '@/components/ui/button'
import { FormField, FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import type { MapRef } from '@/components/ui/map'
import { readGeoFile } from '@/lib/geoFileImport'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { useRead } from '@/lib/state/web/hooks'
import {
  footprintImport,
  inventoryCsv,
  OLDER_SAVES_KEY,
  olderStudioProjects,
  studioCodec,
  studioFeatures,
  type StudioProject,
} from './project'
import { panelToggle } from './panels'
import {
  adoptAtom,
  adoptedAllAtom,
  openProjectAtom,
  removeProjectAtom,
  savedNamesAtom,
  saveProjectAtom,
} from './state/library'
import { MAX_GEOMETRY_BYTES } from './validation'
import type { Study, UrbanScenario } from './types'
import type { UrbanView } from './views'

const fileClass =
  'w-full min-w-0 text-xs file:mr-2 file:rounded-md file:border file:bg-secondary file:px-2 file:py-2 file:text-foreground'

interface FilesProps {
  project: StudioProject
  mapRef: ReadonlyRef<MapRef>
  study: Study
  baseline: boolean
  view: UrbanView
  terrainNote?: string
  suspended: boolean
  onName: (name: string) => void
  onLoad: (project: StudioProject) => void
  onSaved: (project: StudioProject) => void
  onInventory: (scenario: UrbanScenario) => void
}

export function ProjectFiles({
  project,
  mapRef,
  study,
  baseline,
  view,
  terrainNote,
  suspended,
  onName,
  onLoad,
  onSaved,
  onInventory,
}: FilesProps) {
  const names = useRead(savedNamesAtom)
  const saved = names.data ?? []
  const save = useAtomSet(saveProjectAtom, { mode: 'promise' })
  const open = useAtomSet(openProjectAtom, { mode: 'promise' })
  const remove = useAtomSet(removeProjectAtom, { mode: 'promise' })
  const adopt = useAtomSet(adoptAtom, { mode: 'promise' })
  const adoptedAll = useAtomSet(adoptedAllAtom, { mode: 'promise' })
  const [choice, setChoice] = useState('')
  const picked = saved.includes(choice) ? choice : (saved[0] ?? '')
  const [unreadable, setUnreadable] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const { name, scenario, street } = project
  // Reads and captures can outlive a view, an undo, a drawing or a new project.
  const revision = useRef(0)
  useLayoutEffect(
    () => () => {
      revision.current++
    },
    [name, scenario, street, project.colorMode, project.areas, baseline, view, suspended, terrainNote],
  )
  function failure(reason: unknown) {
    const message = reason instanceof Error ? reason.message : 'Unable to complete this operation.'
    setError(
      /quota/i.test(message) || (reason instanceof DOMException && reason.name === 'QuotaExceededError')
        ? 'Browser storage is full. Export a JSON file to keep this project.'
        : message,
    )
  }
  /** Copies saves kept in localStorage by an earlier version. They leave it only once all are copied. */
  async function copyOlder() {
    const storage = window.localStorage
    if (storage.getItem(OLDER_SAVES_KEY) === null) return
    const { projects, invalidCount } = olderStudioProjects(storage).inspect()
    await adopt(projects)
    setUnreadable(invalidCount > 0)
    if (!invalidCount) {
      storage.removeItem(OLDER_SAVES_KEY)
      await adoptedAll()
    }
  }
  async function local(action: 'list' | 'save' | 'load' | 'delete') {
    setNote('')
    setError('')
    setConfirmDelete(false)
    const pending = revision.current
    setBusy(true)
    try {
      if (action === 'list') await copyOlder()
      if (action === 'load') {
        const item = await open(picked)
        if (pending !== revision.current) throw Error('The study changed while the project was opening. Try again.')
        onLoad(item)
        setNote('Loaded saved project.')
      }
      if (action === 'save') {
        setChoice(await save(project))
        onSaved(project)
        void keepStoragePersistent()
        setNote('Saved on this browser.')
      }
      if (action === 'delete') {
        await remove(picked)
        setNote('Removed the local save.')
      }
    } catch (reason) {
      failure(reason)
    } finally {
      setBusy(false)
      if (action !== 'load') names.retry()
    }
  }

  async function importFile(file: File | undefined, kind: 'buildings' | 'project') {
    if (!file) return
    const pending = revision.current
    const checkCurrent = () => {
      if (pending !== revision.current)
        throw Error(
          'The study changed while the file was loading. Your edits were kept. Choose the file again to replace them.',
        )
    }
    setNote('')
    setError('')
    setBusy(true)
    try {
      if (kind === 'project') {
        if (file.size > 25_000_000) throw Error('Choose a project file up to 25 MB.')
        const next = await importProjectFile(file, studioCodec)
        checkCurrent()
        onLoad(next)
        setNote('Loaded project JSON.')
      } else {
        if (file.size > MAX_GEOMETRY_BYTES) throw Error('Choose a building file up to 10 MB.')
        const imported = footprintImport(await readGeoFile(file), scenario.floorHeightM)
        checkCurrent()
        onInventory(imported.scenario)
        const count = imported.scenario.baseline.length
        const skipped = imported.skipped
        setNote(
          `Loaded ${count} footprint${count === 1 ? '' : 's'}. Skipped ${skipped} other record${skipped === 1 ? '' : 's'}.`,
        )
      }
    } catch (reason) {
      failure(reason)
    } finally {
      setBusy(false)
    }
  }

  async function saveFile(kind: 'map' | 'geojson' | 'project' | 'csv' | 'obj' | 'dxf' | 'kml') {
    setError('')
    setNote('')
    const pending = revision.current
    const checkCurrent = () => {
      if (pending !== revision.current) throw Error('The study changed during export. Try again with the current view.')
    }
    try {
      if (kind === 'map') {
        const map = mapRef.current
        if (!map) throw Error('Open the map before capturing an image.')
        setBusy(true)
        const { downloadStudioImage } = await import('./exportImage')
        checkCurrent()
        await downloadStudioImage(map, project, study, baseline, view, terrainNote, checkCurrent)
      }
      if (kind === 'obj') {
        setBusy(true)
        const { siteModel } = await import('./siteModel')
        checkCurrent()
        downloadText(
          siteModel(study, scenario, street, baseline),
          `urban-${baseline ? 'existing' : 'proposed'}.obj`,
          'model/obj',
        )
      }
      if (kind === 'dxf' || kind === 'kml') {
        setBusy(true)
        const { siteDxf, siteKml } = await import('./siteDrawing')
        checkCurrent()
        if (kind === 'kml') {
          downloadText(
            siteKml(study, scenario, street, baseline),
            'urban-site.kml',
            'application/vnd.google-earth.kml+xml',
          )
        } else {
          downloadText(
            siteDxf(study, scenario, street, baseline),
            `urban-${baseline ? 'existing' : 'proposed'}.dxf`,
            'image/vnd.dxf',
          )
        }
      }
      if (kind === 'project') downloadProjectJson(exportProjectJson(project, studioCodec))
      if (kind === 'geojson')
        downloadText(
          JSON.stringify(studioFeatures(study, scenario, street, baseline)),
          'urban-site.geojson',
          'application/geo+json',
        )
      if (kind === 'csv')
        downloadText(inventoryCsv(study, scenario, baseline), 'urban-buildings.csv', 'text/csv;charset=utf-8')
    } catch (reason) {
      failure(reason)
    } finally {
      setBusy(false)
    }
  }

  return (
    <CollapsibleSection
      icon={FolderOpen}
      label="Project files"
      toggleProps={panelToggle('files')}
      summary={name}
      summaryWhenCollapsedOnly
      onOpenChange={(open) => {
        if (open) void local('list')
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-3 px-3 pb-3 text-xs">
        <FormField label="Project name" description="Save locally under this name. Saving again replaces that copy.">
          <input
            value={name}
            onChange={(event) => {
              onName(event.target.value)
              setNote('')
            }}
            maxLength={80}
            className={FORM_INPUT_CLASS}
          />
        </FormField>
        {unreadable && (
          <InlineAlert tone="warning">
            Some older saves in this browser are unreadable. The readable ones were copied to this list, and the
            originals were left as they are.
          </InlineAlert>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" className="gap-1 px-1" onClick={() => void local('save')} disabled={!name.trim()}>
            <Save />
            Save project
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="gap-1 px-1"
            onClick={() => void saveFile('project')}
            disabled={!name.trim()}
          >
            <Download />
            Export project JSON
          </Button>
        </div>
        {saved.length > 0 && (
          <>
            <SelectField
              label="Saved on this browser"
              value={picked}
              onChange={(e) => {
                setChoice(e.target.value)
                setConfirmDelete(false)
              }}
            >
              {saved.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </SelectField>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button size="sm" variant="outline" onClick={() => void local('load')}>
                <FolderOpen />
                Load project
              </Button>
              {confirmDelete ? (
                <>
                  <TextButton onClick={() => setConfirmDelete(false)}>Cancel</TextButton>
                  <TextButton tone="danger" onClick={() => void local('delete')}>
                    Confirm removal
                  </TextButton>
                </>
              ) : (
                <TextButton tone="danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="size-3.5" />
                  Remove save
                </TextButton>
              )}
            </div>
          </>
        )}
        <FormField
          label="Import project JSON"
          description="Opening a project replaces the current plan and street. Save your edits first."
        >
          <input
            type="file"
            className={fileClass}
            accept=".json"
            onChange={(event) => {
              void importFile(event.target.files?.[0], 'project')
              event.target.value = ''
            }}
          />
        </FormField>
        {view !== 'street' && (
          <>
            <FormField
              label="Import building footprints"
              description="GeoJSON, KML or zipped shapefile. Replaces the site and both inventories. Include height in metres, floors and use if known."
            >
              <input
                type="file"
                className={fileClass}
                accept=".json,.geojson,.kml,.zip"
                onChange={(event) => {
                  void importFile(event.target.files?.[0], 'buildings')
                  event.target.value = ''
                }}
              />
            </FormField>
            <div className="border-t pt-2 text-muted-foreground">
              Export the {baseline ? 'existing site' : 'proposal'}. GeoJSON and KML keep whole footprints and record the
              area inside the site. {!baseline && 'Site drawings include pinned streets and the current placement. '}
              DXF and OBJ use local metres from the southwest corner of the site bounds. DXF separates outlines by
              layer. OBJ uses a flat base and outlines buildings with unknown heights and floor counts. PNG captures the
              map with credits and the visible legend, omitting controls, markers and sidebar charts.
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button size="sm" variant="outline" className="px-1" onClick={() => void saveFile('geojson')}>
                Export GeoJSON
              </Button>
              <Button size="sm" variant="outline" className="px-1" onClick={() => void saveFile('kml')}>
                Export KML
              </Button>
              <Button size="sm" variant="outline" className="px-1" onClick={() => void saveFile('csv')}>
                Building CSV
              </Button>
              <Button size="sm" variant="outline" className="px-1" onClick={() => void saveFile('map')}>
                Export map PNG
              </Button>
              <Button size="sm" variant="outline" className="col-span-2" onClick={() => void saveFile('dxf')}>
                Export site plan DXF
              </Button>
              <Button size="sm" variant="outline" className="col-span-2" onClick={() => void saveFile('obj')}>
                Export site model OBJ
              </Button>
            </div>
          </>
        )}
        <p className="leading-5 text-muted-foreground">
          Project JSON saves the site, building scenarios, floor height, colours, named comparison areas, pinned streets
          and current street profile. Map layers, analysis settings and elevation files stay out of the project.
        </p>
        {busy && <InlineAlert loading>Preparing file…</InlineAlert>}
        {(error || names.error) && <InlineAlert tone="error">{error || names.error}</InlineAlert>}
        {note && (
          <InlineAlert tone="success">
            <span role="status">{note}</span>
          </InlineAlert>
        )}
      </fieldset>
    </CollapsibleSection>
  )
}
