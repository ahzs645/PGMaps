import type { ReactNode } from 'react'
import { ExternalLink } from '@/components/ui/text-button'
import type { DraftSource } from '../draftStorage'
import { findNationProfile, type NationRegistryEntry } from '../organizations/nations'
import type { CandidateNation } from '../types'
import { NationGuidance, NationWebsite } from './NationGuidance'

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 rounded-md border bg-card p-4" aria-labelledby={id}>
      <h2 id={id} className="text-sm font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

export const nationProfiles = (nations: CandidateNation[]) =>
  [
    ...new Set(nations.map(({ id, name, preferredName }) => findNationProfile({ id, names: [preferredName, name] }))),
  ].filter((item): item is NationRegistryEntry => Boolean(item?.website || item?.guidance))

/** The Nations' own words first, then where the draft comes from, then what to weigh before saying it. */
export function DraftAside({
  nations,
  sources,
  saved,
}: {
  nations: CandidateNation[]
  sources: DraftSource[]
  /** The wording was edited or recovered, so these are the sources kept with it. */
  saved: boolean
}) {
  const profiles = nationProfiles(nations)
  const quoted = profiles.filter((item) => item.guidance?.length)
  const others = profiles.filter((item) => !item.guidance?.length && item.website)
  return (
    <aside aria-label="Guidance and sources" className="min-w-0 space-y-4">
      {profiles.length > 0 && (
        <Card id="ack-nations-say" title="What the Nations say">
          <p className="text-xs leading-5 text-muted-foreground">
            {quoted.length
              ? 'In each Nation’s own words. Follow them over the draft where they differ.'
              : 'None of these Nations has a page on acknowledgment that we found. Their own sites are the place to check.'}
          </p>
          {quoted.map((profile) => (
            <div key={profile.canonical} className="space-y-2 border-t pt-2">
              <h3 className="break-words text-xs font-semibold">{profile.canonical}</h3>
              <NationGuidance profile={profile} />
              <NationWebsite profile={profile} />
            </div>
          ))}
          {others.length > 0 && (
            <ul className="space-y-1 border-t pt-2">
              {others.map((profile) => (
                <li key={profile.canonical}>
                  <NationWebsite profile={profile} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {(sources.length > 0 || saved) && (
        <Card id="ack-draft-sources" title="Sources for this draft">
          {saved && (
            <p className="text-xs leading-5 text-muted-foreground">
              {sources.length
                ? 'Kept with your wording. What you added may need its own.'
                : 'No source was kept with this wording.'}
            </p>
          )}
          <ul className="space-y-1">
            {sources.map((source) => (
              <li key={source.url}>
                <ExternalLink href={source.url}>{source.title}</ExternalLink>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card id="ack-before" title="Before you say it">
        <ul className="space-y-2 text-xs leading-5">
          <li>An acknowledgment is not a welcome. Only the Nation whose territory it is can welcome people to it.</li>
          <li>
            Say the Nations in the present tense. Michelle Nahanee, a Squamish educator, asks people to “consider each
            word critically” rather than read a script.{' '}
            <ExternalLink href="https://www.cbc.ca/news/indigenous/land-acknowledgments-what-s-wrong-with-them-1.6217931">
              CBC
            </ExternalLink>
          </li>
          <li>
            Debbie Reese, of Nambé Pueblo, suggests finding out what the Nations you name are doing today, and giving
            your audience a task.{' '}
            <ExternalLink href="https://americanindiansinchildrensliterature.blogspot.com/2019/03/are-you-planning-to-do-land.html">
              Her advice
            </ExternalLink>
          </li>
        </ul>
      </Card>
    </aside>
  )
}
