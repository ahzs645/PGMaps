import { MapPin } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { ExternalLink } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { coordinates, geocoderPlaces, geocoderUrl, placeMatches, type WeatherPoint } from './locations'
import { useRemote } from './useRemote'

export function PlaceSearch({
  onSelect,
  active = true,
}: {
  onSelect: (point: WeatherPoint) => void
  active?: boolean
}) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState(0)
  const search = query.trim()
  const open = active && expanded
  const url = open ? geocoderUrl(search) : null
  const response = useRemote(url, geocoderPlaces, 350)
  const items = open ? placeMatches(search, response?.value ?? []) : []
  const pick = (index: number) => {
    if (!items[index]) return
    setQuery('')
    setSelected(0)
    setExpanded(false)
    inputRef.current?.blur()
    onSelect(items[index])
  }

  return (
    <div
      className="space-y-1.5 text-xs"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
      }}
    >
      <SearchInput
        ref={inputRef}
        icon
        role="combobox"
        aria-label="Find a place or coordinates"
        aria-autocomplete="list"
        aria-controls={open ? id : undefined}
        aria-activedescendant={items[selected] ? id + '-' + selected : undefined}
        aria-expanded={open}
        spellCheck={false}
        maxLength={120}
        autoComplete="off"
        placeholder="Find a place or lat, lon"
        value={query}
        className="rounded-md bg-[var(--ws-raised)] md:text-[13px]"
        onClear={() => {
          setQuery('')
          setSelected(0)
          inputRef.current?.focus()
        }}
        onFocus={() => setExpanded(true)}
        onClick={() => setExpanded(true)}
        onChange={(event) => {
          setQuery(event.currentTarget.value)
          setSelected(0)
          setExpanded(true)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape' && open) {
            event.preventDefault()
            event.stopPropagation()
            setExpanded(false)
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            setExpanded(true)
            const next = selected + (event.key === 'ArrowUp' ? -1 : 1)
            const index = items.length ? (next + items.length) % items.length : 0
            setSelected(index)
            document.getElementById(id + '-' + index)?.scrollIntoView({ block: 'nearest' })
          } else if (event.key === 'Enter') {
            event.preventDefault()
            if (open) pick(selected)
            else setExpanded(true)
          }
        }}
      />
      {open && (
        <div className="rounded-md border border-border bg-[var(--ws-raised)] p-1">
          <ul id={id} role="listbox" aria-label="Weather locations" className="max-h-56 overflow-y-auto">
            {items.map((item, index) => (
              <li
                key={item.lng + ',' + item.lat}
                role="option"
                id={id + '-' + index}
                aria-selected={index === selected}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(index)}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded px-2 py-2 hover:bg-white/5 touch:min-h-10',
                  selected === index && 'bg-white/10 text-[var(--ws-accent)]',
                )}
              >
                <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{item.label ?? coordinates(item)}</span>
              </li>
            ))}
          </ul>
          {url && !response && <InlineAlert loading>Searching worldwide…</InlineAlert>}
          {response?.error ? (
            <InlineAlert tone="warning">
              Place search unavailable. Enter latitude, longitude or pick the map.
            </InlineAlert>
          ) : (
            !items.length &&
            (!url || response) && (
              <InlineAlert>
                {url ? 'No matches. Try another place name.' : 'Enter a place or decimal latitude, longitude.'}
              </InlineAlert>
            )
          )}
          {response?.value && (
            <div className="px-2 pt-1 text-[11px] text-muted-foreground">
              Places by{' '}
              <ExternalLink href="https://open-meteo.com/en/docs/geocoding-api" hideIcon>
                Open-Meteo
              </ExternalLink>{' '}
              ·{' '}
              <ExternalLink href="https://www.geonames.org/" hideIcon>
                GeoNames
              </ExternalLink>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
