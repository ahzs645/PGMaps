/** The photos that need correction, with what was said of each, to work through one by one. */
import { useMemo } from 'react'
import { Flag } from 'lucide-react'
import { SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { Dot } from './Dot'
import { beforeOf, lastWork, moveWords, workedOn } from './agentWork'
import { fixAbouts, fixColours, fixLine, fixStateLine, fixStates, photosToFix, talkOf, type FixState } from './fixes'
import type { LibraryPhoto } from './library'

export type FixesShown = '' | 'left' | 'agent' | FixState

export function FixList({
  photos,
  shown,
  state,
  urls,
  last,
  onState,
  onChoose,
}: {
  photos: readonly LibraryPhoto[]
  /** Those of the state that is asked for. */
  shown: readonly LibraryPhoto[]
  state: FixesShown
  urls: ReadonlyMap<string, string>
  /** The one that was open, to come back to. */
  last: string
  onState: (state: FixesShown) => void
  onChoose: (id: string) => void
}) {
  const counts = useMemo(() => {
    const all = photosToFix(photos, '')
    const of = (state: FixState) => all.filter(({ fix }) => fix!.state === state).length
    return {
      all: all.length,
      open: of('open'),
      look: of('look'),
      done: of('done'),
      agent: workedOn(photos).length,
    }
  }, [photos])
  if (!counts.all)
    return (
      <SidebarSection title="Nothing to correct" className="space-y-1 text-sm">
        <p>Open a photo, and choose “Needs correction” where it does not sit right on the model.</p>
        <p>Say what is off, or draw it on the picture. An AI agent can then work through the list.</p>
      </SidebarSection>
    )
  return (
    <>
      <SidebarSection>
        <SelectField label="Show" value={state} onChange={(event) => onState(event.target.value as FixesShown)}>
          <option value="left">Not settled yet ({counts.open + counts.look})</option>
          {(Object.keys(fixStates) as FixState[]).map((one) => (
            <option key={one} value={one}>
              {fixStates[one]} ({counts[one]})
            </option>
          ))}
          <option value="agent">What the agent did ({counts.agent})</option>
          <option value="">All ({counts.all})</option>
        </SelectField>
        {state === 'agent' && (
          <p className="mt-2 text-xs text-muted-foreground">
            {counts.agent
              ? 'Photos that an AI agent or a search changed or wrote about. Open one, compare Before with Now, and answer in its comments.'
              : 'Nothing yet. What an AI agent changes from now on is listed here, with how the photo stood before.'}
          </p>
        )}
      </SidebarSection>
      <SidebarSection
        title={`${state === 'agent' ? 'What the agent did' : 'Corrections'} · ${shown.length}`}
        icon={Flag}
      >
        <div className="-mx-3">
          <VirtualResultList
            items={shown}
            getKey={({ id }) => id}
            estimateSize={68}
            label="Photos that need correction"
            revealKey={last || null}
          >
            {(photo) => {
              const fix = photo.fix!
              const url = urls.get(photo.id)
              const talk = talkOf(fix).length
              const work = state === 'agent' ? lastWork(photo) : undefined
              const before = work && beforeOf(photo)
              return (
                <ResultRow
                  title={<span className="line-clamp-2 whitespace-normal">{work ? work.text : fixLine(fix)}</span>}
                  subtitle={[
                    photo.title ?? photo.name,
                    before && moveWords(before, photo.camera!),
                    !work && fix.about !== 'unsure' && fixAbouts[fix.about],
                    fix.notes && `${fix.notes.length} drawn`,
                    talk > 1 && `${talk} comments`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  meta={
                    <span className="inline-flex items-center gap-1">
                      <Dot colour={fixColours[fix.state]} /> {fixStateLine(fix)}
                    </span>
                  }
                  leading={
                    url ? (
                      <img src={url} alt="" loading="lazy" className="h-12 w-16 rounded object-cover" />
                    ) : (
                      <span className="block h-12 w-16 rounded bg-muted" />
                    )
                  }
                  onClick={() => onChoose(photo.id)}
                />
              )
            }}
          </VirtualResultList>
        </div>
      </SidebarSection>
    </>
  )
}
