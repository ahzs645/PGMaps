import { FieldGroup, ListItem, Text, TextInput, useNativeState } from '@expo/ui'
import { useState } from 'react'
import { Keyboard } from 'react-native'
import type { Place } from '@/lib/mapApps/places'
import { CENSUS_CATALOG_URL, categoryPath, filterVariables, getVariableValues } from '@/maps/census/variables'
import type { CensusCatalog, CensusCategoryData } from '@/maps/census/types'
import type { Reader } from '../maps/source'
import { Menu, useRead } from './controls'
import type { ToolProps } from './registry'
import { Supporting } from '../components/native/Supporting'

const groups = ['Total', 'Male', 'Female', 'all'] as const
const readCatalog = (r: Reader, path: string) => r.json<CensusCatalog>(path)
const readCategory = (r: Reader, path: string) => r.json<CensusCategoryData>(path)

export function CensusVariables({ host, a, b }: { host: ToolProps; a: Place; b?: Place }) {
  const level = a.facts?.boundary
  const current = host.colourChoice?.kind === 'variable' ? host.colourChoice : undefined
  const [browse, setBrowse] = useState(false)
  const [categoryId, setCategory] = useState(current?.category)
  const [group, setGroup] = useState(0)
  const input = useNativeState('')
  const [query, search] = useState('')
  const [limit, show] = useState(12)
  const canBrowse = level && level !== 'db' && !host.downloaded
  const catalogue = useRead(canBrowse && browse ? CENSUS_CATALOG_URL : undefined, readCatalog)
  const categories = catalogue.value?.categories ?? []
  const category = categories.find((c) => c.id === categoryId) ?? categories[0]
  const data = useRead(
    canBrowse && category && catalogue.value?.levels.includes(level) ? categoryPath(level, category.id) : undefined,
    readCategory,
  )
  const variables = category ? filterVariables(category, groups[group], query) : []
  function resetSearch() {
    input.set('')
    search('')
    show(12)
  }
  return (
    <>
      <FieldGroup.Section title="2021 Census variables">
        {current ? (
          <>
            <Text>{current.label}</Text>
            {[a, b].map((p, i) =>
              p ? (
                <Text key={i}>
                  {p.title +
                    ' · ' +
                    (current.values.get(p.facts?.geoUid ?? '')?.toLocaleString() ?? 'Suppressed or unavailable')}
                </Text>
              ) : null,
            )}
            <ListItem onPress={() => host.setMapChoice(undefined)}>Clear variable</ListItem>
          </>
        ) : null}
        {canBrowse ? (
          <ListItem testID="census-variables" onPress={() => setBrowse(!browse)}>
            {browse ? 'Close variable browser' : 'Browse all variables'}
          </ListItem>
        ) : (
          <Text>
            {level === 'db'
              ? 'Detailed variables are suppressed for dissemination blocks. Choose dissemination areas or larger boundaries.'
              : 'Open this map online to browse additional census variables.'}
          </Text>
        )}
      </FieldGroup.Section>
      {catalogue.status}
      {browse && category ? (
        <>
          <FieldGroup.Section title="Category and population">
            <Menu
              title="Category"
              options={categories.map((c) => c.name)}
              value={categories.indexOf(category)}
              onChange={(i) => {
                setCategory(categories[i].id)
                resetSearch()
              }}
            />
            <Menu
              title="Population group"
              options={['Total', 'Male', 'Female', 'All groups']}
              value={group}
              onChange={(i) => {
                setGroup(i)
                show(12)
              }}
            />
            <TextInput
              accessibilityLabel="Search variables"
              placeholder="Search by name or vector ID"
              autoCorrect={false}
              value={input}
              onChangeText={(v) => {
                search(v)
                show(12)
              }}
            />
          </FieldGroup.Section>
          {data.status}
          {data.value ? (
            <FieldGroup.Section title={variables.length.toLocaleString() + ' matching variables'}>
              {variables.slice(0, limit).map((v) => (
                <ListItem
                  key={v.id}
                  testID={'vector-' + v.id}
                  supportingText={<Supporting>{[v.type, v.id].filter(Boolean).join(' · ')}</Supporting>}
                  onPress={() => {
                    const values = getVariableValues(data.value!, v.id)
                    host.setMapChoice({
                      kind: 'variable',
                      level: level!,
                      category: category.id,
                      vector: v.id,
                      label: [category.name, v.label, v.type].filter(Boolean).join(' · '),
                      values,
                    })
                    Keyboard.dismiss()
                    setBrowse(false)
                  }}
                >
                  {v.label}
                </ListItem>
              ))}
              {variables.length > limit ? <ListItem onPress={() => show(limit + 20)}>Show more</ListItem> : null}
              {!variables.length ? <Text>Try another search or select all groups.</Text> : null}
            </FieldGroup.Section>
          ) : null}
        </>
      ) : null}
    </>
  )
}
