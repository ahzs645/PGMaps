import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AppSelect } from '@/components/ui/select'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FormField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadBlob } from '@/lib/download'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { plural } from './EditorChanges'
import { campusTargets } from './campusPage'
import { markGroups, markKinds, onFloor, type MarkGroup } from './campusMarks'
import { PLAN_NOTICE, planOrder, type PlanPaper } from './floorPlan'
import { storeyName, storeysOf, venueNames, venues, type Storey } from './mapFloors'
import { planSymbols } from './planSymbols'
import { floorPlansAtom } from './state/plans'
import { campusAtom, campusSiteAtom, editedMarksAtom } from './state/web'

const NOWHERE = 'none'

/** The floors as files to print: which ones, on what paper, as a PDF or as drawings to edit. */
export default function FloorPlanDialog({ onClose }: { onClose: () => void }) {
  const { data: campus } = useRead(campusAtom)
  const [format, setFormat] = useState<'pdf' | 'svg' | 'png'>('pdf')
  const [paper, setPaper] = useState<PlanPaper>('letter')
  const { data: site } = useRead(campusSiteAtom)
  const [target, setTarget] = useState(NOWHERE)
  const [places, setPlaces] = useState(false)
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const marks = useRead(editedMarksAtom).data
  const [hidden, setHidden] = useState<ReadonlySet<MarkGroup>>(new Set())
  const [result, run] = useOwnedRun(floorPlansAtom)
  const file = settledSuccess(result)
  const failure = failureText(result, 'The floor plans could not be drawn.')
  const saved = useRef<typeof file>(undefined)
  useEffect(() => {
    if (!file || saved.current === file) return
    saved.current = file
    downloadBlob(file.blob, file.name)
  }, [file])

  const all = venues.map((venue) => ({
    venue,
    storeys: planOrder(storeysOf(venue, campus?.floors ?? [])) as Storey[],
  }))
  const ids = ['colour', 'site', ...all.flatMap(({ storeys }) => storeys)]
  const chosen = ids.filter((id) => !left.has(id))
  const toggle = (id: string) =>
    setLeft((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const row = (id: string, label: string) => (
    <ToggleRow key={id} tone="primary" label={label} active={!left.has(id)} onClick={() => toggle(id)} />
  )
  const groups = (Object.keys(markGroups) as MarkGroup[]).map((id) => ({
    id,
    // Those on the pages chosen.
    count: (marks ?? []).filter(
      (mark) =>
        markKinds[mark.kind].group === id &&
        (onFloor(mark) ? !left.has(mark.floor) : !left.has('site') || (places && !left.has('colour'))),
    ).length,
  }))
  return (
    <DialogShell
      size="md"
      title="Floor plans"
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span role="status" className="mr-auto text-sm text-muted-foreground">
            {result.waiting ? 'Drawing…' : file ? 'Downloaded ' + file.name : plural(chosen.length, 'page')}
          </span>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            disabled={!campus || !marks || !chosen.length || result.waiting}
            onClick={() =>
              run({
                storeys: chosen.filter((id): id is Storey => id !== 'site' && id !== 'colour'),
                site: !left.has('site'),
                colour: left.has('colour') ? undefined : { target, places },
                paper,
                format,
                symbols: planSymbols(marks ?? [], new Set(groups.map((g) => g.id).filter((id) => !hidden.has(id)))),
                date: new Date().toLocaleDateString('en-CA', { dateStyle: 'long' }),
              })
            }
          >
            <Download /> Download{' '}
            {format === 'pdf' ? 'PDF' : format.toUpperCase() + (chosen.length > 1 ? ' files' : '')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="File" group>
            <SegmentedControl
              size="sm"
              label="File"
              value={format}
              onChange={setFormat}
              options={[
                { value: 'pdf', label: 'PDF' },
                { value: 'png', label: 'PNG' },
                { value: 'svg', label: 'SVG' },
              ]}
            />
          </FormField>
          <FormField label="Paper" group>
            <SegmentedControl
              size="sm"
              label="Paper"
              value={paper}
              onChange={setPaper}
              options={[
                { value: 'letter', label: 'Letter' },
                { value: 'tabloid', label: 'Tabloid' },
              ]}
            />
          </FormField>
        </div>
        <FormField
          label="Pages"
          group
          hint={
            paper === 'letter' ? 'The main building has small rooms. Tabloid shows more of their numbers.' : undefined
          }
        >
          <div className="space-y-3">
            <div className="space-y-1.5">
              {row('colour', 'Campus map, in colour')}
              {!left.has('colour') && (
                <div className="grid gap-1.5 pl-3 sm:grid-cols-2">
                  <AppSelect
                    triggerAriaLabel="Point out a place"
                    value={target}
                    onValueChange={setTarget}
                    options={[
                      { value: NOWHERE, label: 'No place pointed out' },
                      ...(site ? campusTargets(site) : []).map(({ id, name, group }) => ({
                        value: id,
                        label: name,
                        group,
                      })),
                    ]}
                  />
                  <ToggleRow
                    tone="primary"
                    label="Places outdoors"
                    active={places}
                    onClick={() => setPlaces((now) => !now)}
                  />
                </div>
              )}
              {row('site', 'Campus, with its entrances')}
            </div>
            {all.map(({ venue, storeys }) => (
              <div key={venue} className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">{venueNames[venue]}</p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {storeys.map((storey) => row(storey, storeyName(storey)))}
                </div>
              </div>
            ))}
            <div className="flex gap-3">
              <TextButton onClick={() => setLeft(new Set())}>All pages</TextButton>
              <TextButton onClick={() => setLeft(new Set(ids))}>None</TextButton>
            </div>
          </div>
        </FormField>
        <FormField
          label="Places"
          group
          hint="As they are in this editor, unsaved changes too. Each page has a legend of its symbols."
        >
          <div className="grid gap-1.5 sm:grid-cols-3">
            {groups.map(({ id, count }) => (
              <ToggleRow
                key={id}
                tone="primary"
                label={markGroups[id].label + ' · ' + count}
                active={!hidden.has(id)}
                onClick={() =>
                  setHidden((now) => {
                    const next = new Set(now)
                    if (!next.delete(id)) next.add(id)
                    return next
                  })
                }
              />
            ))}
          </div>
        </FormField>
        {failure && <InlineAlert tone="error">{failure}</InlineAlert>}
        <p className="text-xs leading-5 text-muted-foreground">
          The floors and the entrances page say: “{PLAN_NOTICE}”
        </p>
      </div>
    </DialogShell>
  )
}
