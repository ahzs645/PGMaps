import { describe, expect, it } from 'vitest'
import { readTripOptions } from './model'
import { tripPlaces } from './places'
import { tripDecisions } from './resolve'
import { sampleTrip } from './sample'
import {
  addVoter,
  ballotFragment,
  ballotOf,
  castVote,
  readBallot,
  removeVoter,
  standing,
  takeBallot,
  tally,
  votersOf,
  votesWords,
  type Votable,
} from './votes'

const me = { by: 'You', at: '2026-12-31T00:00:00Z' }
const start = sampleTrip()
const [decision] = tripDecisions(start)
const option: Votable = `option/${decision.id}/${decision.options[0].id}`
const place: Votable = `place/${Object.keys(tripPlaces(start))[0]}`
const two = addVoter(addVoter(start, 'Ana', me), 'Ben', me)

describe('votes of the travellers', () => {
  it('counts yes and no by who said it, and one person says one thing', () => {
    let trip = castVote(two, option, 'Ana', 'yes', me)
    trip = castVote(trip, option, 'Ben', 'yes', me)
    trip = castVote(trip, option, 'Ana', 'no', me)
    expect(tally(trip, option)).toEqual({ yes: ['Ben'], no: ['Ana'] })
    expect(votesWords(tally(trip, option))).toBe('Yes: Ben. No: Ana')
    expect(standing(trip, option)).toBe(0)
    expect(tally(castVote(trip, option, 'Ana', null, me), option)).toEqual({ yes: ['Ben'], no: [] })
    expect(() => castVote(trip, option, 'Cy', 'yes', me)).toThrow('who is voting')
    expect(() => castVote(trip, 'place/nowhere', 'Ana', 'yes', me)).toThrow('not in this trip')
    expect(() => addVoter(trip, 'ana', me)).toThrow('already')
  })

  it('survives a file and drops what is no vote', () => {
    const trip = castVote(two, option, 'Ana', 'yes', me)
    expect(readTripOptions(JSON.parse(JSON.stringify(trip))).work.votes).toEqual({ [option]: { Ana: 'yes' } })
    const odd = { [option]: { Ana: 'maybe', Cy: 'yes' }, 'constructor/x': { Ana: 'yes' }, [place]: { Ben: 'no' } }
    const read = readTripOptions({ ...trip, work: { ...trip.work, votes: odd } })
    expect(read.work.votes).toEqual({ [place]: { Ben: 'no' } })
    expect(removeVoter(trip, 'Ana', me).work.votes).toBeUndefined()
  })

  it('goes to another copy of the trip by a link and takes the place of older votes', () => {
    const theirs = castVote(castVote(two, option, 'Ana', 'yes', me), place, 'Ana', 'no', me)
    const link = `https://example.org/dev/trip-options/?trip=${start.id}${ballotFragment(ballotOf(theirs, 'Ana'))}`
    // Here nobody knows Ana yet, and Ben has voted.
    const here = castVote(addVoter(start, 'Ben', me), option, 'Ben', 'no', me)
    const { trip, count } = takeBallot(here, readBallot(link), me)
    expect(count).toBe(2)
    expect(votersOf(trip)).toEqual(['Ben', 'Ana'])
    expect(tally(trip, option)).toEqual({ yes: ['Ana'], no: ['Ben'] })
    const later = takeBallot(trip, { trip: start.id, who: 'ana', votes: { [place]: 'yes', 'place/gone': 'yes' } }, me)
    expect(later.count).toBe(1)
    expect(tally(later.trip, option)).toEqual({ yes: [], no: ['Ben'] })
    expect(tally(later.trip, place).yes).toEqual(['Ana'])
    expect(() => takeBallot({ ...here, id: 'other' }, readBallot(link), me)).toThrow('another trip')
    expect(() => readBallot('https://example.org/#votes=v1.AAAA')).toThrow('not a link with votes')
    expect(() => readBallot('hello')).toThrow('not a link with votes')
  })
})
