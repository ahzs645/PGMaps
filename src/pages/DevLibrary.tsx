import { Beaker } from 'lucide-react'
import { DevCard } from '@/components/dev/DevCard'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { devEntries } from './dev-library/entries'

export default function DevLibrary() {
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-12">
        <ToolPageHeader
          size="lg"
          className="mb-8 sm:mb-10"
          eyebrow="Dev library"
          eyebrowIcon={Beaker}
          eyebrowClassName="text-muted-foreground"
          title="Development Pages"
          description="Choose a report, development tool or prototype."
        />

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {devEntries.map((entry) => (
            <DevCard key={entry.href} {...entry} />
          ))}
        </div>
      </div>
    </div>
  )
}
