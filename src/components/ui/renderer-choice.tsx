/**
 * Which renderer draws a live scene (`docs/engine-live-scenes.md`, **Choosing**): automatically (the page's engines in
 * order, then its own picture), one engine, or the page's own picture, with a plain note of why the page is drawing
 * for itself when it is. Opt-in: a page passes the engines it lists and its own picture's name, and keeps the choice
 * in this browser with `useStoredEnginePreference`.
 */

import {
  RendererChoiceField as Choice,
  useStoredEnginePreference as usePreference,
} from '@pgmaps/geo-toolkit/ui/renderer-choice'
import type { LiveEngineId } from '@/lib/engines/chooseEngine'
import { SelectField } from './form-field'
import type { ComponentProps } from 'react'

export type RendererChoiceEngine = { id: LiveEngineId; label: string }

export function RendererChoiceField(props: Omit<ComponentProps<typeof Choice<LiveEngineId>>, 'renderField'>) {
  return <Choice<LiveEngineId> {...props} renderField={(field) => <SelectField {...field} />} />
}

export const useStoredEnginePreference = usePreference<LiveEngineId>
