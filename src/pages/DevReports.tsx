import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, Trees } from 'lucide-react'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { Button } from '@/components/ui/button'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { treeTurnover } from './dev-reports/catalogue'

export default function DevReports() {
  useDocumentTitle('Reports · PGMaps')
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="mx-auto max-w-5xl pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:py-12">
        <ToolPageHeader
          back={<DevLibraryBackLink />}
          size="lg"
          eyebrow="Dev library"
          eyebrowIcon={BookOpen}
          eyebrowClassName="text-muted-foreground"
          title="Reports"
          description="Explore the evidence behind each finding, download the observations or print a copy."
        />
        <article className="mt-8 overflow-hidden rounded-lg border bg-card">
          <div className="grid gap-6 p-5 sm:p-8 md:grid-cols-[1fr_15rem] md:items-center">
            <div>
              <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Trees className="size-5" aria-hidden="true" /> Forest ecology · British Columbia
              </p>
              <h2 className="mt-3 text-balance text-2xl font-semibold tracking-tight">
                <Link className="hover:underline" to={treeTurnover.href}>
                  {treeTurnover.title}
                </Link>
              </h2>
              <p className="mt-3 text-pretty text-sm leading-6 text-muted-foreground">{treeTurnover.description}</p>
            </div>
            <div className="space-y-1 border-t pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
              <p className="text-2xl font-semibold tabular-nums">1937–2019</p>
              <p className="text-sm text-muted-foreground">
                801 census intervals across 266 study units in 8 ecological zones
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t bg-muted/30 px-5 py-4 sm:px-8">
            <Button asChild>
              <Link to={treeTurnover.href}>
                Read report <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to={treeTurnover.href + '?forest=all&period=full'}>Explore all forest types</Link>
            </Button>
          </div>
        </article>
      </div>
    </div>
  )
}
