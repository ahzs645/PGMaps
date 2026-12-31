import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { NumericRangeField, type NumericRangeFieldProps } from '@/components/ui/numeric-range-field'
import { SearchComboboxInput, SearchResultList, useSearchCombobox } from '@/components/ui/search-combobox'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { searchPlaces, type Place } from '@pgmaps/poster-studio/journeys'

export type Option<T extends string> = { id: T; label: string }

/** One of many, from the toolkit's `{ id, label }` lists. */
export function Dropdown<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly Option<T>[]
  onChange: (value: T) => void
}) {
  return (
    <SelectField label={label} value={value} onValueChange={(next) => onChange(next as T)}>
      {options.map(({ id, label: name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  )
}

/** One of a few, under its label. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly (Option<T> & { disabled?: boolean; title?: string })[]
  onChange: (value: T) => void
}) {
  return (
    <FormField label={label} group>
      <SegmentedControl
        label={label}
        size="sm"
        value={value}
        options={options.map(({ id, ...option }) => ({ value: id, ...option }))}
        onChange={onChange}
      />
    </FormField>
  )
}

export function TextField({
  label,
  value,
  onValueChange,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  label: string
  value: string
  onValueChange: (value: string) => void
}) {
  return (
    <FormField label={label}>
      <input
        className={FORM_INPUT_CLASS}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        {...props}
      />
    </FormField>
  )
}

/** A slider with its label at the size of the other fields'. */
export function Range(props: NumericRangeFieldProps) {
  return <NumericRangeField labelClassName="text-xs" valueClassName="text-xs" {...props} />
}

export function Note({ children, ...props }: { children: ReactNode; role?: string; 'data-testid'?: string }) {
  return (
    <p className="text-xs leading-5 text-muted-foreground" {...props}>
      {children}
    </p>
  )
}

const SEARCH_DELAY_MS = 350
const SEARCH_FROM = 3

/** A box that finds places by name (Photon, OpenStreetMap's names); nothing is sent under three letters. */
export function PlaceSearch({
  label,
  placeholder,
  chosen,
  cities = false,
  near,
  onPick,
  onClear,
}: {
  label: string
  placeholder: string
  /** The picked place's own label, shown in the box and not searched again. */
  chosen?: string
  /** Towns and cities only. */
  cities?: boolean
  near?: [number, number]
  onPick: (place: Place) => void
  /** The box no longer holds the picked place. */
  onClear?: () => void
}) {
  // What is typed; null shows the chosen place.
  const [typed, setTyped] = useState<string | null>(null)
  const [answer, setAnswer] = useState<{ query: string; places: Place[]; error: string | null } | null>(null)
  const query = typed?.trim() ?? ''
  const searching = query.length >= SEARCH_FROM
  // Nearness orders the answers; a map that moves on does not search again.
  const nearRef = useRef(near)
  useEffect(() => {
    nearRef.current = near
  }, [near])
  useEffect(() => {
    if (!searching) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      searchPlaces(query, { cities, near: nearRef.current, signal: controller.signal }).then(
        (places) => setAnswer({ query, places, error: null }),
        (error: unknown) => {
          if (controller.signal.aborted) return
          setAnswer({ query, places: [], error: error instanceof Error ? error.message : 'Search is unavailable.' })
        },
      )
    }, SEARCH_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query, searching, cities])
  const current = searching && answer?.query === query ? answer : null
  const places = current?.places ?? []
  const combobox = useSearchCombobox({
    items: places,
    resetKey: query,
    expanded: places.length > 0,
    activateOnHover: true,
    onPick: (place) => {
      setTyped(null)
      onPick(place)
    },
  })
  return (
    <div className="space-y-1">
      <FormField label={label} htmlFor={`${combobox.listId}-box`}>
        <SearchComboboxInput
          id={`${combobox.listId}-box`}
          combobox={combobox}
          icon
          data-map-search-input="false"
          placeholder={placeholder}
          value={typed ?? chosen ?? ''}
          onChange={(event) => {
            setTyped(event.target.value)
            if (chosen) onClear?.()
          }}
          onClear={() => {
            setTyped('')
            if (chosen) onClear?.()
          }}
        />
      </FormField>
      {places.length > 0 && (
        <SearchResultList
          combobox={combobox}
          aria-label={`${label} suggestions`}
          getKey={(place, index) => `${place.label}-${index}`}
          renderOption={(place) => place.label}
          className="rounded-md border bg-popover p-1 text-xs text-popover-foreground"
          optionClassName={({ active }) => `cursor-pointer rounded-sm px-2 py-1.5 ${active ? 'bg-accent' : ''}`}
        />
      )}
      {current && !places.length && <Note role="status">{current.error ?? 'No place found by that name.'}</Note>}
    </div>
  )
}
