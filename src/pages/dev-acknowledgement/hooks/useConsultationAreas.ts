import { useEffect, useState } from 'react'
import {
  keepConsultationAreas,
  loadConsultationAreas,
  readConsultationAreas,
  removeConsultationAreas,
  type ConsultationAreas,
} from '../consultationAreas'

/** The consultation file a person added, read back from this browser on the next visit. */
export function useConsultationAreas() {
  const [areas, setAreas] = useState<ConsultationAreas | null>(null)
  useEffect(() => {
    let current = true
    void loadConsultationAreas().then((kept) => {
      // A file added while the kept one was being read wins.
      if (current && kept) setAreas((now) => now ?? kept)
    })
    return () => {
      current = false
    }
  }, [])
  return {
    areas,
    add: async (file: File, onRead: () => void) => {
      const read = readConsultationAreas(await file.text(), file.name, new Date().toISOString())
      setAreas(read)
      onRead()
      await keepConsultationAreas(read).catch(() => {
        throw Error('The file is in use, but this browser could not keep it for your next visit.')
      })
    },
    remove: () => {
      setAreas(null)
      void removeConsultationAreas().catch(() => undefined)
    },
  }
}
