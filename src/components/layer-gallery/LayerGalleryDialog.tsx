/**
 * The layer gallery: every reference layer the catalogue offers, by theme, searchable, each with what it
 * shows, its licence and its catalogue page, added to the map or taken off it with one click.
 */
import { useDeferredValue, useRef, useState } from 'react'
import { Check, ExternalLink, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { StyledSelect } from '@/components/ui/styled-select'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import { GALLERY_LAYERS, layersByTheme, matchesSearch } from '@/lib/layerGallery/catalogue'
import { MAX_GALLERY_LAYERS } from '@/lib/layerGallery/selection'
import { GALLERY_THEMES, GALLERY_THEME_LABELS, type GalleryLayer, type GalleryTheme } from '@/lib/layerGallery/types'
import { GalleryLayerCard } from './GalleryLayerCard'
import type { LayerGalleryState } from './useLayerGallery'

const ALL = 'all'

/** The list keeps this much beside the card; narrower, each row says what the card would. */
const CARD_FROM_PX = 640

function GalleryRow({
  layer,
  gallery,
  shown,
  onPoint,
}: {
  layer: GalleryLayer
  gallery: LayerGalleryState
  /** Whether the card beside the list shows this layer; undefined when there is no card. */
  shown?: boolean
  onPoint: () => void
}) {
  const added = gallery.has(layer.id)
  const access = layer.access
  return (
    <li
      className={cn(
        'flex gap-3 py-2',
        shown === undefined ? 'items-start' : 'items-center rounded-md px-2 transition-colors',
        shown && 'bg-accent',
      )}
      data-testid={`gallery-layer-${layer.id}`}
      onPointerEnter={onPoint}
      onFocus={onPoint}
    >
      <div className="min-w-0 flex-1 text-xs">
        <p className="font-medium text-foreground">{layer.label}</p>
        <p className={cn('mt-0.5 text-muted-foreground', shown !== undefined && 'truncate')}>{layer.detail}</p>
        {shown === undefined && (
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
            <span>{layer.licence}</span>
            {access.kind !== 'categorical-blocks' && access.minZoom >= 9 && (
              <span>Drawn from zoom {access.minZoom}</span>
            )}
            <a
              href={layer.page}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-link hover:text-link-hover hover:underline"
            >
              About the data <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          </p>
        )}
      </div>
      {/* The card's own link is out of a keyboard's reach: focus on the way to it changes the card. */}
      {shown !== undefined && (
        <a
          href={layer.page}
          target="_blank"
          rel="noreferrer"
          aria-label={`About ${layer.label}`}
          title="About the data"
          className="shrink-0 rounded-sm p-1 text-muted-foreground hover:text-link-hover"
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
      )}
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

/** The list, and beside it, where there is room, the card of the layer pointed at. */
function GalleryResults({
  groups,
  query,
  gallery,
}: {
  groups: ReturnType<typeof layersByTheme>
  query: string
  gallery: LayerGalleryState
}) {
  const body = useRef<HTMLDivElement>(null)
  const wide = useElementSize(body).width >= CARD_FROM_PX
  const [pointed, setPointed] = useState<string | null>(null)
  const listed = groups.flatMap((group) => group.layers)
  const carded = wide ? (listed.find(({ id }) => id === pointed) ?? listed[0]) : undefined
  return (
    <div ref={body} className="flex items-start gap-6">
      <div className="min-w-0 flex-1">
        {listed.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No layer matches “{query}”.</p>
        ) : (
          <div className="space-y-4">
            {groups.map((group) => (
              <section key={group.theme} aria-label={group.label}>
                <h3 className="text-2xs font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</h3>
                <ul className={cn(!wide && 'divide-y divide-border')}>
                  {group.layers.map((layer) => (
                    <GalleryRow
                      key={layer.id}
                      layer={layer}
                      gallery={gallery}
                      shown={wide ? layer === carded : undefined}
                      onPoint={() => setPointed(layer.id)}
                    />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
      {carded && (
        <GalleryLayerCard layer={carded} className="sticky top-0 max-h-[calc(100dvh_-_21rem)] w-80 shrink-0" />
      )}
    </div>
  )
}

export function LayerGalleryDialog({
  open,
  onOpenChange,
  gallery,
  portalContainer,
  offers,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  gallery: LayerGalleryState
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
  return (
    <PanelDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Layer gallery"
      subtitle="Reference layers to draw on this map, read live from their publishers."
      size="xl"
      closeLabel="Close the layer gallery"
      portalContainer={portalContainer}
      contentProps={{ 'data-testid': 'layer-gallery-dialog' }}
      toolbar={
        <div className="flex flex-wrap items-center gap-2 pt-px">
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
            className={cn(FORM_INPUT_CLASS, 'w-56 md:text-xs')}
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
          {gallery.entries.length} of {MAX_GALLERY_LAYERS} added · Reference only · Saved in this browser
        </p>
      }
    >
      <GalleryResults groups={groups} query={deferredQuery} gallery={gallery} />
    </PanelDialog>
  )
}
