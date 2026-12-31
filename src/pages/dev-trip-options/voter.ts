import { createContext, useContext } from 'react'

/** Who this browser votes as, kept here and not in the trip: everybody has the same trip. */
export interface Voter {
  who: string | undefined
  setWho: (name: string) => void
}
export const VoterContext = createContext<Voter>({ who: undefined, setWho: () => {} })
export const useVoter = () => useContext(VoterContext)
