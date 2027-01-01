import { useMemo, useRef, useState } from 'react'
import { View, TextInput, Pressable, ScrollView, Modal, StyleSheet } from './ui'
import { Shade } from './Art'
import { Icon } from './icons'
import { Label, Button, colors, buttonBox, font, row } from './Controls'
import { format, type AtlasModel, type Tract } from './model'

type Props = {
  model: AtlasModel
  selected: number[]
  tract?: Tract
  close: () => void
  apply: (indices: number[]) => void
  small: boolean
}
export function Picker({ model, selected, tract, close, apply, small }: Props) {
  const [draft, setDraft] = useState(selected)
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const limit = draft.length >= 16
  const groups = useMemo(() => ['All', 'Selected', ...new Set(model.metrics.map((m) => m.group))], [model])
  const list = useRef<import('react-native').ScrollView>(null)
  const matching = model.metrics
    .map((m, index) => ({ m, index }))
    .filter(
      ({ m, index }) =>
        (filter === 'All' || (filter === 'Selected' ? draft.includes(index) : filter === m.group)) &&
        (m.title + ' ' + m.detail + ' ' + m.group + ' ' + m.table).toLowerCase().includes(query.trim().toLowerCase()),
    )
  const setGroup = (value: string) => {
    setFilter(value)
    list.current?.scrollTo({ y: 0, animated: false })
  }
  function toggle(i: number) {
    setDraft((values) =>
      values.includes(i) ? values.filter((x) => i !== x) : values.length === 16 ? values : [...values, i],
    )
  }
  const pad = small ? 14 : 22
  return (
    <Modal animationType="fade" transparent visible onRequestClose={close}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: small ? 7 : 18 }}>
        <Pressable
          accessibilityLabel="Dismiss dataset picker"
          onPress={close}
          style={[StyleSheet.absoluteFill, { backgroundColor: '#02050bd9' }]}
        />
        <View
          style={{
            height: '96%',
            maxHeight: 750,
            maxWidth: 660,
            width: '100%',
            backgroundColor: '#111923',
            borderWidth: 1,
            borderColor: '#354251',
            borderRadius: 18,
            overflow: 'hidden',
          }}
        >
          <View style={{ paddingHorizontal: pad, paddingTop: small ? 9 : 16, gap: 10 }}>
            <View style={{ ...row, justifyContent: 'space-between' }}>
              <Label style={{ fontSize: small ? 19 : 22, fontWeight: '700', letterSpacing: -0.5 }}>
                Choose datasets
              </Label>
              <View style={{ ...row, gap: 9 }}>
                <Label style={{ fontSize: 14, fontVariant: ['tabular-nums'], color: colors.teal }}>
                  {draft.length} / 16
                </Label>
                <Button icon="close" label="Cancel selection" action={close} style={buttonBox} size={36} />
              </View>
            </View>
            <View style={{ ...buttonBox, backgroundColor: '#0c121a', height: 42, paddingHorizontal: 12, gap: 10 }}>
              <Icon name="search" color={colors.muted} />
              <TextInput
                accessibilityLabel="Search datasets"
                placeholder={'Search ' + model.metrics.length + ' datasets'}
                placeholderTextColor="#8c9bab"
                value={query}
                onChangeText={(s) => {
                  setQuery(s)
                  setGroup('All')
                }}
                autoCorrect={false}
                autoCapitalize="none"
                style={{ ...font, fontSize: 16, color: '#ffffff', flex: 1, height: 38, padding: 0 }}
              />
              {query !== '' && <Button label="Clear search" size={30} action={() => setQuery('')} icon="close" />}
            </View>
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="handled"
              showsHorizontalScrollIndicator={false}
              style={{ flexGrow: 0, minHeight: 36 }}
              contentContainerStyle={{ gap: 5 }}
            >
              {groups.map((g) => (
                <Button
                  label={'Filter ' + g}
                  key={g}
                  action={() => setGroup(g)}
                  size={34}
                  style={{ paddingHorizontal: 9, backgroundColor: filter === g ? '#16413f' : '#202a37' }}
                >
                  <Label style={{ fontSize: 13, color: filter === g ? colors.teal : '#cdd6e2' }}>{g}</Label>
                </Button>
              ))}
            </ScrollView>
            <View style={{ ...row, justifyContent: 'space-between', marginBottom: 9 }}>
              <Label style={{ fontSize: 13, color: limit ? '#f5d39a' : colors.muted }}>
                {limit
                  ? 'Remove a map to add another.'
                  : draft.length
                    ? 'Select up to 16 maps.'
                    : 'Choose at least one dataset.'}
              </Label>
              {!small && (
                <Label style={{ fontSize: 13, color: colors.muted }}>
                  {model.areaLabel} {tract?.name ?? '—'}
                </Label>
              )}
            </View>
          </View>
          <ScrollView
            ref={list}
            keyboardShouldPersistTaps="handled"
            style={{ flex: 1, borderTopColor: colors.line, borderTopWidth: 1 }}
            contentContainerStyle={{ paddingHorizontal: pad }}
          >
            {matching.length === 0 && (
              <View style={{ paddingVertical: 26 }}>
                <Label lines={2} style={{ textAlign: 'center', color: colors.muted }}>
                  {filter === 'Selected' ? 'No datasets selected.' : 'No matches. Try a different search.'}
                </Label>
              </View>
            )}
            {matching.map(({ m, index }) => {
              const checked = draft.includes(index)
              const disabled = limit && !checked
              return (
                <Pressable
                  key={m.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked, disabled }}
                  accessibilityLabel={m.title}
                  testID={'dataset-' + m.id}
                  disabled={disabled}
                  onPress={() => toggle(index)}
                  style={(s) => [
                    row,
                    {
                      gap: 12,
                      paddingVertical: 12,
                      minHeight: 66,
                      borderBottomWidth: 1,
                      borderBottomColor: colors.line,
                      opacity: disabled ? 0.6 : 1,
                    },
                    ((s as { hovered?: boolean }).hovered || s.pressed) && !disabled && { backgroundColor: '#1b2734' },
                  ]}
                >
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: checked ? colors.teal : '#647380',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: checked ? colors.teal : 'transparent',
                    }}
                  >
                    {checked && <Icon name="check" size={16} color="#073334" />}
                  </View>
                  <View style={{ gap: 4, flex: 1 }}>
                    <Label style={{ fontSize: 15, fontWeight: '600' }} lines={2}>
                      {m.title}
                    </Label>
                    <Label style={{ fontSize: 13, lineHeight: 18, color: colors.muted }} lines={small ? 3 : 2}>
                      {m.detail}
                    </Label>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 5 }}>
                    <Label style={{ fontWeight: '600', fontSize: small ? 12 : 14 }}>
                      {format(m, tract?.values[index] ?? null)}
                    </Label>
                    <View style={{ height: 5, width: small ? 50 : 75, borderRadius: 3, overflow: 'hidden' }}>
                      <Shade colors={m.ramp} />
                    </View>
                  </View>
                </Pressable>
              )
            })}
          </ScrollView>
          <View
            style={{
              ...row,
              paddingHorizontal: pad,
              justifyContent: 'space-between',
              paddingVertical: 12,
              borderTopWidth: 1,
              borderTopColor: colors.line,
            }}
          >
            <Button
              label="Clear selection"
              action={() => {
                setDraft([])
                setQuery('')
                setGroup('All')
              }}
            >
              <Label style={{ fontSize: 14, color: colors.muted }}>Clear</Label>
            </Button>
            <Button
              label="Restore default maps"
              action={() => {
                setDraft(model.defaults)
                setQuery('')
                setGroup('All')
              }}
            >
              <Label style={{ fontSize: 14 }}>Defaults</Label>
            </Button>
            <Button
              label="Apply datasets"
              testID="apply"
              action={() => apply(draft)}
              disabled={!draft.length}
              size={42}
              style={{ backgroundColor: colors.teal, paddingHorizontal: small ? 11 : 20 }}
            >
              <Label style={{ fontSize: 15, color: '#062a29', fontWeight: '700' }}>
                Show {draft.length} {draft.length === 1 ? 'map' : 'maps'}
              </Label>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  )
}
