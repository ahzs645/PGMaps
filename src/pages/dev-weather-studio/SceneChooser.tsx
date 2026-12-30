import { type ReactNode, useRef, useState } from 'react'
import { Bookmark, Box, Download, Map as MapIcon, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { canSave, MAX_SAVED, readSceneFile, readScenes, serializeScenes, type SavedScene } from './saved'

const storageKey = 'pgmaps-weather-studio-scenes-v1'
export type SceneActions = {
  current: () => SavedScene
  restore: (scene: SavedScene) => void
}

function readLibrary() {
  try {
    return readScenes(localStorage.getItem(storageKey))
  } catch {
    return null
  }
}

export function SceneChooser({
  actions,
  children,
  onClose,
}: {
  actions: SceneActions
  children: ReactNode
  onClose: () => void
}) {
  const [items, setItems] = useState(readLibrary)
  const [tab, setTab] = useState<'presets' | 'mine'>('presets')
  // Freeze a single coherent frame when opening the dialog, including the camera.
  const [current] = useState(() => actions.current())
  const [name, setName] = useState(current.name.slice(0, 60))
  const [pending, setPending] = useState<SavedScene | null>(null)
  const [message, setMessage] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  async function importView(input: File) {
    if (!items || reading) return
    setReading(true)
    try {
      const item = await readSceneFile(input, items)
      write([item, ...items], 'Imported “' + item.name + '”. Select it to open the scene.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not read the scene file.')
    } finally {
      setReading(false)
    }
  }
  function write(next: SavedScene[], status: string) {
    try {
      const encoded = serializeScenes(next)
      const parsed = readScenes(encoded)
      if (parsed.length !== next.length) throw new Error('Invalid settings')
      localStorage.setItem(storageKey, encoded)
      setItems(parsed)
      setPending(null)
      setMessage(status)
    } catch {
      setMessage('Could not update saved scenes. Check storage permissions and space in this browser.')
    }
  }
  const full = (items?.length ?? 0) >= MAX_SAVED
  const duplicate = !!items?.some((item) => item.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <div className="space-y-4">
      <SegmentedControl
        label="Scene library"
        value={tab}
        options={[
          { value: 'presets', label: 'Presets' },
          { value: 'mine', label: items?.length ? 'My scenes (' + items.length + ')' : 'My scenes' },
        ]}
        onChange={setTab}
      />
      {tab === 'presets' ? (
        children
      ) : items === null ? (
        <InlineAlert tone="warning">
          Storage is unavailable. To save a scene, allow this site to store data in your browser.
        </InlineAlert>
      ) : (
        <fieldset disabled={reading} className="min-w-0 space-y-4">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (full || duplicate || !name.trim() || !canSave(current.state)) return
              write([{ ...current, name: name.trim() }, ...items], 'Scene saved in this browser.')
            }}
          >
            <p className="text-xs leading-5 text-muted-foreground">
              Save the layers, map area and 3D camera in this browser. Replays remember their time. Live layers request
              fresh data when opened.
            </p>
            {!canSave(current.state) ? (
              <InlineAlert tone="warning">
                Save a built-in radar replay or return to the weather map. Local scans and station downloads stay in
                this session.
              </InlineAlert>
            ) : full ? (
              <InlineAlert>Remove a scene to save another. This browser holds up to {MAX_SAVED} scenes.</InlineAlert>
            ) : (
              <div className="flex items-end gap-2">
                <FormField label="Scene name" className="min-w-0 flex-1">
                  <input
                    className={FORM_INPUT_CLASS}
                    value={name}
                    maxLength={60}
                    autoComplete="off"
                    onChange={(e) => {
                      setName(e.target.value)
                      setMessage('')
                    }}
                  />
                </FormField>
                <Button type="submit" disabled={duplicate || !name.trim()}>
                  <Bookmark />
                  Save view
                </Button>
              </div>
            )}
            <p role="status" className="text-xs text-muted-foreground">
              {message || (duplicate ? 'Choose a different name.' : '')}
            </p>
          </form>
          <div className="divide-y">
            {items.map((item) => {
              const Icon = item.state.view === 'map' ? MapIcon : Box
              return (
                <div key={item.name} className="flex min-w-0 items-center gap-2 py-2">
                  <TextButton
                    className="min-w-0 flex-1 justify-start py-1.5"
                    tone="accent"
                    onClick={() => {
                      actions.restore(item)
                      onClose()
                    }}
                  >
                    <Icon size={16} className="shrink-0" />
                    <span className="truncate">{item.name}</span>
                  </TextButton>
                  {pending !== item && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={'Download ' + item.name}
                      title="Download scene settings"
                      onClick={() =>
                        downloadText(
                          serializeScenes([item]),
                          'pgmaps-' +
                            (item.name
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-')
                              .replace(/^-|-$/g, '') || 'weather') +
                            '-scene.json',
                          'application/json',
                        )
                      }
                    >
                      <Download />
                    </Button>
                  )}
                  {pending === item ? (
                    <>
                      <TextButton onClick={() => setPending(null)}>Cancel</TextButton>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() =>
                          write(
                            items.filter((s) => s !== item),
                            'Scene removed.',
                          )
                        }
                      >
                        Remove
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={'Remove ' + item.name}
                      title="Remove scene"
                      onClick={() => setPending(item)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
          <input
            aria-label="Weather Studio scene file"
            hidden
            type="file"
            accept=".json,application/json"
            ref={file}
            onChange={(event) => {
              const chosen = event.target.files?.[0]
              event.target.value = ''
              if (chosen) void importView(chosen)
            }}
          />
          <TextButton disabled={full} onClick={() => file.current?.click()}>
            <Upload size={14} /> {reading ? 'Reading scene…' : 'Import scene'}
          </TextButton>
        </fieldset>
      )}
    </div>
  )
}
