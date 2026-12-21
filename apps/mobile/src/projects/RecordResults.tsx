import { Button, FieldGroup, ListItem, RNHostView, Row, Spacer, Text } from '@expo/ui'
import { Keyboard, View } from 'react-native'
import { usePagination } from '@/hooks/usePagination'
import { RESEARCH_PAGE_SIZE } from '@/maps/project-explorer/adapters/researchMap'
import { useState } from 'react'
import { useTheme } from '../components/theme'
import { ChapterStep } from '../components/native/ChapterStep'
import { FlexibleRow } from '../components/native/FlexibleRow'
import { buttonLabel } from '../components/native/buttonLabel'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { Menu } from '../tools/controls'
import type { PaintedLayer } from './sources'
import type { Filters } from './linkedViews'
import { recordAction } from './explorerData'

export type FilterChange = (changes: Filters | ((filters: Filters) => Filters)) => void
type Facets = NonNullable<PaintedLayer['facets']>

function Pages({ page, pageCount, setPage }: ReturnType<typeof usePagination>) {
  if (pageCount < 2) return null
  return (
    <FlexibleRow
      trailing={
        <Row alignment="center">
          <ChapterStep subject="page" direction="previous" disabled={!page} onPress={() => setPage(page - 1)} />
          <ChapterStep
            subject="page"
            direction="next"
            disabled={page + 1 === pageCount}
            onPress={() => setPage(page + 1)}
          />
        </Row>
      }
    >
      <Menu
        title="Results page"
        options={Array.from({ length: pageCount }, (_, i) => 'Page ' + (i + 1) + ' of ' + pageCount)}
        value={page}
        onChange={setPage}
      />
    </FlexibleRow>
  )
}

function RankedRow({
  location: l,
  onFilter,
  pins,
}: {
  location: Facets['locations'][number]
  onFilter: FilterChange
  pins: boolean
}) {
  const theme = useTheme()
  const focus = () => {
    Keyboard.dismiss()
    onFilter((f) => recordAction(f, 'focus', l.id))
  }
  const toggle = () => {
    Keyboard.dismiss()
    onFilter((f) => recordAction(f, 'exclude', l.id))
  }
  const name = (l.excluded ? 'Restore ' : 'Exclude ') + l.name
  return (
    <Row alignment="center" spacing={6}>
      <Button
        variant="text"
        testID={'location-' + l.id}
        onPress={focus}
        modifiers={[buttonLabel((l.selected ? 'Clear ' : 'Focus ') + l.name + (pins ? '' : ', ' + l.count))]}
      >
        <Row alignment="center" spacing={8}>
          <Text textStyle={l.excluded ? { color: theme.secondaryLabel } : undefined}>{l.name}</Text>
          {l.selected ? (
            <RNHostView matchContents>
              <RowIcon name={ROW_ICONS.selected} />
            </RNHostView>
          ) : null}
        </Row>
      </Button>
      <Spacer flexible />
      {!pins ? <Text>{l.count.toLocaleString()}</Text> : null}
      <Button variant="text" testID={'exclude-' + l.id} onPress={toggle} modifiers={[buttonLabel(name)]}>
        <RNHostView matchContents>
          <View pointerEvents="none" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <RowIcon
              name={
                l.excluded
                  ? { ios: 'arrow.uturn.backward.circle', android: 'undo' }
                  : { ios: 'minus.circle', android: 'remove_circle_outline' }
              }
              tone={l.excluded ? 'tint' : 'muted'}
            />
          </View>
        </RNHostView>
      </Button>
    </Row>
  )
}

// Use the same ordered, cross-filtered rows as the web explorer. Exclusions
// remain reversible even when the map has no matching features left.
export function RecordResults({
  panel,
  facets,
  onFilter,
  pins,
}: {
  panel: PaintedLayer
  facets: Facets
  onFilter: FilterChange
  pins: boolean
}) {
  const { locations, ranking } = facets
  const records = panel.records
  const items = records?.rows ?? []
  const places = usePagination(
    locations,
    ranking?.limit ?? 30,
    JSON.stringify(locations.map((l) => l.id)),
    locations.findIndex((l) => l.selected),
  )
  const publications = usePagination(items, RESEARCH_PAGE_SIZE, JSON.stringify(items.map((p) => p.recordId)))
  const [expanded, expand] = useState<string | number>()
  if (records)
    return (
      <FieldGroup.Section title={items.length.toLocaleString() + ' ' + records.label}>
        <Pages {...publications} />
        <ListItem onPress={() => onFilter((f) => recordAction(f, 'list', ''))}>Back to locations</ListItem>
        {!items.length ? <Text>No matches</Text> : null}
        {publications.items.flatMap((p) => [
          <ListItem
            key={p.recordId}
            onPress={() => expand(expanded === p.recordId ? undefined : p.recordId)}
            supportingText={<Supporting>{p.detail.join(' · ')}</Supporting>}
          >
            {p.title}
          </ListItem>,
          ...(expanded === p.recordId
            ? [
                <Text key={'title-' + p.recordId}>
                  {[p.title, ...p.detail, p.tags.join(', ')].filter(Boolean).join('\n')}
                </Text>,
                ...p.sites.map(({ id, name }) => (
                  <ListItem
                    key={p.recordId + '-' + id}
                    onPress={() => onFilter((f) => recordAction(f, 'list', 'at:' + id))}
                  >
                    {'Show ' + name}
                  </ListItem>
                )),
              ]
            : []),
        ])}
      </FieldGroup.Section>
    )
  if (!ranking) return null
  return (
    <FieldGroup.Section title={ranking.title}>
      <Pages {...places} />
      {!locations.length ? <Text>No matches</Text> : null}
      {places.items.map((l) => (
        <RankedRow key={l.id} location={l} onFilter={onFilter} pins={pins} />
      ))}
    </FieldGroup.Section>
  )
}
