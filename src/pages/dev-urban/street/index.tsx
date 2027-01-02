import type { StreetProfile } from './profile'
import { StreetCanvas } from './Canvas'
import { StreetPanel } from './Panel'
import { useStreetHistory } from './history'

export { parseStreetProfile } from './parse'
export { streetBands, type StreetProfile } from './profile'

export function useStreet(onMap?: () => void, placed = false) {
  const editor = useStreetHistory()
  return {
    panel: <StreetPanel editor={editor} onMap={onMap} placed={placed} />,
    canvas: <StreetCanvas editor={editor} />,
    profile: editor.profile,
    undo: editor.undo,
    redo: editor.redo,
    restore: editor.restore,
    copy: (profile: StreetProfile) => editor.edit(profile, 0),
  }
}
