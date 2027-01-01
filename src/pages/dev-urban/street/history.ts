import { useCallback, useReducer } from 'react'
import { commitEdit, editHistory, redoEdit, undoEdit, type EditHistory } from '@pgmaps/geo-toolkit/projects'
import { presetProfile, type StreetProfile } from './profile'

interface Snapshot {
  profile: StreetProfile
  selected: number
}

interface History extends EditHistory<Snapshot> {
  dragging: boolean
}

type Action =
  | { type: 'restore'; profile: StreetProfile }
  | { type: 'edit'; patch: Partial<StreetProfile>; select?: number; drag?: boolean }
  | { type: 'select'; index: number }
  | { type: 'finish' | 'undo' | 'redo' }

export function initialHistory(profile: StreetProfile = presetProfile()): History {
  return { ...editHistory({ profile, selected: 0 }), dragging: false }
}

export function streetReducer(state: History, action: Action): History {
  const { current } = state
  switch (action.type) {
    case 'restore':
      return initialHistory(action.profile)
    case 'select':
      return { ...state, current: { ...current, selected: action.index }, dragging: false }
    case 'edit': {
      const profile = { ...current.profile, ...action.patch }
      const selected = Math.max(0, Math.min(action.select ?? current.selected, profile.bands.length - 1))
      return {
        ...commitEdit(state, { profile, selected }, { coalesce: action.drag && state.dragging }),
        dragging: !!action.drag,
      }
    }
    case 'finish':
      return { ...state, dragging: false }
    case 'undo':
      return { ...undoEdit(state), dragging: false }
    case 'redo':
      return { ...redoEdit(state), dragging: false }
  }
}

export function useStreetHistory() {
  const [state, dispatch] = useReducer(streetReducer, undefined, initialHistory)
  const restore = useCallback((profile: StreetProfile) => dispatch({ type: 'restore', profile }), [])
  return {
    ...state.current,
    restore,
    edit: (patch: Partial<StreetProfile>, select?: number, drag?: boolean) =>
      dispatch({ type: 'edit', patch, select, drag }),
    select: (index: number) => dispatch({ type: 'select', index }),
    finish: () => dispatch({ type: 'finish' }),
    undo: state.past.length ? () => dispatch({ type: 'undo' }) : undefined,
    redo: state.future.length ? () => dispatch({ type: 'redo' }) : undefined,
  }
}

export type StreetEditor = ReturnType<typeof useStreetHistory>
