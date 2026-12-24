import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CheckboxField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { dropItem, freshId, putItem } from './accessDraft'
import { BackTo, Checked, Dates, problemOf, today, Words, type AccessStep } from './AccessFields'
import { areaDates, areaState, type AddedLink, type OutOfService } from './campusRules'
import { climbKey, type Climb } from './climbs'
import { drawHint } from './accessMap'
import { capital } from './doorPlaces'
import { storeyBadge, storeyName } from './mapFloors'
import { useMinute } from './useMinute'

const floorsOf = ({ stops }: Climb) =>
  stops.length > 1
    ? 'Floors ' + stops.map((s) => storeyBadge(s.floor)).join(', ')
    : stops.map((s) => storeyName(s.floor)).join()
/** As it follows "is": "lift 04", "the stairs 05-S001". */
const nameOf = ({ label, kind }: Climb) =>
  kind === 'lift'
    ? label[0].toLowerCase() + label.slice(1)
    : (kind === 'ramp' ? 'the ramp ' : 'the stairs ') + label.replace(/^Stairs /, '')

/** Every lift, stairs and ramp of the walking network, and whether it can be used. */
export function AccessOutages(step: AccessStep) {
  const { rules, places, tool, choose } = step
  const now = useMinute(true)
  const [query, setQuery] = useState('')
  if (!places) return <ListState loading loadingLabel="Finding the lifts…" />
  const outageOf = (climb: Climb) => rules.outages.find((o) => climbKey(o.at) === climbKey(climb.at))
  const climb = places.climbs.find((c) => climbKey(c.at) === tool.chosen)
  if (climb) return <Form {...step} key={tool.chosen} climb={climb} outage={outageOf(climb)} />
  const asked = query.trim().toLowerCase()
  const found = places.climbs
    .filter((c) => c.label.toLowerCase().includes(asked))
    .sort((a, b) => Number(!!outageOf(b)) - Number(!!outageOf(a)))
  return (
    <SidebarSection className="space-y-3">
      <SearchInput
        icon
        aria-label="Find a lift or stairs"
        placeholder="Lift, stairs or building"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      <div className="-mx-3">
        {found.map((item) => {
          const outage = outageOf(item)
          const status = !outage
            ? 'In service'
            : (areaState(outage, now).on ? 'Out of service' : 'Out of service later or before') +
              (areaDates(outage) ? ' · ' + areaDates(outage) : '')
          return (
            <ResultRow
              key={climbKey(item.at)}
              title={item.label}
              subtitle={floorsOf(item) + ' · ' + status}
              onClick={() => choose({ chosen: climbKey(item.at), show: true })}
            />
          )
        })}
      </div>
      {!found.length && (
        <p role="status" className="text-xs text-muted-foreground">
          No lift or stairs match.
        </p>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        These are the lifts, stairs and ramps that directions use. Other stairwells are drawn, but no directions go by
        them yet.
      </p>
    </SidebarSection>
  )
}

function Form({ climb, outage, act, choose, ...step }: AccessStep & { climb: Climb; outage?: OutOfService }) {
  const error = problemOf(step, outage)
  const set = (patch: Partial<OutOfService>, typed?: string) =>
    act((all) => putItem(all, 'outages', { ...outage!, ...patch }), typed && 'out ' + outage!.id + ' ' + typed)
  return (
    <>
      <BackTo label="All lifts and stairs" onClick={() => choose({ chosen: undefined })} />
      <SidebarSection title={climb.label} className="space-y-3">
        <p className="text-xs text-muted-foreground">{floorsOf(climb)}</p>
        <CheckboxField
          label="Out of service"
          description="Directions take another way."
          checked={!!outage}
          onCheckedChange={(out) =>
            act((all) =>
              out
                ? putItem(all, 'outages', {
                    id: freshId(all.outages, nameOf(climb)),
                    name: nameOf(climb),
                    at: climb.at,
                    from: today(),
                  })
                : dropItem(all, 'outages', outage!.id),
            )
          }
        />
        {outage && (
          <>
            {error && <InlineAlert tone="warning" title={error} />}
            <Words
              label="Reason visitors see"
              placeholder="Such as Waiting for a part"
              value={outage.reason}
              onChange={(reason) => set({ reason }, 'reason')}
            />
            <Dates from={outage.from} to={outage.to} onChange={(dates, typed) => set(dates, typed)} />
            <Words label="Note" value={outage.note} onChange={(note) => set({ note }, 'note')} />
            <Checked source={outage.source} checked={outage.checked} onChange={(next, typed) => set(next, typed)} />
          </>
        )}
      </SidebarSection>
    </>
  )
}

/** The hallway links that we added to the walking network. */
export function AccessLinks(step: AccessStep) {
  const { rules, tool, choose, onMap } = step
  const { draw } = tool
  const link = rules.links.find((l) => l.id === tool.chosen)
  if (draw?.how === 'link')
    return (
      <SidebarSection title="New link" className="space-y-3">
        <p role="status" className="text-sm">
          {drawHint(draw)}
        </p>
        {tool.said && <InlineAlert tone="warning" title={tool.said} />}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => choose({ press: { what: 'middle' } })}>
            <Plus /> Use the cross
          </Button>
          <Button size="sm" variant="ghost" onClick={() => choose({ draw: undefined })}>
            <X /> Cancel
          </Button>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          The small points are the hallways as directions know them. Both ends have to be on the same floor.
        </p>
      </SidebarSection>
    )
  if (link) return <LinkForm {...step} key={link.id} link={link} />
  return (
    <SidebarSection className="space-y-3">
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          choose({ draw: { how: 'link' }, chosen: undefined })
          onMap()
        }}
      >
        <Plus /> Add a link
      </Button>
      <div className="-mx-3">
        {rules.links.map((item) => (
          <ResultRow
            key={item.id}
            title={capital(item.name || 'a link with no name')}
            subtitle={storeyName(item.floor) + (item.note ? ' · ' + item.note : '')}
            onClick={() => choose({ chosen: item.id, show: true })}
          />
        ))}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        A link is a way through that the hallways from OpenIndoorMaps lack, such as a door they leave out. Only add one
        that you have walked. People can walk it both ways.
      </p>
    </SidebarSection>
  )
}

function LinkForm({ link, act, choose, ...step }: AccessStep & { link: AddedLink }) {
  const error = problemOf(step, link)
  const set = (patch: Partial<AddedLink>, typed?: string) =>
    act((all) => putItem(all, 'links', { ...link, ...patch }), typed && 'link ' + link.id + ' ' + typed)
  const metres = Math.hypot(link.to[0] - link.from[0], link.to[1] - link.from[1])
  return (
    <>
      <BackTo label="All links" onClick={() => choose({ chosen: undefined })} />
      <SidebarSection className="space-y-3">
        <p className="text-xs text-muted-foreground">{storeyName(link.floor) + ' · ' + metres.toFixed(1) + ' m'}</p>
        {error && link.name.trim() && <InlineAlert tone="warning" title={error} />}
        <Words
          label="Name"
          description="As it follows “through”: the door by 03-3030."
          value={link.name}
          error={link.name.trim() ? undefined : 'Give it a name.'}
          onChange={(name) => set({ name }, 'name')}
        />
        <Words label="Note" value={link.note} onChange={(note) => set({ note }, 'note')} />
        <Checked source={link.source} checked={link.checked} onChange={(next, typed) => set(next, typed)} />
        <Button size="sm" variant="outline" onClick={() => choose({ part: 'doors', chosen: 'link:' + link.id })}>
          Set its door times
        </Button>
        <ConfirmRemoveButton
          label="Remove link"
          question={'Remove ' + (link.name || 'this link') + '?'}
          detail="Directions stop using it, and its door times go with it. Undo brings both back."
          confirmLabel="Remove"
          onConfirm={() => {
            act((all) => dropItem(all, 'links', link.id))
            choose({ chosen: undefined })
          }}
        >
          Remove link
        </ConfirmRemoveButton>
      </SidebarSection>
    </>
  )
}
