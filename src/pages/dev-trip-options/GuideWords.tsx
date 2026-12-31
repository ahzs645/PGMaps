/** Words of a guide, as Markdown. A link to something of the trip opens it in the same window. */
import { lazy, Suspense } from 'react'
import type { LibraryAt } from '@/lib/tripOptions/library'
import { TRIP_LINK, tripLink } from '@/lib/tripOptions/guideView'
import { cn } from '@/lib/utils'

const Markdown = lazy(() => import('react-markdown'))

/** How Markdown looks wherever a guide has it. */
export const PROSE =
  '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:pt-4 ' +
  '[&_h2]:text-lg [&_h2]:font-semibold [&_h3]:pt-2 [&_h3]:font-semibold [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 ' +
  '[&_ul]:list-disc [&_ul]:pl-5'
const LINK = 'text-left text-primary underline underline-offset-2'

export function GuideWords({
  text,
  onOpen,
  className,
}: {
  text: string
  onOpen: (at: LibraryAt) => void
  className?: string
}) {
  return (
    <Suspense fallback={<p className={cn('whitespace-pre-line', className)}>{text}</p>}>
      <div className={cn('space-y-2', PROSE, className)}>
        <Markdown
          skipHtml
          urlTransform={(url) => (/^(https?:|tel:|mailto:)/i.test(url) || url.startsWith(TRIP_LINK) ? url : '')}
          components={{
            a: ({ href = '', children }) => {
              const at = tripLink(href)
              return at ? (
                <button type="button" className={LINK} onClick={() => onOpen(at)}>
                  {children}
                </button>
              ) : (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              )
            },
          }}
        >
          {text}
        </Markdown>
      </div>
    </Suspense>
  )
}
