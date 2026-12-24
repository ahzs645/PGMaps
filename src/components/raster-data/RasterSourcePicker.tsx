/**
 * Chooses a raster source: the readable ones grouped by what they show, the person's own after them,
 * a year where the source has several, the source's grid, date and licence under it, the sources
 * that cannot be read here with why and how to use them instead, and a way to add one's own. Every
 * page offering raster data uses this one picker over the one catalogue.
 */
import { useState } from 'react'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { sourcesByTheme } from '@/lib/rasterSources/catalogue'
import type { RasterSource, RasterTheme } from '@/lib/rasterSources/types'
import type { LonLatBounds } from '@/lib/rasterSources/window'
import { AddRasterSource } from './AddRasterSource'
import { myRasterSources, useMyRasterSources } from './myRasterSources'

export function RasterSourcePicker({
  themes,
  value,
  onChange,
  year,
  onYear,
  exclude = [],
  onFit,
  startAdding = false,
  placeholder,
}: {
  themes: readonly RasterTheme[]
  value: string
  onChange: (id: string) => void
  year?: number
  onYear?: (year: number) => void
  /** Built-in sources a host offers elsewhere. */
  exclude?: readonly string[]
  /** Fits the map to a link or files the person adds. */
  onFit?: (bounds: LonLatBounds) => void
  /** Opens the form for one's own source at first: a theme with nothing built in to choose. */
  startAdding?: boolean
  /** Shown while nothing is chosen. */
  placeholder?: string
}) {
  const mine = useMyRasterSources()
  const [othersOpen, setOthersOpen] = useState(false)
  const [adding, setAdding] = useState(startAdding)
  const groups = sourcesByTheme(themes).map((g) => ({
    ...g,
    sources: g.sources.filter((s) => !exclude.includes(s.id)),
  }))
  const own = mine.sources.filter((s) => themes.includes(s.theme))
  const readable = groups.map((g) => ({ ...g, sources: g.sources.filter((s) => s.access.kind !== 'none') }))
  const others = groups.flatMap((g) => g.sources.filter((s) => s.access.kind === 'none'))
  const chosen: RasterSource | undefined = [...readable.flatMap((g) => g.sources), ...own].find((s) => s.id === value)
  return (
    <div className="space-y-1" data-testid="raster-source-picker">
      <StyledSelect
        className="h-8 w-full rounded-md border bg-background px-2 text-xs"
        value={value}
        onValueChange={onChange}
        aria-label="Data source"
        placeholder={placeholder}
      >
        {readable
          .filter((g) => g.sources.length)
          .map((g) => (
            <optgroup key={g.theme} label={g.label}>
              {g.sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </optgroup>
          ))}
        {own.length > 0 && (
          <optgroup label="Your sources">
            {own.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </optgroup>
        )}
      </StyledSelect>
      {chosen?.years && chosen.years.length > 1 && onYear && (
        <StyledSelect
          className="h-8 w-full rounded-md border bg-background px-2 text-xs"
          value={String(year ?? chosen.years.at(-1))}
          onValueChange={(v) => onYear(Number(v))}
          aria-label="Year"
        >
          {[...chosen.years].reverse().map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </StyledSelect>
      )}
      {chosen && (
        <p className="text-2xs text-muted-foreground">
          {chosen.detail}.{' '}
          {chosen.id.startsWith('my:') ? (
            <Button
              size="2xs"
              variant="ghost"
              className="h-auto px-1 py-0 text-2xs"
              onClick={() => {
                myRasterSources.remove(chosen.id)
                const first = readable.find((g) => g.sources.length)?.sources[0]
                if (first) onChange(first.id)
              }}
            >
              <Trash2 className="size-3" aria-hidden="true" />
              Remove
            </Button>
          ) : (
            <a className="underline-offset-2 hover:underline" href={chosen.page} target="_blank" rel="noreferrer">
              {chosen.licence}
              {chosen.commercial === false ? ', not for commercial use' : ''}
            </a>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-x-3">
        <button
          type="button"
          className="flex items-center gap-1 text-2xs text-muted-foreground hover:text-foreground"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <Plus className="size-3" aria-hidden="true" />
          Add your own
        </button>
        {others.length > 0 && (
          <button
            type="button"
            className="flex items-center gap-1 text-2xs text-muted-foreground hover:text-foreground"
            aria-expanded={othersOpen}
            onClick={() => setOthersOpen(!othersOpen)}
          >
            {othersOpen ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            Other sources ({others.length})
          </button>
        )}
      </div>
      {adding && (
        <AddRasterSource
          themes={themes}
          defaultTheme={themes[0]}
          onFit={onFit}
          onAdded={(source) => {
            if (themes.includes(source.theme)) onChange(source.id)
            setAdding(false)
          }}
        />
      )}
      {othersOpen && (
        <ul className="space-y-2 rounded-md border p-2" data-testid="raster-other-sources">
          {others.map((other) => (
            <li key={other.id} className="space-y-0.5">
              <a
                className="font-medium underline-offset-2 hover:underline"
                href={other.page}
                target="_blank"
                rel="noreferrer"
              >
                {other.label}
              </a>
              <p className="text-2xs text-muted-foreground">{other.detail}</p>
              <p className="text-2xs">
                <span className="text-muted-foreground">Not drawn here: </span>
                {other.unavailable}
              </p>
              {other.instead && <p className="text-2xs">{other.instead}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
