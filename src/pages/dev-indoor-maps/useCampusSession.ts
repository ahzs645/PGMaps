/** Keeps the open campus photos in this browser as they are worked on, and offers the ones kept last time. */
import { useCallback, useEffect, useEffectEvent, useState } from 'react'

import {
  keepCampusPhotos,
  keepCampusSession,
  loadCampusPhotos,
  loadCampusSession,
  removeCampusSession,
  sessionOf,
  type CampusSession,
} from './campusPhotoStore'
import type { Shot } from './campusShot'
import type { Venue } from './mapFloors'

/** Long enough that a drag is one write. */
const QUIET_MS = 600
const NOT_KEPT = 'This browser could not keep the photos. Save the cameras before you close this tab.'

export function useCampusSession(venue: Venue, batch: string, shots: readonly Shot[]) {
  const [offer, setOffer] = useState<CampusSession | null>(null)
  const [problem, setProblem] = useState('')
  /** The batch whose photos are in the store. */
  const [stored, setStored] = useState('')
  useEffect(() => {
    let live = true
    void loadCampusSession().then((session) => live && setOffer(session))
    return () => {
      live = false
    }
  }, [])
  const files = useEffectEvent(() => shots.map((shot) => shot.file))
  useEffect(() => {
    if (!batch || stored === batch) return
    let live = true
    keepCampusPhotos(batch, files()).then(
      () => {
        if (!live) return
        setStored(batch)
        setProblem('')
      },
      () => live && setProblem(NOT_KEPT),
    )
    return () => {
      live = false
    }
  }, [batch, stored])
  useEffect(() => {
    if (!batch || stored !== batch || !shots.length) return
    const timer = window.setTimeout(() => {
      keepCampusSession(sessionOf(venue, batch, shots)).catch(() => setProblem(NOT_KEPT))
    }, QUIET_MS)
    return () => window.clearTimeout(timer)
  }, [venue, batch, stored, shots])

  /** The kept set's photos, ready to open; null, with a reason shown, when they cannot be read. */
  const resume = useCallback(async (session: CampusSession): Promise<File[] | null> => {
    try {
      const photos = await loadCampusPhotos(session)
      setStored(session.batch)
      return photos
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The kept photos could not be opened.')
      return null
    }
  }, [])
  const remove = useCallback(async () => {
    setOffer(null)
    setStored('')
    try {
      await removeCampusSession()
      setProblem('')
    } catch {
      setProblem('The photos could not be removed from this browser.')
    }
  }, [])
  return { offer, problem, resume, remove }
}
