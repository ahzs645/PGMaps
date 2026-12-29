/** Links to the 3D views that the photo server keeps beside its photos: pages made elsewhere, such as a splat walk. */
import { useEffect, useState } from 'react'
import { Box } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { server } from './photoServer'

export function ServerViews() {
  const [views, setViews] = useState<readonly { title: string; url: string }[]>([])
  useEffect(() => {
    let live = true
    // Photos do without them, so a server that does not answer says so where the photos are read.
    server?.views().then(
      (found) => live && setViews(found),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [])
  if (!views.length) return null
  return (
    <div className="flex flex-wrap gap-2">
      {views.map(({ title, url }) => (
        <Button key={url} size="sm" variant="outline" asChild>
          <a href={url} target="_blank" rel="noopener noreferrer">
            <Box /> {title}
          </a>
        </Button>
      ))}
    </div>
  )
}
