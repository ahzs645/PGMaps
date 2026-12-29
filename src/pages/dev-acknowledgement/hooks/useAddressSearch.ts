import { useCallback, useEffect, useRef, useState } from 'react'
import { AddressInputError, certainMatch, findLocations, locationFromCoordinates } from '../geocode'
import type { GeocodeResult } from '../types'

/**
 * One address search at a time: typing, choosing or starting again drops whatever is in flight. A plain
 * answer goes straight to `onCertain`; anything else waits in `matches` for a person to choose.
 */
export function useAddressSearch(onCertain: (result: GeocodeResult) => void) {
  const [address, setAddressText] = useState('')
  /** What the matches answer: the typed line, or nothing for the device's position. */
  const [searched, setSearched] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [error, setError] = useState('')
  /** Matches waiting for a person to choose one, best first. */
  const [matches, setMatches] = useState<GeocodeResult[]>([])
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  const cancel = useCallback(() => {
    controller.current?.abort()
    setStatus('idle')
    setMatches([])
    setError('')
  }, [])
  const fail = (message: string) => {
    setStatus('error')
    setError(message)
  }
  const run = async (typed: string, find: (signal: AbortSignal) => Promise<GeocodeResult[]>, failed: string) => {
    cancel()
    setSearched(typed)
    const request = new AbortController()
    controller.current = request
    setStatus('loading')
    try {
      const found = await find(request.signal)
      if (request.signal.aborted) return
      if (!found.length)
        return fail('No B.C. address or place matched. Try a street address or a town; postal codes do not work here.')
      setStatus('idle')
      const certain = typed ? certainMatch(typed, found) : null
      if (certain) {
        setAddressText('')
        onCertain(certain)
      } else setMatches(found)
    } catch (reason) {
      if (request.signal.aborted) return
      fail(reason instanceof AddressInputError ? reason.message : failed)
    }
  }
  return {
    address,
    setAddress: (value: string) => {
      cancel()
      setAddressText(value)
    },
    status,
    error,
    matches,
    searched,
    cancel,
    search: (value: string) => {
      if (value.trim())
        return run(
          value.trim(),
          (signal) => findLocations(value.trim(), signal),
          'Address search failed. Check the address and try again.',
        )
      cancel()
      fail('Enter a B.C. address or coordinates.')
    },
    /** The device's own position: it is not sent to the geocoder, only compared with the sources here. */
    locate: () =>
      run(
        '',
        () =>
          new Promise((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(
              ({ coords: { latitude, longitude, accuracy } }) =>
                resolve([
                  {
                    ...locationFromCoordinates({
                      latitude,
                      longitude,
                      label: `My location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`,
                    }),
                    matchPrecision: `Device position, within ${Math.max(1, Math.round(accuracy))} m`,
                  },
                ]),
              reject,
              { timeout: 15_000, maximumAge: 60_000 },
            ),
          ),
        'Your device did not share its position. Search for an address or place a pin.',
      ),
  }
}
export type AddressSearch = ReturnType<typeof useAddressSearch>
