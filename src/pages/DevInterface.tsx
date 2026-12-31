import { CircleDot, Loader2, MousePointerClick, Palette, PanelsTopLeft, Table2 } from 'lucide-react'

import { DevCard, type DevEntry } from '@/components/dev/DevCard'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

const interfacePages: DevEntry[] = [
  {
    title: 'Colour palettes',
    description: 'Palette inventory, page usage, light/dark previews and dynamic colour ranges and class breaks.',
    href: '/dev/color-palettes',
    icon: Palette,
    color: 'bg-violet-600',
    label: '/dev/color-palettes',
  },
  {
    title: 'Design lab',
    description: 'Local vector-tile design preview for map style, marker, layer and theme experiments.',
    href: '/dev/design',
    icon: Palette,
    color: 'bg-violet-600',
    label: '/dev/design',
  },
  {
    title: 'Loading screen',
    description: 'Interactive preview for map loading animations, labels, visibility and timing.',
    href: '/dev/load',
    icon: Loader2,
    color: 'bg-sky-600',
    label: '/dev/load',
  },
  {
    title: 'Data table',
    description:
      'The map table docked under a map: a resizable pane, All/Visible, sortable and resizable columns and a virtualized grid over City of Prince George layers.',
    href: '/dev/data',
    icon: Table2,
    color: 'bg-amber-600',
    label: '/dev/data',
  },
  {
    title: 'Interaction lab',
    description: 'Search, measuring, layer visibility, feature popups and selection on one map.',
    href: '/dev/interact',
    icon: MousePointerClick,
    color: 'bg-emerald-600',
    label: '/dev/interact',
  },
  {
    title: 'Sewage sites',
    description: 'A proportional-circle point layer (PFAS and sewage spills) with a graduated-circle legend.',
    href: '/dev/interact/sewage',
    icon: CircleDot,
    color: 'bg-pink-600',
    label: '/dev/interact/sewage',
  },
]

/** The interface prototypes in one place, as `/dev/forestry` gathers the forestry tools. */
export default function DevInterface() {
  useDocumentTitle('Interface · PGMaps')
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] sm:pb-12 md:py-12">
        <ToolPageHeader
          size="lg"
          className="mb-8 sm:mb-10"
          back={<DevLibraryBackLink />}
          eyebrow="Interface"
          eyebrowIcon={PanelsTopLeft}
          eyebrowClassName="text-muted-foreground"
          title="Interface"
          description="The shared pieces every map page is built from: colours, map styles, loading, the data table, map interactions and legends."
        />

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {interfacePages.map((entry) => (
            <DevCard key={entry.href} {...entry} />
          ))}
        </div>
      </div>
    </div>
  )
}
