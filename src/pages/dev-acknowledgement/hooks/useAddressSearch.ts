import { useCallback, useEffect, useRef, useState } from 'react'
import { AddressInputError, findLocations, locationFromCoordinates } from '../geocode'
import type { GeocodeResult } from '../types'

const KEPT = 'Your confirmed locations have been kept.'

/** One address search at a time: typing, choosing or starting again drops whatever is in flight. */
export function useAddressSearch() {
  const [address, setAddressText] = useState('')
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
  const run = async (find: (signal: AbortSignal) => Promise<GeocodeResult[]>, failed: string) => {
    cancel()
    const request = new AbortController()
    controller.current = request
    setStatus('loading')
    try {
      const found = await find(request.signal)
      if (request.signal.aborted) return
      if (!found.length) return fail(`No B.C. address or place matched. Check the spelling and try again. ${KEPT}`)
      setMatches(found)
      setStatus('idle')
    } catch (reason) {
      if (request.signal.aborted) return
      fail(reason instanceof AddressInputError ? `${reason.message} ${KEPT}` : `${failed} ${KEPT}`)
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
    cancel,
    search: (value: string) => {
      if (value.trim())
        return run(
          (signal) => findLocations(value.trim(), signal),
          'Address search failed. Check the address and try again.',
        )
      cancel()
      fail('Enter a B.C. address or coordinates.')
    },
    /** The device's own position: it is not sent to the geocoder, only compared with the sources here. */
    locate: () =>
      run(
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
