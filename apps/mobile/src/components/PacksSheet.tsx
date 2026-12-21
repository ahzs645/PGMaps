import { About } from '../features/settings/About'
import { SheetLibrary, type LibraryControls } from '../field/SheetLibrary'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import type { ReactNode } from 'react'
import { ONLINE_STYLE_CREDIT, pmtilesNote } from '../basemap/styles'
import type { FieldPack } from '../pack/readPack'
import type { AppState } from '../storage/state'
import { offlineBasemap } from '../offline/area'
import type { AboutView } from '../updates/appUpdates'
import { haptic } from './haptics'
import { DangerButton } from './native/DangerButton'
import { ROW_ICONS, RowIcon } from './native/RowIcon'
import { Sheet } from './native/Sheet'
import { Supporting } from './native/Supporting'

interface Props {
  mapAppearance: ReactNode
  library: LibraryControls
  visible: boolean
  packs: readonly FieldPack[]
  unreadable: readonly string[]
  state: AppState
  busy: boolean
  about: AboutView
  onCheckForUpdate(): void
  onRestartIntoUpdate(): void
  onOpenPack(): void
  onChoosePack(issueId: string): void
  onRemovePack(issueId: string): void
  onAddBasemap(): void
  onChooseBasemap(file: string | null): void
  onRemoveBasemap(file: string): void
  onClose(): void
}

/** The field packs open on this phone and the basemap under them. A row is chosen by pressing it. */
export function PacksSheet(props: Props) {
  const { state } = props
  const counts = new Map<string, number>()
  for (const o of state.observations) if (o.issueId) counts.set(o.issueId, (counts.get(o.issueId) ?? 0) + 1)
  const area = state.areas?.find((a) => a.id === state.activeArea)
  const streets = area && offlineBasemap(area, state.areas ?? [])
  const online = !area && state.basemap.kind === 'online'
  return (
    <Sheet visible={props.visible} title="Packs and basemaps" onClose={props.onClose}>
      {props.mapAppearance}
      <SheetLibrary controls={props.library} sheets={state.sheets ?? []} busy={props.busy} />
      <FieldGroup.Section title="Field packs">
        {props.packs.map((p) => {
          const active = p.issue.id === state.activeIssueId
          const n = counts.get(p.issue.id) ?? 0
          return (
            <ListItem
              key={p.issue.id}
              onPress={() => {
                haptic.select()
                props.onChoosePack(p.issue.id)
              }}
              supportingText={
                <Supporting>
                  {`Rev ${p.issue.revision || '—'} · issued ${p.issue.issuedOn || 'date not given'} · ${p.issue.checks.length} check${
                    p.issue.checks.length === 1 ? '' : 's'
                  } · ${Math.round(p.issue.lengthM)} m · ${n} observation${n === 1 ? '' : 's'}`}
                </Supporting>
              }
              trailing={active ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            >
              {`${p.issue.label} · ${p.issue.roadName || 'Unnamed road'}`}
            </ListItem>
          )
        })}
        <ListItem
          testID="open-pack"
          onPress={props.busy ? undefined : props.onOpenPack}
          leading={<RowIcon name={ROW_ICONS.open} />}
        >
          Open field pack…
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>
            {[
              'Open the KML the road designer writes from Review → Field review → Issue field pack. New observations are recorded under the selected pack.',
              ...props.unreadable.map((name) => `${name} no longer reads as a field pack and is kept unchanged.`),
            ].join(' ')}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>

      {
        // A pack with nothing recorded under it can be removed; one with observations cannot, and is
        // not offered.
        props.packs.some((p) => !counts.get(p.issue.id)) ? (
          <FieldGroup.Section title="Remove a pack">
            {props.packs
              .filter((p) => !counts.get(p.issue.id))
              .map((p) => (
                <DangerButton
                  key={p.issue.id}
                  label={`Remove ${p.issue.label}`}
                  onPress={() => {
                    haptic.warn()
                    props.onRemovePack(p.issue.id)
                  }}
                />
              ))}
            <FieldGroup.SectionFooter>
              <Text>A pack with observations recorded under it stays until they are shared and deleted.</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        ) : null
      }

      <FieldGroup.Section title="Basemap">
        {area ? (
          <ListItem
            leading={<RowIcon name={ROW_ICONS.offline} />}
            trailing={<RowIcon name={ROW_ICONS.selected} />}
            supportingText={
              <Supporting>{streets ? 'Offline · ' + ONLINE_STYLE_CREDIT : 'Data only · no basemap'}</Supporting>
            }
          >
            {streets?.name ?? area.name}
          </ListItem>
        ) : null}
        <ListItem
          onPress={() => {
            haptic.select()
            props.onChooseBasemap(null)
          }}
          leading={<RowIcon name={ROW_ICONS.online} tone="muted" />}
          supportingText={<Supporting>Requires a connection. See map information for credits.</Supporting>}
          trailing={online ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
        >
          Online map
        </ListItem>
        {state.basemaps.map((b) => {
          const on = !area && state.basemap.kind === 'pmtiles' && state.basemap.file === b.file
          return (
            <ListItem
              key={b.file}
              onPress={() => {
                haptic.select()
                props.onChooseBasemap(b.file)
              }}
              leading={<RowIcon name={ROW_ICONS.offline} tone="muted" />}
              supportingText={<Supporting>{`On this phone; works offline. ${pmtilesNote(b.tileType)}`}</Supporting>}
              trailing={on ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            >
              {b.file}
            </ListItem>
          )
        })}
        <ListItem onPress={props.busy ? undefined : props.onAddBasemap} leading={<RowIcon name={ROW_ICONS.add} />}>
          Add PMTiles archive…
        </ListItem>
      </FieldGroup.Section>

      {state.basemaps.some((b) => !(state.basemap.kind === 'pmtiles' && state.basemap.file === b.file)) ? (
        <FieldGroup.Section title="Remove an archive">
          {state.basemaps
            .filter((b) => !(state.basemap.kind === 'pmtiles' && state.basemap.file === b.file))
            .map((b) => (
              <DangerButton
                key={b.file}
                label={`Remove ${b.file}`}
                onPress={() => {
                  haptic.warn()
                  props.onRemoveBasemap(b.file)
                }}
              />
            ))}
        </FieldGroup.Section>
      ) : null}

      <About
        about={props.about}
        onCheckForUpdate={props.onCheckForUpdate}
        onRestartIntoUpdate={props.onRestartIntoUpdate}
      />
    </Sheet>
  )
}
