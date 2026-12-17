/**
 * Which renderer draws a live scene (`docs/engine-live-scenes.md`, **Choosing**): automatically (the page's engines in
 * order, then its own picture), one engine, or the page's own picture, with a plain note of why the page is drawing
 * for itself when it is. Opt-in: a page passes the engines it lists and its own picture's name, and keeps the choice
 * in this browser with `useStoredEnginePreference`.
 */

import { useCallback, useState } from 'react'
import { parsePreference, type EnginePreference, type LiveEngineId } from '@/lib/engines/chooseEngine'
import { SelectField } from './form-field'

export type RendererChoiceEngine = { id: LiveEngineId; label: string }

export function RendererChoiceField({
  label = 'Drawn by',
  ownLabel,
  engines,
  value,
  onChange,
  note,
  className,
}: {
  label?: string
  /** The page's own picture, as the road view names its own renderer ("PGMaps"). */
  ownLabel: string
  /** The engines the page would use, in its order. */
  engines: readonly RendererChoiceEngine[]
  value: EnginePreference
  onChange: (value: EnginePreference) => void
  /** Why the page's own picture is drawing, in plain words, or nothing. */
  note?: string | null
  className?: string
}) {
  const automatic = `Automatic: ${[...engines.map((engine) => engine.label), ownLabel].join(', then ')}`
  return (
    <SelectField
      label={label}
      value={value}
      onValueChange={(next) =>
        onChange(
          parsePreference(
            next,
            engines.map((engine) => engine.id),
          ),
        )
      }
      description={note ?? undefined}
      fieldClassName={className}
    >
      <option value="auto">{automatic}</option>
      {engines.map((engine) => (
        <option key={engine.id} value={engine.id}>
          {engine.label}
        </option>
      ))}
      <option value="own">{ownLabel}</option>
    </SelectField>
  )
}

/**
 * The person's choice of renderer, kept in this browser under `storageKey`. Storage that is unavailable leaves the
 * choice for this session.
 */
export function useStoredEnginePreference(
  storageKey: string,
  engines: readonly LiveEngineId[],
): [EnginePreference, (value: EnginePreference) => void] {
  const [preference, setPreference] = useState<EnginePreference>(() => {
    try {
      return parsePreference(localStorage.getItem(storageKey), engines)
    } catch {
      return 'auto'
    }
  })
  const choose = useCallback(
    (value: EnginePreference) => {
      setPreference(value)
      try {
        localStorage.setItem(storageKey, value)
      } catch {
        /* The choice still holds for this session. */
      }
    },
    [storageKey],
  )
  return [preference, choose]
}
