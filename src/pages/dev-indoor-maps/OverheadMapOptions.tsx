import { useEffect } from 'react'
import { useAtom } from '@effect/atom-react'
import { FileUp } from 'lucide-react'
import { DisclosureCard } from '@/components/ui/disclosure'
import { FileButton } from '@/components/ui/file-button'
import { InlineAlert } from '@/components/ui/map-panels'
import { PicturePreview } from '@/components/ui/picture-preview'
import { TextButton } from '@/components/ui/text-button'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { PlanPaper, PlanSymbol } from './floorPlan'
import { faceIds, sheetFaces } from './overheadFaces'
import { chooseFontsAtom, chosenFontsAtom, overheadPreviewAtom, type CampusChoices } from './state/plans'

/** The overhead campus map before it is saved, and the fonts it is set in. */
export function OverheadMapOptions({
  overhead,
  paper,
  date,
  symbols,
}: {
  overhead: CampusChoices
  paper: PlanPaper
  date: string
  symbols?: readonly PlanSymbol[]
}) {
  const [fonts, setFonts] = useAtom(chosenFontsAtom)
  const [drawn, draw] = useOwnedRun(overheadPreviewAtom)
  // The callers make new objects on each render: the same choices are not drawn again.
  const key = JSON.stringify({ overhead, paper, date, symbols })
  useEffect(() => draw(JSON.parse(key)), [draw, key, fonts])
  const svg = settledSuccess(drawn)
  const failure = failureText(drawn, 'The map could not be drawn.')
  const [read, choose] = useOwnedRun(chooseFontsAtom)
  const unread = failureText(read, 'The font could not be read.')
  const unused = settledSuccess(read) ?? []
  const own = faceIds.filter((id) => fonts[id]).length
  return (
    <div className="space-y-1.5">
      {svg && (
        <PicturePreview
          title="Overhead campus map"
          src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)}
          open={() => new Blob([svg], { type: 'image/svg+xml' })}
          resetKey={paper}
          className="h-64 sm:h-80"
          stageClassName="bg-muted"
        />
      )}
      {failure && <InlineAlert tone="error">{failure}</InlineAlert>}
      <DisclosureCard
        title="Fonts"
        summary={own ? own + ' of ' + faceIds.length + ' from your files' : 'Helvetica Neue, or the nearest'}
        help="UNBC sets this map in Helvetica Neue, which is bought from its maker. Choose your own files of it (OTF, TTF, TTC or WOFF) to have the map in the same letters. They stay on this computer until you close the page."
      >
        <ul className="divide-y rounded-md border">
          {faceIds.map((id) => (
            <li key={id} className="flex items-baseline justify-between gap-3 px-3 py-1.5">
              <span className="min-w-0">
                {sheetFaces[id].use}
                <span className="block text-muted-foreground">Helvetica Neue {sheetFaces[id].exact}</span>
              </span>
              <span className={'text-right ' + (fonts[id] ? 'font-medium' : 'text-muted-foreground')}>
                {fonts[id]?.fullName ?? sheetFaces[id].nearest}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <FileButton label="Font files" accept=".otf,.ttf,.ttc,.woff" multiple onFiles={choose}>
            <FileUp />
            Choose font files
          </FileButton>
          {own > 0 && <TextButton onClick={() => setFonts({})}>Remove my fonts</TextButton>}
        </div>
        {unread && <InlineAlert tone="error">{unread}</InlineAlert>}
        {unused.length > 0 && (
          <InlineAlert tone="info">Not used on this map: {[...new Set(unused)].join(', ')}.</InlineAlert>
        )}
      </DisclosureCard>
    </div>
  )
}
