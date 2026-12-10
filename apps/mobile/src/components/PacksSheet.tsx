import { Text, View } from 'react-native'
import { ONLINE_STYLE_CREDIT, pmtilesNote } from '../basemap/styles'
import type { FieldPack } from '../pack/readPack'
import type { AppState } from '../storage/state'
import { Button, Chip, Sheet, styles } from './ui'

interface Props {
  visible: boolean
  packs: readonly FieldPack[]
  unreadable: readonly string[]
  state: AppState
  busy: boolean
  onOpenPack(): void
  onChoosePack(issueId: string): void
  onRemovePack(issueId: string): void
  onAddBasemap(): void
  onChooseBasemap(file: string | null): void
  onRemoveBasemap(file: string): void
  onClose(): void
}

export function PacksSheet(props: Props) {
  const { state } = props
  const counts = new Map<string, number>()
  for (const o of state.observations) if (o.issueId) counts.set(o.issueId, (counts.get(o.issueId) ?? 0) + 1)
  return (
    <Sheet visible={props.visible} title="Packs and basemaps" onClose={props.onClose}>
      <Text style={styles.label}>Field packs</Text>
      <Text style={styles.muted}>
        Open the KML the road designer writes from Review → Field review → Issue field pack. New observations are recorded
        under the selected pack.
      </Text>
      {props.packs.map((p) => {
        const active = p.issue.id === state.activeIssueId
        const n = counts.get(p.issue.id) ?? 0
        return (
          <View key={p.issue.id} style={styles.card}>
            <Text style={styles.body}>
              {p.issue.label} · {p.issue.roadName || 'Unnamed road'}
            </Text>
            <Text style={styles.muted}>
              Rev {p.issue.revision || '—'} · issued {p.issue.issuedOn || 'date not given'} · {p.issue.checks.length} check
              {p.issue.checks.length === 1 ? '' : 's'} · {Math.round(p.issue.lengthM)} m · {n} observation{n === 1 ? '' : 's'}
            </Text>
            <View style={styles.row}>
              <Chip label={active ? 'Selected' : 'Select'} on={active} onPress={() => props.onChoosePack(p.issue.id)} />
              <Button label="Remove" kind="danger" disabled={n > 0} onPress={() => props.onRemovePack(p.issue.id)} />
            </View>
          </View>
        )
      })}
      {props.unreadable.map((name) => (
        <Text key={name} style={styles.muted}>
          {name} no longer reads as a field pack and is kept unchanged.
        </Text>
      ))}
      <Button kind="primary" label="Open field pack…" disabled={props.busy} onPress={props.onOpenPack} testID="open-pack" />

      <Text style={[styles.label, { marginTop: 12 }]}>Basemap</Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <Chip label="Online map" on={state.basemap.kind === 'online'} onPress={() => props.onChooseBasemap(null)} />
        </View>
        <Text style={styles.muted}>Needs a connection. {ONLINE_STYLE_CREDIT}.</Text>
      </View>
      {state.basemaps.map((b) => {
        const on = state.basemap.kind === 'pmtiles' && state.basemap.file === b.file
        return (
          <View key={b.file} style={styles.card}>
            <View style={styles.row}>
              <Chip label={b.file} on={on} onPress={() => props.onChooseBasemap(b.file)} />
              <Button label="Remove" kind="danger" disabled={on} onPress={() => props.onRemoveBasemap(b.file)} />
            </View>
            <Text style={styles.muted}>On this phone; works offline. {pmtilesNote(b.tileType)}</Text>
          </View>
        )
      })}
      <Button label="Add PMTiles archive…" disabled={props.busy} onPress={props.onAddBasemap} />
    </Sheet>
  )
}
