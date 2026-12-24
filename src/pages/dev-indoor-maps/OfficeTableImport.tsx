import { useAtom, useAtomSet } from '@effect/atom-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { InlineAlert } from '@/components/ui/map-panels'
import { plural } from './EditorChanges'
import { officeTableAtom, organizationsAtom } from './state/review'

const shorten = (text: string) => (text.length > 160 ? text.slice(0, 157) + '…' : text)

/** What a spreadsheet would change, before it does. */
export function OfficeTableImport() {
  const [plan, setPlan] = useAtom(officeTableAtom)
  const act = useAtomSet(organizationsAtom)
  if (!plan) return null
  const { file, changes, errors, unknown, absent, draft } = plan
  const close = () => setPlan(undefined)
  const added = changes.filter((change) => change.added).length
  const changed = changes.length - added
  return (
    <DialogShell
      title="Import offices"
      subtitle={file}
      context={
        [added && added + ' new', changed && changed + ' changed', errors.length && plural(errors.length, 'error')]
          .filter(Boolean)
          .join(' · ') || 'Nothing to change'
      }
      onClose={close}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={!changes.length}
            onClick={() => {
              act({ edit: () => draft })
              close()
            }}
          >
            {changes.length ? 'Apply ' + plural(changes.length, 'change') : 'Nothing to apply'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        {errors.length > 0 && (
          <InlineAlert tone="error" title={plural(errors.length, 'thing') + ' to fix. These rows are left out.'}>
            <ul className="space-y-1">
              {errors.map(({ row, name, message }, i) => (
                <li key={i}>
                  <span className="font-medium">
                    Row {row} · {name}
                  </span>{' '}
                  · {message}
                </li>
              ))}
            </ul>
          </InlineAlert>
        )}
        {unknown.length > 0 && (
          <InlineAlert tone="warning" title="Columns not used">
            {unknown.join(', ')}
          </InlineAlert>
        )}
        <ul className="divide-y rounded-lg border">
          {changes.map(({ row, id, name, added, cells }) => (
            <li key={id} className="space-y-1.5 p-3">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 font-medium">{name}</span>
                {added && <Badge tone="success">New</Badge>}
                <span className="shrink-0 text-xs text-muted-foreground">Row {row}</span>
              </div>
              <dl className="space-y-1 text-xs">
                {cells.map(({ column, was, now }) => (
                  <div key={column} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
                    <dt className="text-muted-foreground">{column}</dt>
                    <dd className="whitespace-pre-line break-words">
                      {was && <del className="block text-muted-foreground">{shorten(was)}</del>}
                      {now ? <ins className="block no-underline">{shorten(now)}</ins> : 'Left empty'}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          {absent > 0 &&
            plural(absent, 'organization is', 'organizations are') + ' not in the file and stay as they are. '}
          Undo takes the whole import back.
        </p>
      </div>
    </DialogShell>
  )
}
