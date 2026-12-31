/**
 * What each traveller thinks of an option, a place or a thing to do: yes, no or nothing yet. There is no server, so
 * everyone votes in their own copy of the trip and sends one link with their votes. Pure and DOM-free.
 */
import { strFromU8, strToU8 } from 'fflate'
import { fromBase64Url, toBase64Url } from '../bytes'
import { asRecord, cleanText } from '../library/model'
import { edited, optionName, without, type Author } from './edits'
import { MAX_VOTERS, readVote, readVotes, type TripOptions, type Vote } from './model'
import { partyOf } from './party'
import { tripPlaces } from './places'
import { findOption, tripDecisions } from './resolve'
import { findThing } from './things'

/** What a vote is on: `option/<decision>/<option>`, `place/<id>` or `thing/<id>`. */
export type Votable = `option/${string}/${string}` | `place/${string}` | `thing/${string}`

export const votersOf = (trip: TripOptions): string[] => trip.work.voters ?? []
const sameVoter = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** What it is called, or undefined when the trip has no such thing any more. */
export function votableName(trip: TripOptions, about: string): string | undefined {
  const [kind, id, optionId] = about.split('/')
  if (kind === 'place') return Object.hasOwn(tripPlaces(trip), id) ? tripPlaces(trip)[id].name : undefined
  if (kind === 'thing') return findThing(trip, id)?.title
  const decision = tripDecisions(trip).find((item) => item.id === id)
  const option = decision && findOption(decision, optionId)
  return option && optionName(option)
}

/** Who said yes and who said no, in the order the travellers are listed. */
export function tally(trip: TripOptions, about: Votable): Record<Vote, string[]> {
  const votes = trip.work.votes?.[about] ?? {}
  const said = (vote: Vote) => votersOf(trip).filter((name) => votes[name] === vote)
  return { yes: said('yes'), no: said('no') }
}
/** Yes votes less no votes, to put the options in order by. */
export const standing = (trip: TripOptions, about: Votable) => {
  const { yes, no } = tally(trip, about)
  return yes.length - no.length
}
export const votesWords = ({ yes, no }: Record<Vote, string[]>) =>
  [yes.length && `Yes: ${yes.join(', ')}`, no.length && `No: ${no.join(', ')}`].filter(Boolean).join('. ')

export function addVoter(trip: TripOptions, given: string, author: Author): TripOptions {
  const name = cleanText(given, 40)
  if (!name) throw Error('Give the traveller a name.')
  const voters = votersOf(trip)
  if (voters.some((known) => sameVoter(known, name))) throw Error(`${name} is on the list already.`)
  if (voters.length >= MAX_VOTERS) throw Error(`Up to ${MAX_VOTERS} people can vote.`)
  return edited(trip, { voters: [...voters, name] }, author, `${name} can vote`)
}

/** Their votes go with them. */
export function removeVoter(trip: TripOptions, name: string, author: Author): TripOptions {
  const votes = readVotes(
    trip.work.votes,
    votersOf(trip).filter((known) => known !== name),
  )
  return edited(
    trip,
    { voters: votersOf(trip).filter((known) => known !== name), votes },
    author,
    `${name} left the vote`,
  )
}

export function castVote(trip: TripOptions, about: Votable, who: string, vote: Vote | null, author: Author) {
  if (!votersOf(trip).includes(who)) throw Error('Say who is voting first.')
  const title = votableName(trip, about)
  if (!title) throw Error('That is not in this trip.')
  const others = without(trip.work.votes?.[about] ?? {}, who)
  const votes = { ...trip.work.votes, [about]: vote ? { ...others, [who]: vote } : others }
  return edited(trip, { votes }, author, `${who}: ${vote ?? 'no vote'} on ${title}`)
}

// --- Sending them ------------------------------------------------------------------------------

export interface Ballot {
  /** The id of the trip. */
  trip: string
  who: string
  votes: Record<string, Vote>
}
export const BALLOT_FRAGMENT = '#votes=v1.'
const MAX_LINK = 7500

export function ballotOf(trip: TripOptions, who: string): Ballot {
  const votes = Object.entries(trip.work.votes ?? {}).flatMap(([about, by]) => (by[who] ? [[about, by[who]]] : []))
  return { trip: trip.id, who, votes: Object.fromEntries(votes) as Record<string, Vote> }
}

/** The part of a link after the page: browsers never send it to a server. */
export function ballotFragment(ballot: Ballot): string {
  const fragment = BALLOT_FRAGMENT + toBase64Url(strToU8(JSON.stringify(ballot)))
  if (fragment.length > MAX_LINK) throw Error('Too many votes for a link. Send the zip instead.')
  return fragment
}

/** The votes in a link, wherever it points, or in the fragment alone. */
export function readBallot(link: string): Ballot {
  const [, token] = /#votes=v1\.([\w-]+)\s*$/.exec(link) ?? []
  try {
    if (!token || token.length > MAX_LINK) throw Error()
    const { trip, who, votes } = asRecord(JSON.parse(strFromU8(fromBase64Url(token)))) ?? {}
    const name = cleanText(who, 40)
    if (typeof trip !== 'string' || !name) throw Error()
    const read = Object.entries(asRecord(votes) ?? {}).flatMap(([about, vote]) => {
      const known = readVote(vote)
      return known ? [[about, known] as const] : []
    })
    return { trip, who: name, votes: Object.fromEntries(read) }
  } catch {
    throw Error('This is not a link with votes, or part of it is missing.')
  }
}

/** Takes all of one person's votes from a link in place of those here. What the trip no longer has is left out. */
export function takeBallot(trip: TripOptions, ballot: Ballot, author: Author): { trip: TripOptions; count: number } {
  if (ballot.trip !== trip.id) throw Error('These votes are for another trip.')
  const known = votersOf(trip).find((name) => sameVoter(name, ballot.who))
  const listed = known ? trip : addVoter(trip, ballot.who, author)
  const who = known ?? votersOf(listed).at(-1)!
  const votes =
    readVotes(
      listed.work.votes,
      votersOf(listed).filter((name) => name !== who),
    ) ?? {}
  let count = 0
  for (const [about, vote] of Object.entries(ballot.votes)) {
    if (!votableName(trip, about)) continue
    votes[about] = { ...votes[about], [who]: vote }
    count++
  }
  return { trip: edited(listed, { votes }, author, `${who}: ${count} votes from a link`), count }
}

/** Names to begin with, so that nobody types where one press will do. */
export const spareNames = (trip: TripOptions) =>
  Array.from({ length: Math.min(partyOf(trip), MAX_VOTERS) }, (_, n) => `Traveller ${n + 1}`).filter(
    (name) => !votersOf(trip).includes(name),
  )
