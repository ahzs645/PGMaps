import { useAtomSet } from '@effect/atom-react'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { plural } from './EditorChanges'
import { describeMany, heldOf, metresOfMany, MIXED, removeMany, sharedFields, togglePath } from './manyPaths'
import { allPaths, pathLinesNow, type describePath } from './pathDraft'
import { pathKinds, type Shared } from './PathEditor'
import type { PathKind } from './pathEditsFile'
import { SnowSelect } from './SnowClearing'
import { setSnowMany, snowRoute, spanSnow } from './snowDraft'
import { pathsAtom } from './state/paths'
import { distanceText } from './walking'

/** Several paths chosen on the map or here, and what they are changed to together. */
export function ManyPaths({ desk, nameOf, choose, many: chosen }: Shared & { many: readonly string[] }) {
  const act = useAtomSet(pathsAtom)
  // Undo can take one of them off the map.
  const many = chosen.filter((id) => pathLinesNow(desk, id).length)
  const held = heldOf(desk, many)
  const shared = sharedFields(desk, many)
  const set = (patch: Parameters<typeof describePath>[2], field?: string) =>
    act({ edit: (now) => describeMany(now, many, patch), field })
  const cleared = new Set(many.map((id) => spanSnow(desk, snowRoute(desk, id, nameOf)!)))
  const rest = allPaths(desk).filter((id) => pathLinesNow(desk, id).length && !many.includes(id))
  return (
    <>
      <SidebarSection>
        <Button size="xs" variant="outline" onClick={() => choose()}>
          <ArrowLeft /> All paths
        </Button>
      </SidebarSection>
      <SidebarSection className="space-y-3" data-testid="many-paths">
        <p role="status" className="text-sm font-medium">
          {many.length
            ? plural(many.length, 'path') + ' chosen · ' + distanceText(metresOfMany(desk, many))
            : 'Tap the paths to choose, on the map or in the list.'}
        </p>
        {many.length > 0 && (
          <>
            <SelectField
              label="Kind"
              value={shared.kind === MIXED ? '' : (shared.kind ?? 'path')}
              onChange={(e) => set({ kind: e.target.value === 'path' ? undefined : (e.target.value as PathKind) })}
            >
              {shared.kind === MIXED && (
                <option value="" disabled>
                  Different kinds
                </option>
              )}
              {Object.entries(pathKinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Directions"
              value={shared.closed === MIXED ? '' : shared.closed ? 'closed' : 'open'}
              disabled={held.length === many.length}
              onChange={(e) => set({ closed: e.target.value === 'closed' || undefined })}
            >
              {shared.closed === MIXED && (
                <option value="" disabled>
                  Some are closed
                </option>
              )}
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </SelectField>
            <SnowSelect
              label="Snow clearing"
              value={cleared.size > 1 ? MIXED : [...cleared][0]}
              onChange={(priority) => act({ edit: (now) => setSnowMany(now, many, priority) })}
            />
            <FormField label="Note">
              <input
                className={FORM_INPUT_CLASS}
                value={shared.note === MIXED ? '' : (shared.note ?? '')}
                maxLength={300}
                placeholder={shared.note === MIXED ? 'Different notes. Typing replaces them all.' : 'Why they changed'}
                onChange={(e) => set({ note: e.target.value }, 'note:' + many.join())}
              />
            </FormField>
            {held.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {held.slice(0, 3).map(nameOf).join(', ')}
                {held.length > 3 && ' and ' + (held.length - 3) + ' more'} {held.length === 1 ? 'is' : 'are'} needed for
                directions, so {held.length === 1 ? 'it stays' : 'they stay'} open and cannot be removed.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => choose()}>
                Done
              </Button>
              {held.length < many.length && (
                <ConfirmRemoveButton
                  label="Remove the chosen paths"
                  question={'Remove ' + plural(many.length - held.length, 'path') + '?'}
                  detail="Directions stop using them. Undo brings them all back."
                  confirmLabel="Remove"
                  onConfirm={() => {
                    act({ edit: (now) => removeMany(now, many) })
                    choose()
                  }}
                >
                  Remove {plural(many.length - held.length, 'path')}
                </ConfirmRemoveButton>
              )}
            </div>
          </>
        )}
        <p className="text-xs leading-5 text-muted-foreground">
          With a mouse, hold Shift and tap paths, or hold Shift and drag a box round them.
        </p>
      </SidebarSection>
      <div role="group" aria-label="Paths to choose" className="border-t">
        {[...many, ...rest].map((id) => (
          <ResultRow
            key={id}
            title={nameOf(id)}
            subtitle={[id, desk.edits.paths[id]?.closed && 'Closed'].filter(Boolean).join(' · ')}
            selected={many.includes(id)}
            onClick={() => choose({ many: togglePath(many, id) })}
          />
        ))}
      </div>
    </>
  )
}
