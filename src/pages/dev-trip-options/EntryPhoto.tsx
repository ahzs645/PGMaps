/** The photo of a place in its open card, with who took it. */
import { useEntryPhoto } from '@/lib/osm/web/useEntryPhoto'

export function EntryPhoto({ entry, name }: { entry: string | undefined; name: string }) {
  const photo = useEntryPhoto(entry)
  // The room is kept while it loads, so the card does not grow under the pointer.
  if (photo === undefined) return <div className="h-36 w-full animate-pulse rounded-md bg-muted" />
  if (!photo) return null
  return (
    <figure className="space-y-1" data-testid="entry-photo">
      <img src={photo.src} alt={name} className="h-36 w-full rounded-md bg-muted object-cover" />
      <figcaption className="text-2xs text-muted-foreground">
        <a href={photo.page} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
          {[photo.by && `Photo: ${photo.by}`, photo.licence, 'Wikimedia Commons'].filter(Boolean).join(', ')}
        </a>
      </figcaption>
    </figure>
  )
}
