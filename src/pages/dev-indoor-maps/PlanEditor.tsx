import { useEffect, useMemo, useState } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { useRead } from '@/lib/state/web/hooks'
import { buildingNames } from './campusPage'
import { EditorChanges, plural } from './EditorChanges'
import { AddToPlan } from './AddToPlan'
import { PlanBuildingForm } from './PlanBuildingForm'
import PlanForm from './PlanForm'
import { planTitle, revertFeature, type PlanChange } from './planDraft'
import { buildingHeats, buildingUses, planKinds, type PlanFeature } from './planLayers'
import { planMaps } from './planMaps'
import { planRows } from './planOnMap'
import { roundabout } from './planOutline'
import { planAtom, planOpenAtom, planPreviewAtom } from './state/plan'
import { letGo } from './state/planTool'
import { campusSiteAtom } from './state/web'
import { openMap, usePlanActions, type PlanActions } from './usePlanActions'
import type { PlanFile } from './usePlanFile'

export const planGroups = [...new Set(planMaps.map(({ group }) => group))]
/** Rows on show at a time. The rest are found by searching. */
const MOST = 150

/** The maps of the campus plan: chooses one, and adds, changes and removes what they show. */
export default function PlanEditor({ file, onMap }: { file?: PlanFile; onMap: () => void }) {
  const actions = usePlanActions()
  const setOpen = useAtomSet(planOpenAtom)
  useEffect(() => setOpen(true), [setOpen])
  const { error, retry } = useRead(planAtom)
  const { data: site } = useRead(campusSiteAtom)
  const { desk, act, tool, setTool, chosen, choose } = actions
  // A tap or a line half drawn does not wait for the next visit.
  useEffect(() => () => setTool((now) => ({ ...now, tap: undefined, draw: undefined })), [setTool])
  if (!desk || !file || !site)
    return error ? (
      <SidebarSection>
        <InlineAlert tone="error" title="The campus plan could not be opened">
          <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      </SidebarSection>
    ) : (
      <ListState loading loadingLabel="Opening the campus plan…" />
    )
  const { faults } = tool
  const nameOf = (id: string) => {
    const feature = desk.plan.features.find((f) => f.id === id)
    return feature ? planTitle(feature) : (buildingNames[id] ?? id)
  }
  const closeFaults = () => setTool((now) => ({ ...now, faults: undefined }))
  return (
    // Leaving a field ends its step for Undo.
    <div onBlur={() => act('settle')}>
      <EditorChanges file={file}>
        {faults && (
          <InlineAlert tone="error" title={'Not brought in: ' + faults.name}>
            <ul className="max-h-40 space-y-1 overflow-auto">
              {faults.list.slice(0, 50).map((fault, i) => (
                <li key={i}>{fault}</li>
              ))}
              {faults.list.length > 50 && <li>And {faults.list.length - 50} more.</li>}
            </ul>
            <div className="mt-2 flex flex-wrap gap-3">
              {faults.count > 0 && (
                <TextButton
                  onClick={() => {
                    faults.rest()
                    closeFaults()
                  }}
                >
                  Bring in the {faults.count === 1 ? 'other one' : `other ${faults.count}`}
                </TextButton>
              )}
              <TextButton onClick={closeFaults}>Close</TextButton>
            </div>
          </InlineAlert>
        )}
        {desk.both && (
          <InlineAlert tone="warning" title="The project’s plan changed since your edits">
            <p>
              Your changes are now on top of the newer version. Check these, changed in both:{' '}
              {desk.both.map(nameOf).join(', ')}.
            </p>
            <TextButton onClick={() => act('accept')}>Got it</TextButton>
          </InlineAlert>
        )}
      </EditorChanges>
      <SidebarSection>
        <SelectField
          label="Map"
          value={openMap(tool).id}
          onChange={(e) => {
            const { value } = e.target
            act('settle')
            // A map of the buildings alone has nothing else to list.
            const bare = !planMaps.find(({ id }) => id === value)?.layers.length
            setTool((now) => ({ ...letGo(now), map: value, show: now.show + 1, buildings: bare || undefined }))
          }}
        >
          {planGroups.map((group) => (
            <optgroup key={group} label={group}>
              {planMaps
                .filter((map) => map.group === group)
                .map(({ id, title }) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
            </optgroup>
          ))}
        </SelectField>
      </SidebarSection>
      {chosen ? (
        <PlanForm key={chosen.id} actions={actions} desk={desk} feature={chosen} onMap={onMap} />
      ) : tool.building ? (
        <PlanBuildingForm
          key={tool.building}
          actions={actions}
          desk={desk}
          site={site}
          id={tool.building}
          onMap={onMap}
        />
      ) : tool.adding || tool.draw || tool.tap ? (
        <AddToPlan actions={actions} onMap={onMap} />
      ) : (
        <>
          <SidebarSection>
            <SegmentedControl
              size="sm"
              label="Edit"
              value={tool.buildings ? 'buildings' : 'layers'}
              onChange={(value) => {
                setTool((now) => ({ ...now, buildings: value === 'buildings' ? true : undefined }))
              }}
              options={[
                { value: 'layers', label: 'On the maps' },
                { value: 'buildings', label: 'Buildings' },
              ]}
            />
          </SidebarSection>
          {tool.buildings ? (
            <Buildings ids={site.buildings.map(({ id }) => id)} actions={actions} desk={desk} />
          ) : (
            <Features actions={actions} desk={desk} choose={choose} />
          )}
        </>
      )}
    </div>
  )
}

type Desk = NonNullable<PlanActions['desk']>
type Scope = 'map' | 'all' | 'changed'

/** What the open map shows, or everything, to search and choose from. */
function Features({
  actions: { act, tool, setTool },
  desk: { plan, file },
  choose,
}: {
  actions: PlanActions
  desk: Desk
  choose: PlanActions['choose']
}) {
  const { data: preview } = useRead(planPreviewAtom)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>('map')
  const [layer, setLayer] = useState('')
  const open = openMap(tool)
  const rows = useMemo(() => planRows(open, plan), [open, plan])
  const row = scope === 'map' ? rows.find(({ id }) => id === layer) : undefined
  const changes = preview?.changes.features ?? []
  const did = new Map(changes.map((change) => [change.id, change]))
  const asked = query.trim().toLowerCase().split(/\s+/)
  const fits = (feature: PlanFeature) => {
    const { name, ref, sort, text, kind, status, id } = feature
    const words = [name, ref, sort, text, planKinds[kind].label, status, id].join(' ').toLowerCase()
    return asked.every((word) => words.includes(word))
  }
  const all =
    scope === 'map'
      ? [...new Set((row ? [row] : rows).flatMap(({ features }) => features))]
      : scope === 'all'
        ? plan.features
        : plan.features.filter(({ id }) => did.has(id))
  const found = all.filter(fits)
  const gone = scope === 'changed' ? changes.filter(({ now, was }) => !now && fits(was!)) : []
  return (
    <SidebarSection className="space-y-3">
      <Button
        size="sm"
        variant="outline"
        className="w-full"
        onClick={() => setTool((now) => ({ ...now, adding: true }))}
      >
        <Plus /> Add to the plan
      </Button>
      <SearchInput
        icon
        aria-label="Find something on the plan"
        placeholder="Name, kind or number"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      <SegmentedControl
        size="sm"
        label="Show"
        value={scope}
        onChange={setScope}
        options={[
          { value: 'map', label: 'This map' },
          { value: 'all', label: 'All maps' },
          { value: 'changed', label: 'Changed · ' + changes.length },
        ]}
      />
      {scope === 'map' && rows.length > 1 && (
        <SelectField label="Layer" value={row?.id ?? ''} onChange={(e) => setLayer(e.target.value)}>
          <option value="">All layers</option>
          {rows.map(({ id, layer: { label }, features }) => (
            <option key={id} value={id}>
              {label + ' · ' + features.length}
            </option>
          ))}
        </SelectField>
      )}
      <p role="status" className="text-xs text-muted-foreground">
        {found.length + gone.length
          ? found.length > MOST
            ? `The first ${MOST} of ${found.length}. Search to find the others.`
            : plural(found.length + gone.length, 'thing')
          : scope === 'changed' && !changes.length
            ? 'Nothing has changed.'
            : 'Nothing matches.'}
      </p>
      <div className="-mx-3">
        {found.slice(0, MOST).map((feature) => (
          <ResultRow
            key={feature.id}
            title={planTitle(feature)}
            subtitle={[
              feature.name && planKinds[feature.kind].label,
              feature.status === 'proposed' && 'Proposed',
              did.has(feature.id) && changeWords(did.get(feature.id)!),
            ]
              .filter(Boolean)
              .join(' · ')}
            trailing={feature.ref}
            onClick={() => choose({ id: feature.id }, roundabout(feature))}
          />
        ))}
        {gone.map(({ id, was }) => (
          <div key={id} className="flex items-center gap-2 px-3 py-3 text-sm">
            <span className="min-w-0 flex-1 text-muted-foreground line-through">{planTitle(was!)}</span>
            <TextButton onClick={() => act({ edit: (now) => revertFeature(now, file, id) })}>Put back</TextButton>
          </div>
        ))}
      </div>
    </SidebarSection>
  )
}
export const changeWords = ({ did, parts }: PlanChange) =>
  did === 'edited' ? 'Changed ' + parts : { added: 'Added', moved: 'Moved', removed: 'Removed' }[did]

/** Every building, with what it is for and how it is heated. */
function Buildings({ ids, actions: { choose }, desk: { plan } }: { ids: string[]; actions: PlanActions; desk: Desk }) {
  return (
    <SidebarSection>
      <div className="-mx-3 -my-2">
        {[...ids].sort().map((id) => {
          const { use, heat } = plan.buildings[id] ?? {}
          return (
            <ResultRow
              key={id}
              title={buildingNames[id] ?? 'Building ' + id}
              subtitle={
                [use && buildingUses[use], heat && buildingHeats[heat]].filter(Boolean).join(' · ') || 'Not set'
              }
              trailing={id}
              onClick={() => choose({ building: id })}
            />
          )
        })}
      </div>
    </SidebarSection>
  )
}
