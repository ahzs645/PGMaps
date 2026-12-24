import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AppSelect } from '@/components/ui/select'
import { DialogShell } from '@/components/ui/dialog-shell'
import { DisclosureRow } from '@/components/ui/disclosure'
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
import { OverheadMapOptions } from './OverheadMapOptions'
import { planMaps } from './planMaps'
import { planSymbols } from './planSymbols'
import { floorPlansAtom, type CampusChoices } from './state/plans'
import { campusAtom, campusSiteAtom, editedMarksAtom } from './state/web'

const NOWHERE = 'none'
const campusMaps = ['colour', 'overhead'] as const
type CampusMap = (typeof campusMaps)[number]
/** The campus plan's maps, by their group. They are for those who ask: none is chosen at first. */
const planGroups = [...new Set(planMaps.map(({ group }) => group))].map((group) => ({
  group,
  maps: planMaps.filter((map) => map.group === group).map(({ id, title }) => ({ id: 'plan-' + id, title })),
}))
const planIds = planGroups.flatMap(({ maps }) => maps.map(({ id }) => id))

/** The floors as files to print: which ones, on what paper, as a PDF or as drawings to edit. */
export default function FloorPlanDialog({ onClose }: { onClose: () => void }) {
  const { data: campus } = useRead(campusAtom)
  const [format, setFormat] = useState<'pdf' | 'svg' | 'png'>('pdf')
  const [paper, setPaper] = useState<PlanPaper>('letter')
  const { data: site } = useRead(campusSiteAtom)
  const [choices, setChoices] = useState<Record<CampusMap, CampusChoices>>({ colour: {}, overhead: {} })
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set(planIds))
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
  const ids = ['colour', 'overhead', 'site', ...all.flatMap(({ storeys }) => storeys), ...planIds]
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
        (onFloor(mark)
          ? !left.has(mark.floor)
          : !left.has('site') || campusMaps.some((id) => choices[id].places && !left.has(id))),
    ).length,
  }))
  const symbols = planSymbols(marks ?? [], new Set(groups.map((g) => g.id).filter((id) => !hidden.has(id))))
  const date = new Date().toLocaleDateString('en-CA', { dateStyle: 'long' })
  const choose = (id: CampusMap, change: CampusChoices) =>
    setChoices((now) => ({ ...now, [id]: { ...now[id], ...change } }))
  const pointedOut = (id: CampusMap) => (
    <AppSelect
      triggerAriaLabel="Point out a place"
      value={choices[id].target ?? NOWHERE}
      onValueChange={(target) => choose(id, { target })}
      options={[
        { value: NOWHERE, label: 'No place pointed out' },
        ...(site ? campusTargets(site) : []).map(({ id, name, group }) => ({ value: id, label: name, group })),
      ]}
    />
  )
  const shows = (id: CampusMap, what: 'places' | 'entrances', label: string) => (
    <ToggleRow
      tone="primary"
      label={label}
      active={!!choices[id][what]}
      onClick={() => choose(id, { [what]: !choices[id][what] })}
    />
  )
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
                storeys: all.flatMap(({ storeys }) => storeys).filter((id) => !left.has(id)),
                site: !left.has('site'),
                colour: left.has('colour') ? undefined : choices.colour,
                overhead: left.has('overhead') ? undefined : choices.overhead,
                maps: planMaps.map(({ id }) => id).filter((id) => !left.has('plan-' + id)),
                paper,
                format,
                symbols,
                date,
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
                { value: 'legal', label: 'Legal' },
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
                  {pointedOut('colour')}
                  {shows('colour', 'places', 'Places outdoors')}
                </div>
              )}
              {row('overhead', 'Overhead campus map, as UNBC draws it')}
              {!left.has('overhead') && (
                <div className="space-y-1.5 pl-3">
                  <div className="grid gap-1.5 sm:grid-cols-3">
                    {pointedOut('overhead')}
                    {shows('overhead', 'entrances', 'Entrances')}
                    {shows('overhead', 'places', 'Places outdoors')}
                  </div>
                  <OverheadMapOptions
                    overhead={choices.overhead}
                    paper={paper}
                    date={date}
                    symbols={choices.overhead.places ? symbols : undefined}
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
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                From UNBC’s campus plan for 2040, and the land around the campus
              </p>
              {planGroups.map(({ group, maps }) => {
                const on = maps.filter(({ id }) => !left.has(id)).length
                return (
                  <DisclosureRow
                    key={group}
                    title={group + ' · ' + (on ? on + ' of ' + maps.length : plural(maps.length, 'map'))}
                  >
                    <div className="grid gap-1.5 sm:grid-cols-2">{maps.map(({ id, title }) => row(id, title))}</div>
                  </DisclosureRow>
                )
              })}
            </div>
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
