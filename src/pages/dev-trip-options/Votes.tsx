/** Yes or no from each traveller: the buttons on an option or a place, who can vote, and sending votes by a link. */
import { Plus, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CopyButton } from '@/components/ui/copy-button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { SITE_CONFIG } from '@/lib/siteConfig'
import type { TripOptions, Vote } from '@/lib/tripOptions/model'
import {
  addVoter,
  ballotFragment,
  ballotOf,
  castVote,
  readBallot,
  removeVoter,
  spareNames,
  takeBallot,
  tally,
  votersOf,
  votesWords,
  type Votable,
} from '@/lib/tripOptions/votes'
import { cn } from '@/lib/utils'
import { YOU, plural, type Edit } from './shared'
import { useVoter, VoterContext } from './voter'

const KEY = 'pgmaps-trip-options-voter'

export function VoterProvider({ trip, children }: { trip: TripOptions | null; children: ReactNode }) {
  const [kept, setKept] = useState(() => {
    try {
      return localStorage.getItem(KEY) ?? ''
    } catch {
      return ''
    }
  })
  const who = trip ? votersOf(trip).find((name) => name === kept) : undefined
  const setWho = useCallback((name: string) => {
    setKept(name)
    try {
      localStorage.setItem(KEY, name)
    } catch {
      // Storage refused: it holds until the page closes.
    }
  }, [])
  return (
    <VoterContext.Provider value={useMemo(() => ({ who, setWho }), [who, setWho])}>{children}</VoterContext.Provider>
  )
}

const HANDS = [
  { vote: 'yes', icon: ThumbsUp, words: 'Yes to' },
  { vote: 'no', icon: ThumbsDown, words: 'No to' },
] as const

export function VoteButtons({
  trip,
  about,
  title,
  edit,
}: {
  trip: TripOptions
  about: Votable
  title: string
  edit: Edit
}) {
  const { who, setWho } = useVoter()
  /** Pressed before anybody said who they are. */
  const [waiting, setWaiting] = useState<Vote | null>(null)
  const said = tally(trip, about)
  const cast = (name: string, vote: Vote) =>
    void edit((t) => castVote(t, about, name, tally(t, about)[vote].includes(name) ? null : vote, YOU))
  return (
    <Popover open={!!waiting} onOpenChange={(open) => !open && setWaiting(null)}>
      <PopoverAnchor asChild>
        <span className="inline-flex" role="group" aria-label={`Votes on ${title}`} data-testid={`votes-${about}`}>
          {HANDS.map(({ vote, icon: Icon, words }) => {
            const mine = !!who && said[vote].includes(who)
            const count = said[vote].length
            return (
              <Button
                key={vote}
                size="xs"
                variant="ghost"
                className="gap-1 px-1.5 tabular-nums"
                aria-pressed={mine}
                aria-label={`${words} ${title}, ${count}`}
                title={votesWords(said) || (vote === 'yes' ? 'Vote yes' : 'Vote no')}
                onClick={() => (who ? cast(who, vote) : setWaiting(vote))}
              >
                <Icon className={cn(mine && 'fill-current')} aria-hidden /> {count || null}
              </Button>
            )
          })}
        </span>
      </PopoverAnchor>
      <PopoverContent align="start" className="w-64">
        <WhoVotes
          trip={trip}
          edit={edit}
          onPick={(name) => {
            setWho(name)
            if (waiting) cast(name, waiting)
            setWaiting(null)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/** Pick who you are, or add yourself. */
function WhoVotes({ trip, edit, onPick }: { trip: TripOptions; edit: Edit; onPick: (name: string) => void }) {
  const { who } = useVoter()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const voters = votersOf(trip)
  return (
    <div className="space-y-2 text-xs">
      <p className="font-semibold">Who is voting here?</p>
      {!!voters.length && (
        <div className="flex flex-wrap gap-1.5">
          {voters.map((voter) => (
            <Button
              key={voter}
              size="xs"
              type="button"
              variant={voter === who ? 'secondary' : 'outline'}
              aria-pressed={voter === who}
              onClick={() => onPick(voter)}
            >
              {voter}
            </Button>
          ))}
        </div>
      )}
      <form
        className="space-y-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          // A form inside a popover also reaches the form the popover is in.
          event.stopPropagation()
          const next = name.trim() || spareNames(trip)[0] || ''
          edit((t) => addVoter(t, next, YOU)).then(
            (now) => {
              setName('')
              setError('')
              onPick(votersOf(now).at(-1)!)
            },
            (problem: Error) => setError(problem.message),
          )
        }}
      >
        <FormField label={voters.length ? 'Somebody else' : 'Your name'} error={error || undefined}>
          <input
            className={FORM_INPUT_CLASS}
            value={name}
            maxLength={40}
            placeholder={spareNames(trip)[0] ?? 'Name'}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>
        <Button size="xs" variant="outline" type="submit">
          <Plus aria-hidden /> Add
        </Button>
      </form>
    </div>
  )
}

/** Under Trip settings: who votes, who this browser is, and passing votes on. */
export function VotersFields({ trip, edit }: { trip: TripOptions; edit: Edit }) {
  const { who, setWho } = useVoter()
  const [link, setLink] = useState('')
  const [said, setSaid] = useState<{ tone?: 'error'; text: string } | null>(null)
  const mine = who ? ballotOf(trip, who) : null
  const count = Object.keys(mine?.votes ?? {}).length
  const voters = votersOf(trip)
  return (
    <section className="space-y-3 border-t pt-4" aria-label="Voting">
      <div>
        <h3 className="text-xs font-semibold">Voting</h3>
        <p className="text-xs text-muted-foreground">
          Everyone opens the same zip, votes in their own browser and sends their votes as a link.
        </p>
      </div>
      <WhoVotes trip={trip} edit={edit} onPick={setWho} />
      {!!voters.length && (
        <ul className="divide-y text-xs">
          {voters.map((name) => (
            <li key={name} className="flex items-center justify-between gap-2 py-1">
              <span>
                {name}
                {name === who && <span className="text-muted-foreground"> (you)</span>}
              </span>
              <span className="flex items-center gap-1 text-muted-foreground">
                {plural(Object.keys(ballotOf(trip, name).votes).length, 'vote')}
                <ConfirmRemoveButton
                  label={`Remove ${name}`}
                  question={`Remove ${name}?`}
                  detail="Their votes go with them."
                  onConfirm={() => void edit((t) => removeVoter(t, name, YOU))}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      {mine && count > 0 && <SendVotes trip={trip} who={mine.who} count={count} />}
      <form
        className="space-y-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          const taken = { count: 0, who: '' }
          edit((t) => {
            const ballot = readBallot(link.trim())
            const result = takeBallot(t, ballot, YOU)
            Object.assign(taken, { count: result.count, who: ballot.who })
            return result.trip
          }).then(
            () => {
              setLink('')
              setSaid({ text: `${plural(taken.count, 'vote')} from ${taken.who} added.` })
            },
            (problem: Error) => setSaid({ tone: 'error', text: problem.message }),
          )
        }}
      >
        <FormField label="A link with votes that you were sent">
          <input
            className={FORM_INPUT_CLASS}
            value={link}
            placeholder="Paste it here"
            onChange={(event) => setLink(event.target.value)}
          />
        </FormField>
        <Button size="xs" variant="outline" type="submit" disabled={!link.trim()}>
          Add their votes
        </Button>
        {said && <InlineAlert tone={said.tone}>{said.text}</InlineAlert>}
      </form>
    </section>
  )
}

function SendVotes({ trip, who, count }: { trip: TripOptions; who: string; count: number }) {
  const link = useMemo(() => {
    try {
      const page = `${SITE_CONFIG.origin.replace(/\/+$/, '')}/dev/trip-options/?trip=${encodeURIComponent(trip.id)}`
      return page + ballotFragment(ballotOf(trip, who))
    } catch {
      return null
    }
  }, [trip, who])
  if (!link) return <InlineAlert>There are too many votes for a link. Send the zip instead.</InlineAlert>
  return (
    <p className="flex items-center gap-2 text-xs">
      <CopyButton text={link} className={buttonVariants({ size: 'xs', variant: 'outline' })}>
        Copy a link with my {plural(count, 'vote')}
      </CopyButton>
    </p>
  )
}
