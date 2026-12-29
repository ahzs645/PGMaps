import { Bookmark, FileArchive, Link2 } from 'lucide-react'
import { POSTER_SIZE_CATEGORIES, posterPresetsIn, type PosterSizePreset } from '@pgmaps/geo-toolkit/poster'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CopyButton } from '@/components/ui/copy-button'
import { ToolSubsection } from '@/components/ui/tool-section'
import { cn } from '@/lib/utils'
import type { SavedMap } from '@pgmaps/poster-studio/savedMaps'
import { Choice, Note } from './controls'
import type { PosterSettings, SharedPoster } from './settings'

export function ExportPanel({
  layers,
  settings,
  preset,
  update,
  ready,
  onZip,
  shareLink,
  onSave,
  saved,
  onOpen,
  onDelete,
}: {
  /** The six-layer view is open: the ZIP holds the layers. */
  layers: boolean
  settings: PosterSettings
  preset: PosterSizePreset
  update: (patch: Partial<PosterSettings>) => void
  ready: boolean
  onZip: () => void
  shareLink: () => string
  onSave: () => void
  saved: readonly SavedMap<SharedPoster>[]
  onOpen: (entry: SavedMap<SharedPoster>) => void
  onDelete: (id: string) => void
}) {
  return (
    <>
      <Choice
        label="For"
        value={settings.category}
        options={POSTER_SIZE_CATEGORIES}
        onChange={(category) => update({ category, presetId: posterPresetsIn(category)[0].id })}
      />
      <div className="space-y-1" role="group" aria-label="Output size">
        {posterPresetsIn(settings.category).map((entry) => {
          const chosen = entry.id === preset.id
          return (
            <button
              key={entry.id}
              type="button"
              aria-pressed={chosen}
              onClick={() => update({ presetId: entry.id })}
              className={cn(
                'flex w-full items-center gap-3 rounded-md border px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent',
                chosen && 'border-primary bg-primary/10',
              )}
            >
              <span className="grid size-6 shrink-0 place-items-center" aria-hidden>
                <span
                  className="rounded-sm border-2 border-foreground/60"
                  style={{
                    aspectRatio: `${entry.width} / ${entry.height}`,
                    [entry.width > entry.height ? 'width' : 'height']: '100%',
                  }}
                />
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{entry.label}</span>
                <span className="block text-2xs text-muted-foreground">
                  {entry.spec} · {entry.width} × {entry.height}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      <Button type="button" variant="outline" size="field" className="w-full" disabled={!ready} onClick={onZip}>
        <FileArchive aria-hidden /> {layers ? 'Download the layers (ZIP)' : 'Download every size (ZIP)'}
      </Button>
      <Note>
        {layers
          ? 'Each chosen layer as its own PNG, and two posters of them.'
          : 'A 4096 px master in this shape, four social sizes and two wallpapers.'}
      </Note>
      <ToolSubsection
        title="Keep it"
        help="A saved poster stays in this browser. A link holds the whole design, with its pin and the area shown, but not your routes."
      >
        <div className="flex gap-1.5">
          <Button type="button" variant="outline" size="field" className="flex-1" disabled={!ready} onClick={onSave}>
            <Bookmark aria-hidden /> Save here
          </Button>
          <CopyButton
            text={shareLink}
            className={buttonVariants({ variant: 'outline', size: 'field', className: 'flex-1' })}
          >
            <Link2 aria-hidden /> Copy link
          </CopyButton>
        </div>
        {saved.length > 0 && (
          <ul className="space-y-1" aria-label="Saved posters">
            {saved.map((entry) => (
              <li key={entry.id} className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={`Open ${entry.name}`}
                  onClick={() => onOpen(entry)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md border p-1.5 text-left text-xs transition-colors hover:bg-accent"
                >
                  <img src={entry.thumbnail} alt="" className="h-11 w-9 shrink-0 rounded-sm object-contain" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{entry.name}</span>
                    <span className="block text-2xs text-muted-foreground">
                      {new Date(entry.savedAt).toLocaleDateString()}
                    </span>
                  </span>
                </button>
                <ConfirmRemoveButton
                  label={`Remove ${entry.name}`}
                  question="Remove this saved poster?"
                  detail="A picture you exported stays where you saved it."
                  onConfirm={() => onDelete(entry.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </ToolSubsection>
    </>
  )
}
