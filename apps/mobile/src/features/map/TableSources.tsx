import { Button, Column, FieldGroup, ListItem, Row, RNHostView, Text } from '@expo/ui'
import { Text as Label } from 'react-native'
import { useState } from 'react'
import type { TableSource } from '@/lib/mapApps/resultTable'
import { Swatch } from '../../maps/Legend'
import { ROW_ICONS, RowIcon } from '../../components/native/RowIcon'
import { SymbolView } from 'expo-symbols'
import { BareRow } from '../../components/native/BareRow'
import { Sheet, useSheetSearch } from '../../components/native/Sheet'
import { FilterSearch } from '../../components/native/FilterSearch'
import { Supporting } from '../../components/native/Supporting'
import { useTheme } from '../../components/theme'

interface Props {
  options: TableSource[]
  selected?: TableSource
  title: string
  metric?: string
  status: string
  total: number
  visibleOnly?: boolean
  onScope(visible: boolean): void
  select(source?: TableSource): void
}

/** The table keeps its own scroll surface and query while this native picker is open. */
export function TableSources({ options, selected, title, metric, status, total, visibleOnly, onScope, select }: Props) {
  const [open, setOpen] = useState(false)
  const [search, filter] = useState('')
  const value = useSheetSearch('')
  const theme = useTheme()
  const term = search.trim().toLocaleLowerCase()
  const label = selected?.label ?? title
  const matches = options.filter((item) => item.label.toLocaleLowerCase().includes(term))
  const [draft, setDraft] = useState<TableSource>()
  const [inView, setInView] = useState(false)
  function show() {
    setDraft(selected)
    setInView(!!visibleOnly)
    value.set('')
    filter('')
    setOpen(true)
  }
  function apply() {
    if (visibleOnly !== undefined && inView !== visibleOnly) onScope(inView)
    const next = draft && options.find((s) => s.kind === draft.kind && s.label === draft.label)
    if (next !== selected) select(next)
    setOpen(false)
  }
  const canChoose = options.length > 0 || visibleOnly !== undefined
  const heading = (
    <Column spacing={1} alignment="center">
      <Row alignment="center" spacing={5}>
        <Text numberOfLines={1} textStyle={{ color: theme.label, fontSize: 17, fontWeight: '600' }}>
          {label}
        </Text>
        {canChoose ? (
          <RNHostView matchContents>
            <SymbolView
              name={{ ios: 'chevron.down', android: 'expand_more' }}
              size={12}
              weight="semibold"
              tintColor={theme.secondaryLabel}
            />
          </RNHostView>
        ) : null}
      </Row>
      <Text numberOfLines={1} textStyle={{ color: theme.secondaryLabel, fontSize: 12 }}>
        {status}
      </Text>
    </Column>
  )
  if (!canChoose) return heading
  return (
    <>
      <Button variant="text" testID="table-source" onPress={show}>
        {heading}
      </Button>
      <Sheet
        nested
        visible={open}
        title="Table layers"
        onClose={() => setOpen(false)}
        action={{ label: 'Done', onPress: apply }}
      >
        {options.length > 3 ? (
          <FieldGroup.Section>
            <BareRow>
              <FilterSearch
                regular
                hasText={!!search}
                value={value}
                testID="search-layers"
                prompt="Search layers"
                onChange={filter}
              />
            </BareRow>
          </FieldGroup.Section>
        ) : null}
        <FieldGroup.Section>
          {visibleOnly !== undefined ? (
            <ListItem
              testID={inView ? 'only-in-view-checked' : 'only-in-view'}
              onPress={() => setInView(!inView)}
              leading={
                <RowIcon
                  name={
                    inView
                      ? { ios: 'checkmark.square.fill', android: 'check_box' }
                      : { ios: 'square', android: 'check_box_outline_blank' }
                  }
                  tone={inView ? 'tint' : 'muted'}
                />
              }
            >
              Show only features in view
            </ListItem>
          ) : null}
          <ListItem
            testID="all-sources"
            onPress={() => setDraft(undefined)}
            trailing={!draft ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            supportingText={<Supporting>{total.toLocaleString() + ' records'}</Supporting>}
          >
            {title}
          </ListItem>
        </FieldGroup.Section>
        {(['layer', 'band'] as const).map((kind) => {
          const group = matches.filter((option) => option.kind === kind)
          return group.length ? (
            <FieldGroup.Section key={kind} title={kind === 'layer' ? 'Layers' : metric || 'Legend'}>
              {group.map((item) => (
                <ListItem
                  key={item.label}
                  testID={'source-' + kind + '-' + item.label}
                  leading={
                    item.color ? <Swatch color={item.color} symbol={item.symbol} /> : <RowIcon name={ROW_ICONS.open} />
                  }
                  trailing={
                    item.kind === draft?.kind && item.label === draft.label ? (
                      <RowIcon name={ROW_ICONS.selected} />
                    ) : (
                      <Label style={{ color: theme.secondaryLabel }}>{item.count.toLocaleString()}</Label>
                    )
                  }
                  onPress={() => setDraft(item)}
                >
                  {item.label}
                </ListItem>
              ))}
            </FieldGroup.Section>
          ) : null
        })}
        {term && !matches.length ? (
          <FieldGroup.Section>
            <Text>No matching layers or categories</Text>
          </FieldGroup.Section>
        ) : null}
      </Sheet>
    </>
  )
}
