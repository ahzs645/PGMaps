/**
 * The layer gallery: every reference layer the catalogue offers, by theme, searchable, each with what it
 * shows, its licence and its catalogue page, added to the map or taken off it with one click.
 */
import { useDeferredValue, useState } from 'react'
import { Check, ExternalLink, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { StyledSelect } from '@/components/ui/styled-select'
import { cn } from '@/lib/utils'
import { GALLERY_LAYERS, layersByTheme, matchesSearch } from '@/lib/layerGallery/catalogue'
import { MAX_GALLERY_LAYERS } from '@/lib/layerGallery/selection'
import { GALLERY_THEMES, GALLERY_THEME_LABELS, type GalleryLayer, type GalleryTheme } from '@/lib/layerGallery/types'
import type { LayerGalleryState } from './useLayerGallery'

const ALL = 'all'

function GalleryRow({ layer, gallery }: { layer: GalleryLayer; gallery: LayerGalleryState }) {
  const added = gallery.has(layer.id)
  const access = layer.access
  return (
    <li className="flex items-start gap-3 py-2" data-testid={`gallery-layer-${layer.id}`}>
      <div className="min-w-0 flex-1 text-xs">
        <p className="font-medium text-foreground">{layer.label}</p>
        <p className="mt-0.5 text-muted-foreground">{layer.detail}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
          <span>{layer.licence}</span>
          {access.kind !== 'categorical-blocks' && access.minZoom >= 9 && <span>Drawn from zoom {access.minZoom}</span>}
          <a
            href={layer.page}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-link hover:text-link-hover hover:underline"
          >
            About the data <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </p>
      </div>
      <Button
        size="xs"
        variant={added ? 'secondary' : 'outline'}
        disabled={!added && gallery.full}
        aria-pressed={added}
        aria-label={added ? `Remove ${layer.label} from the map` : `Add ${layer.label} to the map`}
        title={!added && gallery.full ? `A map holds at most ${MAX_GALLERY_LAYERS} gallery layers.` : undefined}
        onClick={() => (added ? gallery.remove(layer.id) : gallery.add(layer))}
      >
        {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
        {added ? 'Added' : 'Add'}
      </Button>
    </li>
  )
}

export function LayerGalleryDialog({
  open,
  onOpenChange,
  gallery,
  note,
  portalContainer,
  offers,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  gallery: LayerGalleryState
  /** One line about how the tool draws them (where they sit, what they never feed). */
  note?: string
  /** Where the dialog is mounted, for a workspace that keeps its dialogs inside its own frame. */
  portalContainer?: HTMLElement | null
  /** The layers this map can draw, when it cannot draw them all (the LiDAR maps take no prepared rasters). */
  offers?: (layer: GalleryLayer) => boolean
}) {
  const [query, setQuery] = useState('')
  const [theme, setTheme] = useState<GalleryTheme | typeof ALL>(ALL)
  const deferredQuery = useDeferredValue(query)
  const groups = layersByTheme(
    GALLERY_LAYERS.filter(
      (l) => (offers?.(l) ?? true) && (theme === ALL || l.theme === theme) && matchesSearch(l, deferredQuery),
    ),
  )
  const count = groups.reduce((n, g) => n + g.layers.length, 0)
  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title="Layer gallery"
      subtitle="Reference layers to draw on this map, read live from their publishers."
      size="lg"
      closeLabel="Close the layer gallery"
      portalContainer={portalContainer}
      contentProps={{ 'data-testid': 'layer-gallery-dialog' }}
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-[12rem] flex-1">
            <span className="sr-only">Search layers</span>
            <Search
              className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search: BEC, winter range, tenures, culverts…"
              className={cn(FORM_INPUT_CLASS, 'pl-7 md:text-xs')}
              data-testid="layer-gallery-search"
            />
          </label>
          <StyledSelect
            aria-label="Theme"
            className="w-56 md:text-xs"
            value={theme}
            onValueChange={(value) => setTheme(value as GalleryTheme | typeof ALL)}
            options={[
              { value: ALL, label: 'Every theme' },
              ...GALLERY_THEMES.map((t) => ({ value: t, label: GALLERY_THEME_LABELS[t] })),
            ]}
          />
        </div>
      }
      footer={
        <p className="text-2xs text-muted-foreground">
          {gallery.entries.length} of {MAX_GALLERY_LAYERS} on this map. {note ?? ''} Your choice is kept in this
          browser, never in a project file.
        </p>
      }
    >
      {count === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No layer matches “{deferredQuery}”.</p>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.theme} aria-label={group.label}>
              <h3 className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</h3>
              <ul className="divide-y divide-border">
                {group.layers.map((layer) => (
                  <GalleryRow key={layer.id} layer={layer} gallery={gallery} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </DialogShell>
  )
}
