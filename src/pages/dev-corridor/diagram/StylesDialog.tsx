import { useState } from 'react'
import { ArrowDownToLine, Check, Files, Save, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { CheckboxField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import { titleFileStem } from '@/lib/documentTitle'
import type { Diagram } from './useDiagram'
import {
  applyPreset,
  basicStyle,
  sectionKeys,
  sectionNames,
  styleBook,
  type SavedStyle,
  type StyleSection,
} from './model'
import { applying, applyStyle, styleEntry } from './settings'
import { presets, preset } from './palettes'
import { NameField, FileButton, Hint, Section } from './Fields'
import { StyleSample, StyleTile } from './StyleTiles'

const download = (list: SavedStyle[]) =>
  downloadText(
    JSON.stringify(list, null, 2),
    titleFileStem(list.length === 1 ? list[0].name : 'diagram-styles', 'diagram-style') + '.style.json',
    'application/json',
  )
function addCopies(current: SavedStyle[], incoming: SavedStyle[]) {
  if (current.length + incoming.length > 80)
    throw Error('This device can hold 80 diagram styles. Export or remove styles before adding more.')
  const result = [...current]
  for (const entry of incoming) {
    let name = entry.name,
      n = 2
    while (result.some((v) => v.name === name)) name = entry.name.slice(0, 94) + ' ' + n++
    result.push({ ...entry, name })
  }
  return result
}
export function StylesDialog({ d }: { d: Diagram }) {
  const [filter, choose] = useState<'all' | 'light' | 'dark' | 'saved'>('all')
  const [name, rename] = useState(preset(d.p.style.preset).name)
  const [confirm, ask] = useState('')
  const [sections, select] = useState<StyleSection[]>(sectionKeys)
  const [advanced, expand] = useState(false)
  const [replace, overwrite] = useState(false)
  const saved = d.library.data?.styles ?? []
  const current = styleEntry(d.p, name.trim() || 'Diagram', sections)
  const existing = saved.find((e) => e.name === name.trim())
  async function add(styles: SavedStyle[]) {
    await d.saveStyles(addCopies(saved, styles))
    choose('saved')
  }
  function save() {
    return d.run(() => add([current]))
  }
  function apply(entry: SavedStyle) {
    d.change((p) => applyStyle(p, entry, sections))
    d.dialog(null)
  }
  return (
    <DialogShell
      title="Diagram styles"
      subtitle="Apply a palette without changing your site or camera."
      size="lg"
      onClose={() => d.dialog(null)}
    >
      <div className="sd-dialog">
        <SegmentedControl
          label="Style filter"
          value={filter}
          onChange={choose}
          options={[
            { value: 'all', label: 'All 27' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'saved', label: 'Saved (' + saved.length + ')' },
          ]}
        />
        <div className="sd-row">
          <Button size="xs" variant="ghost" aria-expanded={advanced} onClick={() => expand(!advanced)}>
            Choose settings · {sections.length} of {sectionKeys.length}
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={!sections.length}
            onClick={() =>
              apply({ format: 'pgmaps-style-v1', name: 'Defaults', style: basicStyle(d.light), units: 'm' })
            }
          >
            Reset selected
          </Button>
        </div>
        {advanced && (
          <>
            <div className="sd-pair">
              {sectionKeys.map((key) => (
                <CheckboxField
                  key={key}
                  label={sectionNames[key]}
                  checked={sections.includes(key)}
                  onCheckedChange={(on) => select((old) => (on ? [...old, key] : old.filter((v) => v !== key)))}
                />
              ))}
            </div>
            <div className="sd-buttons">
              <Button size="xs" variant="outline" onClick={() => select(sectionKeys)}>
                All settings
              </Button>
              <Button size="xs" variant="outline" onClick={() => select([])}>
                Clear
              </Button>
            </div>
            <Hint>
              {sections.length
                ? 'Apply, save or reset only the selected groups. The project keeps its site, date, weather and objects.'
                : 'Choose at least one group to continue.'}
            </Hint>
          </>
        )}
        {filter !== 'saved' ? (
          <div className="sd-tiles sd-gallery">
            {presets
              .filter((look) => filter === 'all' || look.night === (filter === 'dark'))
              .map((look) => (
                <StyleTile
                  key={look.id}
                  look={look}
                  active={d.p.style.preset === look.id}
                  disabled={!sections.length}
                  onClick={() =>
                    apply({ format: 'pgmaps-style-v1', name: look.name, style: applyPreset(d.p.style, look) })
                  }
                />
              ))}
          </div>
        ) : (
          <>
            {saved.length === 0 && <Hint>Save your first style below or import a PGMaps style file.</Hint>}
            {saved.map((entry, i) => (
              <div key={i} className="sd-row sd-saved">
                <StyleSample ink={entry.style.ink} landUse={entry.style.show.landUse} />
                <div className="min-w-24 flex-1">
                  <NameField
                    label="Saved style name"
                    name={entry.name}
                    others={saved.map((e) => e.name)}
                    change={(name) => d.run(() => d.saveStyles(saved.map((v, j) => (j === i ? { ...v, name } : v))))}
                  />
                  {entry.sections && entry.sections.length < sectionKeys.length && (
                    <Hint>{entry.sections.map((k) => sectionNames[k]).join(' · ')}</Hint>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!applying(entry, sections).length}
                  onClick={() => apply(entry)}
                >
                  <Check /> Apply
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Duplicate style"
                  onClick={() => d.run(() => add([entry]))}
                >
                  <Files />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label="Download style" onClick={() => download([entry])}>
                  <ArrowDownToLine />
                </Button>
                {confirm === entry.name ? (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      d.run(async () => {
                        await d.saveStyles(saved.filter((_, j) => j !== i))
                        ask('')
                      })
                    }
                  >
                    Confirm delete
                  </Button>
                ) : (
                  <Button size="icon-sm" aria-label="Delete style" variant="ghost" onClick={() => ask(entry.name)}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
          </>
        )}
        <Section title="Current settings">
          <div className="sd-buttons">
            <input
              aria-label="Style name"
              className={FORM_INPUT_CLASS + ' min-w-32 flex-1'}
              maxLength={100}
              value={name}
              onChange={(e) => {
                rename(e.target.value)
                overwrite(false)
              }}
            />
            <Button
              size="sm"
              disabled={!sections.length || !name.trim() || d.busy || !!d.library.error || d.library.loading}
              onClick={save}
            >
              <Save /> {existing ? 'Save copy' : 'Save style'}
            </Button>
            {existing && (
              <Button
                size="sm"
                variant="outline"
                disabled={d.busy || !sections.length}
                onClick={() =>
                  replace
                    ? d.run(async () => {
                        await d.saveStyles(saved.map((v) => (v === existing ? current : v)))
                        choose('saved')
                        overwrite(false)
                      })
                    : overwrite(true)
                }
              >
                {replace ? 'Confirm overwrite' : 'Overwrite'}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={!sections.length} onClick={() => download([current])}>
              <ArrowDownToLine /> Download
            </Button>
            <FileButton
              accept=".json"
              choose={(file) =>
                d.run(async () => {
                  const data = await d.readJson(file)
                  const result = styleBook.safeParse(Array.isArray(data) ? data : [data])
                  if (!result.success || !result.data.length) throw Error('Choose a PGMaps diagram style file.')
                  await add(result.data)
                })
              }
            >
              <Upload /> Import
            </FileButton>
            {saved.length > 0 && (
              <Button size="sm" variant="outline" onClick={() => download(saved)}>
                Download saved styles
              </Button>
            )}
          </div>
          <Hint>Named styles live in this browser. A duplicate name creates a numbered copy.</Hint>
          {(d.message || d.library.error) && <span role="alert">{d.message || d.library.error}</span>}
        </Section>
      </div>
    </DialogShell>
  )
}
