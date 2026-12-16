import { FieldGroup, ListItem, Picker, Text, TextInput, useNativeState } from '@expo/ui'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { filteredPlaces, type Place } from '@/lib/mapApps/places'
import { distanceKmToGeometry } from '@/lib/mapApps/proximity'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Directions } from '../components/Directions'
import { Supporting } from '../components/native/Supporting'
import { reader, type Reader } from '../maps/source'
import type { ToolSnapshot } from '../offline/toolSnapshots'
import type { ToolProps } from './registry'

export function Menu({
  title,
  options,
  value,
  onChange,
}: {
  title: string
  options: string[]
  value: number
  onChange: (index: number) => void
}) {
  return (
    <Picker accessibilityLabel={title} selectedValue={value} onValueChange={onChange}>
      {options.map((label, i) => (
        <Picker.Item key={i} value={i} label={label} />
      ))}
    </Picker>
  )
}

export function Keep({
  host,
  snapshot,
  label,
  children,
}: {
  host: ToolProps
  snapshot: ToolSnapshot
  label: string
  children?: ReactNode
}) {
  if (host.downloaded) return null
  return (
    <FieldGroup.Section>
      <ListItem
        testID={'keep-' + snapshot.kind}
        leading={<RowIcon name={ROW_ICONS.update} />}
        onPress={() => host.keep(snapshot)}
      >
        {label}
      </ListItem>
      {children}
    </FieldGroup.Section>
  )
}

export function NoData({ downloaded }: ToolProps) {
  return (
    <FieldGroup.Section>
      <Text>
        {downloaded
          ? 'No matching records in this download. Try a new download with the relevant layers.'
          : 'No matching records. Clear your map search or turn on more layers.'}
      </Text>
    </FieldGroup.Section>
  )
}

export function usePlaces(props: ToolProps, accepts: (p: Place) => boolean, prefer?: (p: Place) => boolean) {
  const [primary, setPrimary] = useState(props.selected)
  const [other, setOther] = useState<Place>()
  const options = useMemo(() => props.places.filter(accepts), [props.places, accepts])
  const first = useMemo(() => {
    if (primary && options.includes(primary)) return primary
    const { lat, lng } = props.center
    let distance = Infinity,
      best: Place | undefined
    for (const p of props.results) {
      if (!accepts(p)) continue
      best ??= p
      const km = p.geometry && distanceKmToGeometry({ lat, lng }, p.geometry)
      if (km === undefined) continue
      const d = km - (prefer?.(p) ? 5 : 0)
      if (d < distance) {
        best = p
        distance = d
      }
    }
    return best
  }, [primary, options, props.results, props.center, accepts, prefer])
  const second = other && other !== first && options.includes(other) ? other : undefined
  return { options, first, second, setPrimary, setOther }
}

export function Choose({
  label,
  value,
  options,
  except,
  onPick,
  prompt,
  optional = false,
  browse = false,
  externalSearch = false,
  isSaved,
}: {
  label: string
  value?: Place
  options: Place[]
  except?: Place
  onPick: (place: Place) => void
  prompt?: string
  optional?: boolean
  browse?: boolean
  externalSearch?: boolean
  isSaved?: (place: Place) => boolean
}) {
  const [show, setShow] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(10)
  const search = useNativeState('')
  const list = useMemo(() => {
    if (!show && !browse) return []
    const rows = filteredPlaces(options, query, []).filter((p) => p !== except)
    if (!isSaved) return rows
    const kept: Place[] = [],
      rest: Place[] = []
    for (const p of rows) (isSaved(p) ? kept : rest).push(p)
    return [...kept, ...rest]
  }, [show, browse, query, options, except, isSaved])
  function toggle() {
    setShow(!show)
    setLimit(10)
    setQuery('')
    search.set('')
  }
  function subtitle(p: Place) {
    if (p.facts?.air) return p.detail[0] || 'CANUE · 2023'
    if (p.facts?.drought) return 'B.C. drought basin'
    if (p.facts?.station) return p.layer + ' · ' + p.facts.station.id
    return [isSaved?.(p) ? '★' : '', p.layer, p.detail[0], p.layer === 'Trails' ? p.detail[1] : '']
      .filter(Boolean)
      .join(' · ')
  }
  return (
    <FieldGroup.Section title={label}>
      {!browse ? (
        <ListItem
          testID={optional ? 'choose-second' : 'choose-first'}
          onPress={toggle}
          leading={<RowIcon name={ROW_ICONS.search} />}
          supportingText={value && !show ? <Supporting>{subtitle(value)}</Supporting> : undefined}
        >
          {show ? 'Cancel search' : (value?.title ?? prompt ?? 'Choose to compare')}
        </ListItem>
      ) : null}
      {show || browse ? (
        <>
          {!externalSearch ? (
            <TextInput
              value={search}
              placeholder={browse ? prompt : optional ? 'Search by name or details' : 'Find ' + label.toLowerCase()}
              accessibilityLabel={browse ? prompt : 'Find ' + label.toLowerCase()}
              returnKeyType="done"
              onChangeText={(s) => {
                setQuery(s)
                setLimit(10)
              }}
            />
          ) : null}
          {!list.length ? <Text>No matches</Text> : null}
          {list.slice(0, limit).map((p, i) => (
            <ListItem
              testID={(browse ? 'project-feature-' : 'pick-') + i}
              key={i}
              onPress={() => {
                onPick(p)
                if (!browse) toggle()
              }}
              supportingText={
                browse ? (
                  p.detail.length ? (
                    <Supporting>{p.detail.join(' · ')}</Supporting>
                  ) : undefined
                ) : (
                  <Supporting>{subtitle(p)}</Supporting>
                )
              }
            >
              {p.title}
            </ListItem>
          ))}
          {list.length > limit ? <ListItem onPress={() => setLimit((n) => n + 15)}>Show more</ListItem> : null}
        </>
      ) : null}
    </FieldGroup.Section>
  )
}

export function Compare({
  pair,
  label,
  isSaved,
  fixedFirst,
}: {
  fixedFirst?: boolean
  pair: ReturnType<typeof usePlaces>
  label: string
  isSaved?: ToolProps['isSaved']
}) {
  return (
    <>
      {!fixedFirst ? (
        <Choose label={label} value={pair.first} options={pair.options} onPick={pair.setPrimary} isSaved={isSaved} />
      ) : null}
      {pair.options.length > 1 ? (
        <Choose
          optional
          label="Compare with"
          value={pair.second}
          options={pair.options}
          except={pair.first}
          onPick={pair.setOther}
          isSaved={isSaved}
        />
      ) : null}
      {pair.second ? (
        <FieldGroup.Section>
          <ListItem onPress={() => pair.setOther(undefined)}>Remove comparison</ListItem>
        </FieldGroup.Section>
      ) : null}
    </>
  )
}

export function PlaceActions({ p, host }: { p: Place; host: ToolProps }) {
  return (
    <>
      <Directions place={p} />
      <ListItem onPress={() => host.locate(p)} leading={<RowIcon name={ROW_ICONS.place} />}>
        Show on map
      </ListItem>
      {host.isSaved(p) ? (
        <Text>Saved in favourites</Text>
      ) : (
        <ListItem onPress={() => host.save(p)} leading={<RowIcon name={ROW_ICONS.add} />}>
          Save to favourites
        </ListItem>
      )}
    </>
  )
}

// Tie each response to its exact input. Switching rows or closing a panel cancels its reads.
export function useRead<T, K>(key: K | undefined, load: (r: Reader, key: K) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [last, setLast] = useState<{ key: K; attempt: number; value?: T; error?: string; slow?: boolean }>()
  useEffect(() => {
    if (key === undefined) return
    const controller = new AbortController()
    const { signal } = controller
    const slow = setTimeout(() => {
      if (!signal.aborted) setLast({ key, attempt, slow: true })
    }, 4000)
    const timer = setTimeout(() => {
      controller.abort()
      setLast({ key, attempt, error: 'The source took too long. Retry or choose another record.' })
    }, 15000)
    void load(reader(signal), key)
      .then((value) => {
        if (!signal.aborted) setLast({ key, attempt, value })
      })
      .catch((e) => {
        if (!signal.aborted)
          setLast({ key, attempt, error: e instanceof Error ? e.message : 'Could not load records.' })
      })
      .finally(() => {
        clearTimeout(slow)
        clearTimeout(timer)
      })
    return () => {
      clearTimeout(slow)
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, load, attempt])
  const result = last && last.key === key && last.attempt === attempt ? last : undefined
  return {
    value: result?.value,
    status:
      key === undefined || result?.value !== undefined ? null : (
        <FieldGroup.Section>
          {result?.error || result?.slow ? (
            <>
              <Text>{result.error ?? 'Still loading…'}</Text>
              <ListItem onPress={() => setAttempt((n) => n + 1)}>Retry</ListItem>
            </>
          ) : (
            <Text>Loading…</Text>
          )}
        </FieldGroup.Section>
      ),
  }
}
