import { StreetCanvas } from './Canvas'
import { StreetPanel } from './Panel'
import { useStreetHistory } from './history'

export { parseStreetProfile } from './parse'
export { streetBands, type StreetProfile } from './profile'

export function useStreet(onMap?: () => void) {
  const editor = useStreetHistory()
  return {
    panel: <StreetPanel editor={editor} onMap={onMap} />,
    canvas: <StreetCanvas editor={editor} />,
    profile: editor.profile,
    restore: editor.restore,
  }
}
