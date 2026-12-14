import { BottomSheet, Button, Column, FieldGroup, ListItem, Row, Spacer, Text } from '@expo/ui'
import { Text as Label } from 'react-native'
import { useState } from 'react'
import type { TableSource } from '@/lib/mapApps/resultTable'
import { Swatch } from '../../maps/Legend'
import { ROW_ICONS, RowIcon } from '../../components/native/RowIcon'
import { useSheetSearch } from '../../components/native/Sheet'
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
  function show() {
    value.set('')
    filter('')
    setOpen(true)
  }
  function pick(source?: TableSource) {
    select(source)
    setOpen(false)
  }
  const canChoose = options.length > 0 || visibleOnly !== undefined
  return (
    <>
      <Button variant="text" testID="table-source" onPress={show} disabled={!canChoose}>
        <Column spacing={1} alignment="center">
          <Text numberOfLines={1} textStyle={{ color: theme.label, fontSize: 16, fontWeight: '600' }}>
            {label + (canChoose ? '  ⌄' : '')}
          </Text>
          <Text numberOfLines={1} textStyle={{ color: theme.secondaryLabel, fontSize: 12 }}>
            {status}
          </Text>
        </Column>
      </Button>
      <BottomSheet isPresented={open} onDismiss={() => setOpen(false)} snapPoints={['half', 'full']} contentPadding={0}>
        <Column spacing={0}>
          <Row spacing={12} style={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8 }}>
            <Text textStyle={{ fontWeight: '600', fontSize: 18 }}>Table layers</Text>
            <Spacer />
            <Button variant="text" label="Done" onPress={() => setOpen(false)} />
          </Row>
          {options.length ? (
            <Column style={{ paddingHorizontal: 18, paddingBottom: 8 }}>
              <FilterSearch value={value} testID="search-layers" prompt="Search layers" onChange={filter} />
            </Column>
          ) : null}
          <FieldGroup>
            <FieldGroup.Section>
              {visibleOnly !== undefined ? (
                <ListItem
                  testID={visibleOnly ? 'only-in-view-checked' : 'only-in-view'}
                  onPress={() => onScope(!visibleOnly)}
                  leading={
                    <RowIcon
                      name={
                        visibleOnly
                          ? { ios: 'checkmark.square.fill', android: 'check_box' }
                          : { ios: 'square', android: 'check_box_outline_blank' }
                      }
                      tone={visibleOnly ? 'tint' : 'muted'}
                    />
                  }
                >
                  Show only features in view
                </ListItem>
              ) : null}
              <ListItem
                testID="all-sources"
                onPress={() => pick()}
                trailing={!selected ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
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
                        item.color ? (
                          <Swatch color={item.color} symbol={item.symbol} />
                        ) : (
                          <RowIcon name={ROW_ICONS.open} />
                        )
                      }
                      trailing={
                        item === selected ? (
                          <RowIcon name={ROW_ICONS.selected} />
                        ) : (
                          <Label style={{ color: theme.secondaryLabel }}>{item.count.toLocaleString()}</Label>
                        )
                      }
                      onPress={() => pick(item)}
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
          </FieldGroup>
        </Column>
      </BottomSheet>
    </>
  )
}
