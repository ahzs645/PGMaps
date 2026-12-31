/** The matcher's second look at photos that a person placed, now that it is known where to look. */
import { useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { comparable } from './handPlacing'
import { levelName, stateOf, states, type LibraryPhoto } from './library'
import { FROM_ALIKE, type AlikeSearch } from './useAlikeSearch'

export function SecondLook({
  placed,
  search: { among, looking, trouble, look, stop },
  urls,
  open,
  busy,
  onChoose,
}: {
  /** What was placed since the page was opened, the last first. */
  placed: readonly LibraryPhoto[]
  search: AlikeSearch
  /** Each photo's small picture. */
  urls: ReadonlyMap<string, string>
  /** The photo that is open. */
  open?: string
  busy: boolean
  onChoose: (id: string) => void
}) {
  const these = placed.map(({ id }) => id).join()
  /** The ones it was done with: another photo placed asks for it again. */
  const [compared, setCompared] = useState('')
  const second = comparable(placed, (id) => urls.has(id))
  const matched = placed.filter(({ how }) => how === FROM_ALIKE).length
  if (!placed.length) return null
  return (
    <SidebarSection title={`Placed now · ${placed.length}`} icon={Sparkles} className="space-y-2">
      {looking !== undefined ? (
        <div className="flex items-center justify-between gap-2">
          <p role="status" className="text-xs">
            Comparing with photos nearby… {Math.round(looking * 100)}%
          </p>
          <Button size="xs" variant="outline" onClick={stop}>
            Stop
          </Button>
        </div>
      ) : (
        <>
          {!!second.length && !!among.length && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={async () => {
                setCompared('')
                if (await look(second, { settles: true })) setCompared(these)
              }}
            >
              <Sparkles /> Compare with photos nearby
            </Button>
          )}
          {compared === these && !trouble && (
            <p role="status" className="text-xs text-muted-foreground">
              {matched
                ? `${matched} of ${placed.length} matched to photos nearby. The others stay where you put them.`
                : 'No match with the photos nearby. They stay where you put them.'}
            </p>
          )}
          {trouble && <p className="text-xs">{trouble}</p>}
        </>
      )}
      <div className="max-h-60 overflow-y-auto">
        {placed.map((one) => (
          <ResultRow
            key={one.id}
            title={one.title ?? one.name}
            meta={[one.level && levelName(one.level), states[stateOf(one)]].filter(Boolean).join(' · ')}
            leading={
              urls.has(one.id) && (
                <img src={urls.get(one.id)} alt="" loading="lazy" className="h-10 w-14 rounded object-cover" />
              )
            }
            selected={one.id === open}
            onClick={() => onChoose(one.id)}
          />
        ))}
      </div>
    </SidebarSection>
  )
}
