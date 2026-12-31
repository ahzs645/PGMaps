/** A page of the package, read inside the app: in a frame of its own, or as text. */
import { ArrowLeft, Download } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { downloadBlob } from '@/lib/download'
import { GUIDE_SANDBOX, guideKind, linkedFile, readGuideMessage } from '@/lib/tripOptions/guides'
import { tripGuides } from '@/lib/tripOptions/library'
import type { TripOptions } from '@/lib/tripOptions/model'
import { readPackageFile, useGuide } from '@/lib/tripOptions/web/useGuide'
import { cn } from '@/lib/utils'
import { PROSE } from './GuideWords'

const Markdown = lazy(() => import('react-markdown'))

const nameOf = (file: string) => file.split('/').at(-1)!

export function GuideReader({
  trip,
  file,
  title,
  hash,
  onGuide,
}: {
  trip: TripOptions
  file: string
  title: string
  /** The part of the page to open at. */
  hash?: string
  onGuide: (id: string, hash?: string) => void
}) {
  // A page it links to that is no guide itself is read in its place, with the way back.
  const [other, setOther] = useState<{ file: string; hash?: string } | null>(null)
  const [notice, setNotice] = useState<{ file: string; missing?: boolean } | null>(null)
  const open = other ?? { file, hash }

  const follow = (href: string) => {
    const link = linkedFile(open.file, href)
    if (!link) return
    const to = tripGuides(trip).find((guide) => guide.file === link.file)
    setNotice(null)
    if (link.file === file) setOther(null)
    else if (to) onGuide(to.id, link.hash || undefined)
    else if (/\.(html?|md|txt)$/i.test(link.file)) setOther({ file: link.file, hash: link.hash || undefined })
    else setNotice({ file: link.file })
  }
  const save = async (path: string) => {
    const data = await readPackageFile(trip.id, path).catch(() => null)
    if (!data) return setNotice({ file: path, missing: true })
    downloadBlob(new Blob([data as Uint8Array<ArrayBuffer>]), nameOf(path))
    setNotice(null)
  }

  return (
    <div className="flex h-[calc(100dvh-7rem)] min-h-0 flex-col sm:h-full">
      {other && (
        <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5">
          <Button size="sm" variant="ghost" onClick={() => setOther(null)}>
            <ArrowLeft aria-hidden /> Back to {title}
          </Button>
          <span className="truncate text-xs text-muted-foreground">{nameOf(other.file)}</span>
        </div>
      )}
      {notice && (
        <div className="shrink-0 p-3">
          <InlineAlert tone={notice.missing ? 'warning' : 'info'} title={nameOf(notice.file)}>
            {notice.missing ? 'This file is not in the package.' : 'This file cannot be shown here.'}{' '}
            {!notice.missing && (
              <Button size="xs" variant="outline" onClick={() => void save(notice.file)}>
                <Download aria-hidden /> Save a copy
              </Button>
            )}{' '}
            <Button size="xs" variant="ghost" onClick={() => setNotice(null)}>
              Close
            </Button>
          </InlineAlert>
        </div>
      )}
      <PageOf key={open.file} trip={trip} {...open} title={title} follow={follow} />
    </div>
  )
}

function PageOf({
  trip,
  file,
  hash,
  title,
  follow,
}: {
  trip: TripOptions
  file: string
  hash?: string
  title: string
  follow: (href: string) => void
}) {
  const read = useGuide(trip.id, file)
  const frame = useRef<HTMLIFrameElement>(null)
  const followRef = useRef(follow)
  useEffect(() => {
    followRef.current = follow
  })
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      // The frame has no origin to check, so it is known by its window.
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const href = readGuideMessage(event.data)
      if (href) followRef.current(href)
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [])

  if (read.state === 'reading')
    return (
      <div className="p-4">
        <InlineAlert loading>Opening the guide…</InlineAlert>
      </div>
    )
  if (read.state === 'missing')
    return (
      <div className="p-4">
        <InlineAlert tone="warning" title="This page is not here">
          It is a page of the trip’s package. Open the zip again, from All trips, to read it.
        </InlineAlert>
      </div>
    )
  if (read.state === 'page')
    return (
      <iframe
        ref={frame}
        title={title}
        src={read.url + (hash ? '#' + encodeURIComponent(hash) : '')}
        sandbox={GUIDE_SANDBOX}
        referrerPolicy="no-referrer"
        className="min-h-0 w-full flex-1 border-0 bg-white"
      />
    )
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {guideKind(file) === 'markdown' ? (
        <Suspense fallback={null}>
          <article className={cn('mx-auto max-w-3xl space-y-3 p-4 text-sm leading-6', PROSE)}>
            <Markdown
              skipHtml
              components={{
                a: ({ href = '', children }) =>
                  linkedFile(file, href) ? (
                    <button
                      type="button"
                      className="text-left text-primary underline underline-offset-2"
                      onClick={() => follow(href)}
                    >
                      {children}
                    </button>
                  ) : (
                    <a href={href} target="_blank" rel="noreferrer">
                      {children}
                    </a>
                  ),
              }}
            >
              {read.text}
            </Markdown>
          </article>
        </Suspense>
      ) : (
        <p className="mx-auto max-w-3xl p-4 text-sm leading-6 whitespace-pre-wrap">{read.text}</p>
      )}
    </div>
  )
}
