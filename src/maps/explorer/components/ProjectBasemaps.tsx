import { useState } from 'react'
import { useAtomValue, useAtomSet } from '@effect/atom-react'
import { Atom, AsyncResult } from 'effect/reactivity'
import { projectMapAtom, visibleAreaAtom } from '../state/projectBasemap'
import { projectAtom, frameAtom, unsavedAtom } from '../state/fieldNotes'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText } from '@/lib/state/results'
import { AppSelect } from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { field } from '@/components/field-notes/FieldEditors'
import { gridRange, gridSpacing } from '@/lib/fieldNotes/elevationGrid'
import { addProjectMap, withoutMap, mapBounds, mapSize, maxMaps, type ProjectMap } from '@/lib/fieldNotes/projectMaps'
import { planTiles, MAX_TILES, validBounds, type Detail } from '@/lib/fieldNotes/streetTiles'
import { ONLINE_STYLE_CREDIT } from '@/lib/fieldNotes/streetStyle'
import { downloadBlob } from '@/lib/download'

export function ProjectBasemaps() {
  const [tiled, setTiled] = useState(false)
  const [open, toggle] = useState(false),
    [page, selectPage] = useState('1'),
    [detail, select] = useState<Detail>(12)
  const p = useAtomValue(projectAtom),
    set = useAtomSet(projectAtom),
    focus = useAtomSet(frameAtom),
    dirty = useAtomSet(unsavedAtom)
  const [read, run] = useOwnedRun(projectMapAtom)
  const bounds = useAtomValue(visibleAreaAtom)
  const [error, report] = useState('')
  const count = bounds && validBounds(bounds) ? planTiles(bounds, detail).count : 0
  const step = AsyncResult.isSuccess(read) ? read.value : undefined
  const result = step && 'done' in step ? step.done : undefined
  function add(m: ProjectMap) {
    try {
      const next = addProjectMap(p, m)
      set(next)
      dirty(true)
      focus(mapBounds(m))
      run(Atom.Reset)
      report('')
    } catch (e) {
      report((e as Error).message)
    }
  }
  const maps = p.maps ?? []
  return (
    <div className="space-y-2 text-xs">
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          if (open) run(Atom.Reset)
          toggle(!open)
        }}
      >
        {open ? 'Hide offline maps' : 'Offline maps · ' + maps.length}
      </Button>
      {open && (
        <>
          {maps.map((m, i) => (
            <div key={i} className="space-y-1 rounded-lg border p-2">
              <p className="break-words font-medium">
                {m.name}
                {m.kind === 'geotiff' && m.elevation
                  ? ' · ' + gridRange(m.elevation.grid) + ' · ' + gridSpacing(m.elevation.grid)
                  : ''}
                {m.kind === 'pdf' ? ' · page ' + m.registration.page + (m.quadrants ? ' · high resolution' : '') : ''} ·{' '}
                {(mapSize(m) / 1e6).toFixed(1)} MB
              </p>
              <div className="flex flex-wrap gap-1">
                <Button
                  size="xs"
                  variant={p.activeMap === i ? 'default' : 'outline'}
                  onClick={() => {
                    set({ ...p, activeMap: i })
                    focus(mapBounds(m))
                  }}
                >
                  {p.activeMap === i ? 'Fit active map' : 'Show map'}
                </Button>
                {m.kind === 'pdf' && m.source && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      downloadBlob(new Blob([m.source!.slice().buffer], { type: 'application/pdf' }), 'Map.pdf')
                    }
                  >
                    Original PDF
                  </Button>
                )}
                <ConfirmRemoveButton
                  label={'Remove map ' + (i + 1)}
                  question="Remove this map from the project?"
                  onConfirm={() => {
                    set(withoutMap(p, i))
                    dirty(true)
                  }}
                >
                  Remove
                </ConfirmRemoveButton>
              </div>
            </div>
          ))}
          {(p.activeMap ?? -1) >= 0 && (
            <Button size="xs" variant="outline" onClick={() => set({ ...p, activeMap: -1 })}>
              Use regular basemap
            </Button>
          )}
          {!result && !read.waiting && maps.length < maxMaps && (
            <>
              <p className="font-medium">Streets in the current map view</p>
              <AppSelect
                triggerAriaLabel="Street detail"
                value={String(detail)}
                options={[
                  { value: '12', label: 'Regional · zoom 12' },
                  { value: '14', label: 'Detailed · zoom 14' },
                ]}
                onValueChange={(v) => select(Number(v) as Detail)}
              />
              <Button
                size="sm"
                disabled={!count || count > MAX_TILES}
                onClick={() => {
                  report('')
                  if (bounds) run({ bounds, detail })
                }}
              >
                Download streets
              </Button>
              <p>
                {count} tiles · {count > MAX_TILES ? 'Zoom in to use at most 512 tiles.' : '40 MB maximum.'}{' '}
                {ONLINE_STYLE_CREDIT}
              </p>
              <FileButton
                label="Attach GeoTIFF"
                accept=".tif,.tiff"
                onFiles={([file]) => {
                  report('')
                  run({ file, name: file.name, page: 1, tiled: false })
                }}
              >
                Add GeoTIFF
              </FileButton>
              <p>
                Choose a north-up image or elevation grid up to 512 MiB and 268 MP. Large maps are reduced for offline
                use. Elevation projects include numeric samples for Field. Keep the original for analysis.
              </p>
              <label className="block">
                PDF page
                <input
                  className={field}
                  type="number"
                  min="1"
                  max="8"
                  value={page}
                  onChange={(e) => selectPage(e.target.value)}
                />
              </label>
              <AppSelect
                triggerAriaLabel="PDF resolution"
                value={tiled ? 'high' : 'standard'}
                options={[
                  { value: 'standard', label: 'Standard · up to 9 MP' },
                  { value: 'high', label: 'High · 4 tiles, up to 36 MP' },
                ]}
                onValueChange={(value) => setTiled(value === 'high')}
              />
              <FileButton
                label="Attach georeferenced PDF"
                accept=".pdf"
                onFiles={(files) => {
                  report('')
                  run({ file: files[0], name: files[0].name, page: Number(page), tiled })
                }}
              >
                Add georeferenced PDF
              </FileButton>
              <p>Includes the entire original document and the registered map frame for this page.</p>
            </>
          )}
          {result && (
            <>
              <p>
                {result.name}
                {result.kind === 'geotiff' && result.elevation
                  ? ' · ' + gridRange(result.elevation.grid) + ' · ' + gridSpacing(result.elevation.grid)
                  : ''}
                {result.kind === 'pdf' && result.quadrants ? ' · 4 tiles' : ''} · {(mapSize(result) / 1e6).toFixed(1)}{' '}
                MB
              </p>
              <Button size="sm" onClick={() => add(result)}>
                Add map to project
              </Button>
            </>
          )}
          {(result || read.waiting || step) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                run(Atom.Reset)
                report('')
              }}
            >
              Cancel
            </Button>
          )}
          <p role="status">
            {error ||
              failureText(read, 'Cannot prepare this map.') ||
              (step && 'progress' in step ? step.progress : read.waiting ? 'Preparing map…' : '')}
          </p>
        </>
      )}
    </div>
  )
}
