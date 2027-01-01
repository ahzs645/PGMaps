import { useState } from 'react'
import { Bookmark, ChevronDown } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { isRevelstoke, REVELSTOKE } from './related/surveys'

const key = 'pgmaps-lidar-saved-plots-v1'
const publicPlot = (id: unknown): id is string =>
  typeof id === 'string' && (id === 'nazko' || isRevelstoke(id) || /^\d{1,3}-\d{1,3}$/.test(id))

function read(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(ids)) return [...new Set(ids.filter(publicPlot))]
  } catch {
    /* Private browsing may disable storage. */
  }
  return []
}

function label(id: string) {
  if (isRevelstoke(id)) return 'Revelstoke · ' + REVELSTOKE[id].stage
  return id === 'nazko' ? 'Nazko forest' : 'Prince George · ' + id
}

/** Persist only registered public IDs. The files, camera, filters and hand-drawn boundaries stay private. */
export function SavedSurveys({
  id,
  plots,
  select,
}: {
  id: string
  plots: readonly string[]
  select: (id: string) => void
}) {
  const [saved, setSaved] = useState(read)
  const [failed, setFailed] = useState(false)
  if (!publicPlot(id)) return null
  const active = saved.includes(id)
  const title = active ? 'Remove saved dataset' : 'Save dataset on this device'
  function toggle() {
    const next = active ? saved.filter((p) => p !== id) : [...saved, id]
    try {
      if (next.length) localStorage.setItem(key, JSON.stringify(next))
      else localStorage.removeItem(key)
      setSaved(next)
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <div className="flex items-center gap-0.5">
        {saved.length > 0 && (
          <ActionMenu
            label="Saved datasets"
            trigger={
              <>
                <span>Saved ({saved.length})</span>
                <ChevronDown aria-hidden className="size-3.5" />
              </>
            }
            triggerClassName="inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted touch:min-h-10"
            items={[
              { type: 'label', id: 'heading', label: 'Saved on this device' },
              ...saved.map((p) => ({
                id: p,
                label: label(p) + (plots.includes(p) ? '' : ' · File needed'),
                checked: p === id,
                radio: true,
                disabled: !plots.includes(p),
                onSelect: () => {
                  if (p !== id) select(p)
                },
              })),
            ]}
          />
        )}
        <Button
          variant="ghost"
          size="icon-field"
          touchSize="default"
          className="text-teal-700 dark:text-teal-300"
          aria-pressed={active}
          title={title}
          aria-label={title}
          onClick={toggle}
        >
          <Bookmark fill={active ? 'currentColor' : 'none'} aria-hidden />
        </Button>
      </div>
      {failed && (
        <p role="alert" className="w-full text-[11px] text-destructive">
          Browser storage is unavailable. The bookmark could not be changed.
        </p>
      )}
    </>
  )
}
