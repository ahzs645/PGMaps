import { useDeferredValue, useMemo, useState } from 'react'
import { SearchResultContent } from '@/components/ui/search-combobox'
import { SearchPalette } from '@/components/ui/search-palette'
import { searchParts, type StepPart } from './registry'
import type { EditorStep } from './steps'

/** One search over everything the steps have registered. */
export default function EditorSearch({
  parts,
  step,
  onClose,
}: {
  parts: readonly StepPart[]
  step: EditorStep
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  // Typing stays ahead of the lists.
  const asked = useDeferredValue(query)
  const items = useMemo(() => searchParts(parts, asked, step), [parts, asked, step])
  const short = query.trim().length < 2
  return (
    <SearchPalette
      open
      onOpenChange={(open) => !open && onClose()}
      title="Find on the map"
      description="Rooms, offices, people, paths, doors, lifts and stairs"
      placeholder="Room, office, person, path, door, lift or stairs"
      query={query}
      onQueryChange={setQuery}
      items={items}
      onPick={(item) => item.open()}
      getKey={(item) => item.kind + '/' + item.id}
      getGroup={(item) => item.kind}
      pickHint="Show"
      empty={short ? 'Type at least two letters or numbers.' : 'Nothing on the map matches.'}
      renderOption={({ icon: Icon, name, detail }) => (
        <SearchResultContent
          icon={<Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
          title={name}
          detail={detail || undefined}
        />
      )}
    />
  )
}
