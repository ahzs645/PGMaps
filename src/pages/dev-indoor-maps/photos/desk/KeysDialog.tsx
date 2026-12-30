/** Sets the key of each command of the photo workplace. */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { commandFor, defaultKeys, keyedCommands, keyName, keyOf, withKey, type DeskKeys } from './deskKeys'
import { deskCommands } from './tool'

export default function KeysDialog({
  keys,
  onChange,
  onClose,
}: {
  keys: DeskKeys
  onChange: (keys: DeskKeys) => void
  onClose: () => void
}) {
  /** The command that waits for its key. */
  const [asking, setAsking] = useState<(typeof keyedCommands)[number]>()
  const [said, setSaid] = useState('')
  return (
    <DialogShell title="Hotkeys" size="md" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Click a key, then press the one you want. They do nothing while you type in a box. The left and right arrows go
        through the photos too.
      </p>
      <dl className="my-3 space-y-1">
        {keyedCommands.map((id) => {
          const { label } = deskCommands[id]
          const key = keys[id]
          const waits = asking === id
          return (
            <div key={id} className="flex items-center justify-between gap-3">
              <dt className="text-sm">{label}</dt>
              <dd className="flex items-center gap-1">
                {key && !waits && (
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={`Take the key off ${label}`}
                    onClick={() => {
                      onChange(withKey(keys, id))
                      setSaid(`${label} has no key now.`)
                    }}
                  >
                    Clear
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="min-w-28"
                  aria-label={
                    waits ? `Press a key for ${label}` : `${label}: ${key ? keyName(key) : 'no key'}. Change it`
                  }
                  onClick={() => {
                    setAsking(id)
                    setSaid('')
                  }}
                  onBlur={() => waits && setAsking(undefined)}
                  onKeyDown={(event) => {
                    if (!waits || ['Tab', 'Escape', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return
                    event.preventDefault()
                    event.stopPropagation()
                    const next = keyOf(event.nativeEvent)
                    if (!next) return setSaid('The map or the page already uses that key. Press another one.')
                    const had = commandFor(keys, next)
                    onChange(withKey(keys, id, next))
                    setAsking(undefined)
                    setSaid(
                      had && had !== id
                        ? `${keyName(next)} is now ${label}. ${deskCommands[had].label} has no key.`
                        : `${keyName(next)} is now ${label}.`,
                    )
                  }}
                >
                  {waits ? 'Press a key…' : key ? <kbd>{keyName(key)}</kbd> : 'None'}
                </Button>
              </dd>
            </div>
          )
        })}
      </dl>
      <p role="status" className="min-h-5 text-xs text-muted-foreground">
        {said}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          onChange(defaultKeys)
          setSaid('The keys are as they were at first.')
        }}
      >
        Put back the first keys
      </Button>
    </DialogShell>
  )
}
