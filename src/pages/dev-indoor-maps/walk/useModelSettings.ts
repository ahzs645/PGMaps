/** The model's settings beside a photo, kept in this browser, with the light and the engine they come to. */
import { useCallback, useMemo, useState } from 'react'
import { useNow } from '@/components/ui/light-conditions'
import { chooseEngine, type EnginePlan } from '@/lib/engines/chooseEngine'
import type { ResolvedLight } from '@/lib/engines/conditions'
import { WALK_ENGINES } from './engines'
import { modelLight, readModelSettings, type ModelSettings } from './modelSettings'

const KEY = 'pgmaps-campus-photo-model'

export interface ModelSettingsInUse {
  settings: ModelSettings
  change: (patch: Partial<ModelSettings>) => void
  plan: EnginePlan
  /** The light for a photo of this time. */
  lightFor: (time: string | undefined) => ResolvedLight
}

export function useModelSettings(): ModelSettingsInUse {
  const [settings, set] = useState(() => {
    try {
      return readModelSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
    } catch {
      return readModelSettings(undefined)
    }
  })
  const change = useCallback((patch: Partial<ModelSettings>) => {
    set((was) => {
      const next = { ...was, ...patch }
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        // The choice still holds for this session.
      }
      return next
    })
  }, [])
  const { detailed } = settings
  const plan = useMemo(
    () =>
      chooseEngine({
        engines: WALK_ENGINES,
        preference: detailed ? WALK_ENGINES[0] : 'own',
        device: {
          webGpu: 'gpu' in navigator,
          coarsePointer: window.matchMedia('(pointer: coarse)').matches,
          secureContext: window.isSecureContext,
        },
        env: import.meta.env,
      }),
    [detailed],
  )
  const now = useNow(settings.light === 'chosen' && settings.conditions.sun.kind === 'now')
  const lightFor = useCallback((time: string | undefined) => modelLight(settings, time, now), [settings, now])
  return { settings, change, plan, lightFor }
}
