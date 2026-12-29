import { Fragment } from 'react'
import { DialogShell } from '@/components/ui/dialog-shell'
import { MAP_SHORTCUTS } from '@/lib/geo/mapCameraKeys'
import { isApplePlatform } from '@/lib/platform'
import { editorGestures, editorKeys } from './editorKeys'

type Row = { group: string; keys: readonly string[]; also?: readonly string[]; does: string }
// The map has the same key for its own list, and a box is for paths while they are edited.
const mapRows = MAP_SHORTCUTS.filter(({ keys }) => keys.join() !== '?').map(({ group, keys, action }) => ({
  group,
  keys,
  does: keys.join() === 'Shift,Drag' ? 'Zoom to a box, except in Paths and Doors' : action,
}))
const rows: readonly Row[] = [...editorKeys, ...editorGestures, ...mapRows]
const groups = [...new Set(rows.map(({ group }) => group))]

/** Every key of the editor and its map. */
export default function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const apple = isApplePlatform()
  return (
    <DialogShell
      title="Keyboard shortcuts"
      size="lg"
      onClose={onClose}
      contentProps={{ 'data-testid': 'editor-shortcuts' }}
    >
      <p className="mb-4 text-sm text-muted-foreground">They do nothing while you type in a box.</p>
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {groups.map((group) => (
          <section key={group} aria-label={group}>
            <h3 className="mb-2 text-sm font-semibold">{group}</h3>
            <dl className="space-y-1.5 text-sm">
              {rows
                .filter((row) => row.group === group)
                .map(({ keys, also, does }) => (
                  <div key={keys.join() + does} className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">{does}</dt>
                    <dd className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      <Keys keys={keys} apple={apple} />
                      {also && (
                        <>
                          <span className="text-xs text-muted-foreground">or</span>
                          <Keys keys={also} apple={apple} />
                        </>
                      )}
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        ))}
      </div>
    </DialogShell>
  )
}

function Keys({ keys, apple }: { keys: readonly string[]; apple: boolean }) {
  return keys.map((key, i) => (
    <Fragment key={key}>
      {i > 0 && /^(Mod|Shift|Ctrl)$/.test(keys[i - 1]) && <span className="text-2xs text-muted-foreground">+</span>}
      <kbd className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-2xs leading-none">
        {key === 'Mod' ? (apple ? '⌘' : 'Ctrl') : key}
      </kbd>
    </Fragment>
  ))
}
